// src/vista.ts — el panel de chat (webview) y su puente con Sesion
import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, relative, basename, isAbsolute, resolve } from "node:path";
import { Sesion, imagenesPermitidas, resolverModelo, modeloAlCrear, type Prefs } from "./sesion";
import { rechazar, verDiff } from "./cambios";
import { Remoto } from "./remoto";
import { Hilo } from "./hilo";
import type { Evento } from "./hilo";
import { catalogoClaude } from "./claude";
import type { ModelInfo } from "@anthropic-ai/claude-agent-sdk";
import { enPath, comprobarSuscripcion, envMotor, modelosCodex, INSTALAR, type Modo, type MotorId } from "./cuentas";
import type { Beats } from "./beats-tipos";
import { crearBeats } from "./beats";
import { clasificarClaude, modeloPara, type Modelo } from "./modelos";
import { PuenteEquipos } from "./equipos-vista";
import { raiz } from "./lucas-dir";
import { aBarras } from "./plataforma";
import { t, idioma } from "../media/i18n";

type DelWebview =
  | { t: "listo" } | { t: "parar" } | { t: "nuevo" } | { t: "historial" } | { t: "adjuntarArchivo" } | { t: "adjuntarSeleccion" }
  | { t: "enviar"; texto: string; imagenes: { tipo: string; datos: string }[] }
  | { t: "permiso"; id: string; ok: boolean; valor?: string } | { t: "abrirHilo"; archivo: string }
  | { t: "diff"; archivo: string } | { t: "rechazar"; archivo: string } | { t: "agente"; nombre: string }
  | { t: "configurar" } | { t: "idioma"; idioma: string } | { t: "remoto" } | { t: "prefs"; prefs: Prefs } | { t: "renombrar"; texto: string } | { t: "soltar"; uris: string[] }
  | { t: "cuenta"; motor: MotorId; accion: Accion } | { t: "bienvenidaLista" }
  | { t: "listarBeats" } | { t: "correrYa"; nombre: string } | { t: "pausar"; nombre: string; pausado: boolean } | { t: "abrirHiloBeat"; hilo: string }
  | { t: "editarAgente"; nombre: string } | { t: "crear"; o: Parameters<Beats["crear"]>[0] };
type Cuenta = { modo: Modo; ok: boolean; texto: string; instalado: boolean; cuenta?: string };
// login: terminal con el login oficial del CLI; comprobar: volver a mirar; olvidar: Lucas olvida el modo y la key (el CLI no se toca).
type Accion = "apikey" | "login" | "comprobar" | "olvidar";

export class Vista implements vscode.WebviewViewProvider {
  private vistas = new Set<vscode.Webview>();
  private catalogado = false;
  private sesiones = new Map<string, Promise<Sesion>>();
  private permisos = new Map<string, { ok: (ok: boolean, valor?: string) => void; e: Evento }>();
  private remoto?: Remoto;
  private barra?: vscode.StatusBarItem;
  private cuentas?: Promise<Record<MotorId, Cuenta>>;
  private mostrarCuentas = false;
  private beats?: Beats;
  private equipos?: PuenteEquipos;
  constructor(private ctx: vscode.ExtensionContext) {}
  /** extension.ts lo llama al cambiar `lucas.idioma`: las vistas abiertas se traducen sin recargar. */
  avisarIdioma() { this.enviar({ t: "idioma", idioma: idioma() }); }

  // Modo por motor en globalState; las keys solo en SecretStorage. Sin elegir: API key si hay una guardada, si no el login del CLI (se detecta solo).
  private estadoCuentas(refrescar = false) {
    if (refrescar || !this.cuentas) this.cuentas = (async () => {
      const r = {} as Record<MotorId, Cuenta>;
      await Promise.all((["claude", "codex"] as const).map(async (m) => {
        const elegido = this.ctx.globalState.get<Modo>(`lucas.modo.${m}`), key = await this.ctx.secrets.get(`lucas.key.${m}`);
        const modo: Modo = elegido ?? (key ? "apikey" : "suscripcion");
        r[m] = !(await enPath(m)) ? { modo, ok: false, instalado: false, texto: INSTALAR(m) }
          : modo === "apikey" ? { modo, instalado: true, ...key ? { ok: true, texto: t("h.key.ok") } : { ok: false, texto: t("h.key.falta") } }
          : { modo, instalado: true, ...await comprobarSuscripcion(m).catch((e) => ({ ok: false, texto: (e as Error).message })) };
      }));
      return r;
    })();
    return this.cuentas;
  }
  private env = async (m: MotorId) => {
    const c = (await this.estadoCuentas())[m];
    if (!c.ok) throw new Error(t("h.nolisto", { m, x: c.texto }));
    return envMotor(m, c.modo, await this.ctx.secrets.get(`lucas.key.${m}`), process.env);
  };
  /** vista: "cuentas" abre la pantalla de Cuentas, "bienvenida" los pasos de bienvenida; sin vista solo actualiza la que esté abierta. */
  async configurar(refrescar = false, vista?: "cuentas" | "bienvenida") {
    if (!this.vistas.size) { this.mostrarCuentas = true; return; }
    this.enviar({ t: "cuentas", cuentas: await this.estadoCuentas(refrescar), vista });
  }
  private async cuenta(motor: MotorId, accion: Accion) {
    if (accion === "olvidar") {
      await this.ctx.secrets.delete(`lucas.key.${motor}`);
      await this.ctx.globalState.update(`lucas.modo.${motor}`, undefined);
    } else if (accion === "apikey") {
      const key = await vscode.window.showInputBox({ prompt: t("h.key.prompt", { m: motor }), password: true, ignoreFocusOut: true });
      if (!key?.trim()) return this.configurar(false);
      await this.ctx.secrets.store(`lucas.key.${motor}`, key.trim());
      await this.ctx.globalState.update(`lucas.modo.${motor}`, "apikey");
    } else if (accion === "login") {
      // Login oficial del CLI en una terminal integrada; luego se sondea cada 3 s, máximo 2 min.
      await this.ctx.globalState.update(`lucas.modo.${motor}`, "suscripcion");
      const term = vscode.window.createTerminal({ name: `Lucas · ${motor === "claude" ? "Claude" : "Codex"}` });
      term.show();
      term.sendText(motor === "claude" ? "claude auth login" : "codex login");
      for (const fin = Date.now() + 120_000; Date.now() < fin;) {
        await new Promise((r) => setTimeout(r, 3000));
        if ((await this.estadoCuentas(true))[motor].ok) break;
      }
    }
    return this.configurar(true);
  }

  /** El motor de beats lo conecta extension.ts; sin él, la pestaña Squads dice que no está disponible. */
  usarBeats(b: Beats) {
    this.beats = b;
    b.onCambio(() => { this.enviarBeats(); void this.equipos?.enviarEquipos();
      for (const s of this.sesiones.values()) void s.then((x) => x.recargarAgentes()).catch(() => {}); });
    b.onResultado(async (r) => {
      this.enviar({ t: "beat", r });
      const icono = { ok: "✔", error: "✗", corriendo: "⏳", "saltado-tope": "⛔" }[r.estado];
      const texto = `${icono} ${r.agente} ${t(r.estado === "saltado-tope" ? "h.beat.tope" : "beat.termino")}: ${r.resumen.split("\n")[0]}`;
      const ver = await (r.estado === "error" ? vscode.window.showErrorMessage : vscode.window.showInformationMessage)(texto, t("h.ver"));
      if (ver) { await vscode.commands.executeCommand("lucas.chat.focus"); await this.recibir({ t: "abrirHiloBeat", hilo: r.hilo }, () => {}); }
    });
    this.enviarBeats();
  }
  private enviarBeats() { this.enviar({ t: "beats", lista: this.beats?.listar() ?? null }); }
  async mostrarAgentes() { await vscode.commands.executeCommand("lucas.chat.focus"); this.enviar({ t: "verAgentes" }); this.enviarBeats(); }

  private carpeta(): string | undefined {
    const doc = vscode.window.activeTextEditor?.document.uri;
    return (doc && vscode.workspace.getWorkspaceFolder(doc) || vscode.workspace.workspaceFolders?.[0])?.uri.fsPath;
  }
  private enviar(m: unknown) { for (const w of this.vistas) void w.postMessage(m); this.remoto?.emitir(m); }
  private prefs = () => this.ctx.globalState.get<Prefs>("lucas.prefs") ?? {};
  private emitir = (e: Evento) => this.enviar({ t: "evento", e });

  private preguntar = (p: Omit<Extract<Evento, { t: "permiso" }>, "t" | "id" | "ts">, signal: AbortSignal, emitir = this.emitir) =>
    new Promise<{ ok: boolean; valor?: string }>((listo) => {
      if (signal.aborted) return listo({ ok: false });  // turno ya parado: no sale tarjeta que nunca se resolvería
      const id = randomBytes(8).toString("hex");
      const e: Evento = { t: "permiso", id, ...p, ts: Date.now() };
      this.permisos.set(id, { ok: (ok, valor) => listo({ ok, valor }), e });
      // Al parar, la tarjeta pendiente se cierra en todas las vistas (si no, queda activa y su clic no hace nada).
      signal.addEventListener("abort", () => { if (this.permisos.delete(id)) this.enviar({ t: "permisoCerrado", id }); listo({ ok: false }); }, { once: true });
      emitir(e);
    });
  private permisoCon = (emitir: (e: Evento) => void) => async (de: string, herramienta: string, detalle: string, signal: AbortSignal) =>
    (await this.preguntar({ de, herramienta, detalle }, signal, emitir)).ok;
  private pedirPermiso = this.permisoCon(this.emitir);
  /** "Preguntarme": la misma tarjeta de permisos, con el modelo propuesto y un selector con los demás. */
  private preguntarModeloCon = (emitir: (e: Evento) => void) => async (de: string, para: string, tarea: string, propuesto: string, opciones: Modelo[], signal: AbortSignal) => {
    const r = await this.preguntar({ de, herramienta: "modelo", detalle: `${para}: ${tarea.slice(0, 160)}`, propuesto,
      opciones: opciones.map(({ value, nombre }) => ({ value, nombre })) }, signal, emitir);
    return r.ok ? r.valor ?? propuesto : undefined;
  };
  private preguntarModelo = this.preguntarModeloCon(this.emitir);
  private modelos = async (m: MotorId): Promise<Modelo[]> => m === "claude"
    ? (this.catalogo().modelos ?? []).filter((x) => x.value !== "default").map((x) => ({ value: x.value, nombre: x.displayName }))
    : (await modelosCodex()).map((x) => ({ value: x.slug, nombre: x.nombre, niveles: x.niveles }));

  /** Una Sesion por carpeta de trabajo; `nueva` la rehace (agentes recargados, contextos limpios). */
  sesion(nueva = false): Promise<Sesion> | undefined {
    const cwd = this.carpeta();
    if (!cwd) return;
    if (!this.beats) {  // un motor de beats por ventana, arranca al abrir
      const beats = crearBeats({ cwd, env: this.env, avisar: (t) => void vscode.window.showWarningMessage(t), alEvento: (hilo, e) => this.enviar({ t: "eventoHilo", hilo, e }), herramientasDe: (a, c) => this.equipos?.herramientas(a, c.signal, c.asignar) ?? [],
        elegirModelo: async (motor, tarea) => (this.prefs().eleccion ?? "lucas") !== "lucas" ? undefined
          : modeloPara(await clasificarClaude(tarea, await this.env("claude")), motor, await this.modelos(motor))?.value });
      this.equipos = new PuenteEquipos({ cwd, beats, env: this.env, enviar: (m) => this.enviar(m), pedirPermiso: this.pedirPermiso, permisoCon: this.permisoCon,
        resolver: resolverModelo({ prefs: this.prefs, modelos: this.modelos, preguntarModelo: this.preguntarModelo }),
        alCrear: (emitir = this.emitir) => modeloAlCrear({ prefs: this.prefs, modelos: this.modelos,
          clasificar: async (t) => clasificarClaude(t, await this.env("claude")) }, this.preguntarModeloCon(emitir)),
        abrir: async (ruta) => { await mkdir(join(ruta, ".."), { recursive: true }); await writeFile(ruta, "", { flag: "a" }); await vscode.window.showTextDocument(vscode.Uri.file(ruta)); },
        confirmar: async (texto, boton = t("despedir")) => (await vscode.window.showWarningMessage(texto, { modal: true }, boton)) === boton,
        notificar: (r) => void vscode.window.showInformationMessage(`📋 ${r.equipo}: ${r.texto.split("\n")[0].slice(0, 200)}`) });
      this.usarBeats(beats);
    }
    if (nueva || !this.sesiones.has(cwd)) {
      const s = Sesion.crear({ beats: this.beats, herramientasDe: (a, sig) => this.equipos?.herramientas(a, sig) ?? [], cwd, plantillas: join(this.ctx.extensionPath, "plantillas"),
        emitir: this.emitir, pedirPermiso: this.pedirPermiso, preguntarModelo: this.preguntarModelo, modelos: this.modelos, env: this.env,
        tope: vscode.workspace.getConfiguration("lucas").get("topeVueltas", 10), prefs: this.prefs });
      s.catch(() => this.sesiones.delete(cwd));
      this.sesiones.set(cwd, s);
    }
    return this.sesiones.get(cwd);
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.montar(view.webview);
    view.onDidDispose(() => this.vistas.delete(view.webview));
  }
  abrirEnEditor() {
    const p = vscode.window.createWebviewPanel("lucas.editor", "Lucas Agents", vscode.ViewColumn.Active, { retainContextWhenHidden: true });
    p.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, "logo", "lucas.svg");
    this.montar(p.webview);
    p.onDidDispose(() => this.vistas.delete(p.webview));
  }
  private montar(w: vscode.Webview) {
    this.vistas.add(w);
    w.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, "dist"), vscode.Uri.joinPath(this.ctx.extensionUri, "media")] };
    const nonce = randomBytes(16).toString("base64");
    const uri = (...p: string[]) => w.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, ...p));
    w.html = `<!DOCTYPE html><html lang="${idioma()}"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; img-src ${w.cspSource} data:; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="stylesheet" href="${uri("media", "estilos.css")}"></head>
<body><script nonce="${nonce}" src="${uri("dist", "webview.js")}"></script></body></html>`;
    w.onDidReceiveMessage((m: DelWebview) => this.recibir(m, (x) => void w.postMessage(x)).catch((err) =>
      this.emitir({ t: "error", de: "sistema", texto: (err as Error).message, ts: Date.now() })));
  }

  /** Acceso desde el celular: servidor en 127.0.0.1 que Tailscale Serve publica solo dentro de la tailnet. */
  apagarRemoto() { this.remoto?.cerrar(); this.remoto = undefined; this.barra?.dispose(); this.barra = undefined; }
  async alternarRemoto() {
    if (this.remoto) { this.apagarRemoto(); return void vscode.window.showInformationMessage(t("h.remoto.off")); }
    const puerto = vscode.workspace.getConfiguration("lucas").get("remoto.puerto", 7777);
    const r = new Remoto({ puerto, raiz: this.ctx.extensionPath,
      recibir: (m) => void this.recibir(m as DelWebview, (x) => r.emitir(x), true).catch((err) =>
        this.emitir({ t: "error", de: "sistema", texto: (err as Error).message, ts: Date.now() })),
      alConectar: async () => {
        const s = await this.sesion()?.catch(() => undefined);
        if (!s) return [{ t: "sinCarpeta" }];
        const eventos = [...await Hilo.leer(s.archivoHilo), ...[...this.permisos.values()].map((p) => p.e)];
        return [{ t: "idioma", idioma: idioma() }, { t: "reset", eventos }];
      } });
    await r.iniciar();
    this.remoto = r;
    this.barra = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
    this.barra.text = t("h.remoto.barra"); this.barra.tooltip = t("h.remoto.pin", { p: r.pin }); this.barra.command = "lucas.remoto";
    this.barra.show();
    const comando = `tailscale serve --bg ${puerto}`;
    const b = await vscode.window.showInformationMessage(t("h.remoto.on", { p: r.pin, c: comando }), t("h.remoto.copiar"));
    if (b) await vscode.env.clipboard.writeText(comando);
  }

  /** Modelos (con nombre legible: "Opus 5.5") y comandos "/" de Claude; se guardan en globalState y se usan mientras se refrescan. */
  private catalogo() {
    const c = this.ctx.globalState.get<{ modelos: ModelInfo[]; comandos: { nombre: string; descripcion: string }[] }>("lucas.catalogo");
    return { modelos: c?.modelos.map((m) => ({ value: m.value, displayName: m.description.split(" · ")[0] || m.displayName, supportedEffortLevels: m.supportedEffortLevels })),
      comandos: c?.comandos };
  }
  private async refrescarCatalogo() {
    const cwd = this.carpeta();
    if (!cwd) return;
    const c = await this.env("claude").then((e) => catalogoClaude(cwd, e)).catch(() => undefined);  // Claude sin configurar: se queda la caché o la lista fija
    if (!c) return;
    await this.ctx.globalState.update("lucas.catalogo", c);
    const s = await this.sesion()?.catch(() => undefined);
    if (s) await this.estado(s);
  }

  /** Nunca lanza: si algo falla, igual sale el estado mínimo (si no, el botón se queda en Parar). */
  private async estado(s: Sesion) {
    try {
      const codex = s.agentes.some((a) => a.motor === "codex") ? await modelosCodex().catch(() => []) : [];
      this.enviar({ t: "estado", hilo: basename(s.archivoHilo), trabajando: s.trabajando,
        agentes: s.agentes.map((a) => a.nombre), orquestador: s.orquestador.nombre, prefs: this.prefs(), ...this.catalogo(),
        codex: codex.length ? codex : undefined });
    } catch (err) {
      this.enviar({ t: "estado", hilo: basename(s.archivoHilo), trabajando: s.trabajando, agentes: s.agentes.map((a) => a.nombre), orquestador: s.orquestador.nombre, prefs: {} });
      this.emitir({ t: "error", de: "sistema", texto: t("h.estado", { x: (err as Error).message }), ts: Date.now() });
    }
  }

  private async recibir(m: DelWebview, responder: (x: unknown) => void, web = false) {
    if (m.t === "permiso") { this.permisos.get(m.id)?.ok(m.ok, m.valor); this.permisos.delete(m.id); return; }
    if (m.t === "remoto") return this.alternarRemoto();
    if (m.t === "configurar") return this.configurar(true, "cuentas");
    if (m.t === "idioma") return void vscode.workspace.getConfiguration("lucas").update("idioma", m.idioma, vscode.ConfigurationTarget.Global);
    if (m.t === "cuenta") return this.cuenta(m.motor, m.accion);
    if (m.t === "prefs") return void this.ctx.globalState.update("lucas.prefs", m.prefs);
    if (m.t === "listarBeats") return this.enviarBeats();
    if (PuenteEquipos.MENSAJES.has(m.t)) { this.sesion(); if (await this.equipos?.recibir(m)) return; }
    if (m.t === "correrYa" || m.t === "pausar" || m.t === "crear") {
      if (!this.beats) return this.enviarBeats();
      if (m.t === "correrYa") return void this.beats.correrYa(m.nombre).catch((err) =>
        this.emitir({ t: "error", de: m.nombre, texto: (err as Error).message, ts: Date.now() }));  // el beat corre en segundo plano
      if (m.t === "pausar") return this.beats.pausar(m.nombre, m.pausado);
      if (!/^[\w-]+$/.test(m.o.nombre)) return responder({ t: "crearError", texto: t("v.caracteres") });
      try { for (const a of await this.beats.crear(m.o)) void vscode.window.showWarningMessage(a); } catch (err) { return responder({ t: "crearError", texto: (err as Error).message }); }
      responder({ t: "creado", nombre: m.o.nombre });
      return this.enviarBeats();
    }
    if (m.t === "listo") responder({ t: "idioma", idioma: idioma() });
    if (m.t === "listo" && !this.catalogado) { this.catalogado = true; void this.refrescarCatalogo(); }
    if (m.t === "bienvenidaLista") return void this.ctx.globalState.update("lucas.bienvenida", true);
    if (m.t === "listo") void this.estadoCuentas(true).then((c) => {
      // Bienvenida: solo hasta terminarla o hasta que haya un motor listo. Si ya hay sesión del CLI, no se muestra nada.
      const vista = this.mostrarCuentas ? "cuentas" : !this.ctx.globalState.get("lucas.bienvenida") && !c.claude.ok && !c.codex.ok ? "bienvenida" : undefined;
      this.mostrarCuentas = false;
      this.enviar({ t: "cuentas", cuentas: c, vista });
    });
    if (m.t === "nuevo" && (await this.sesion()?.catch(() => undefined))?.trabajando)  // rehacer la Sesion dejaría el turno viejo vivo en el chat nuevo
      throw new Error(t("h.turno"));
    const p = this.sesion(m.t === "nuevo");
    if (!p) { this.enviar({ t: "sinCarpeta" }); return; }
    const s = await p;
    const cwd = this.carpeta()!;
    switch (m.t) {
      case "listo": case "nuevo": if (m.t === "nuevo") this.enviar({ t: "reset", eventos: [] }); return this.estado(s);
      case "parar": return s.parar();
      case "historial": return responder({ t: "hilos", lista: await s.resumenHilos() });
      case "renombrar": return s.renombrar(m.texto);
      case "soltar": {  // arrastre desde el Explorador de VS Code o con ruta: imágenes como imagen, el resto como #ruta
        for (const u of m.uris) {
          const ruta = vscode.Uri.parse(u).fsPath, rel = aBarras(relative(cwd, ruta));
          const tipo = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[ruta.split(".").pop()!.toLowerCase()];
          if (tipo) responder({ t: "imagen", tipo, datos: (await readFile(ruta)).toString("base64") });
          else if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(t("h.fuera.proyecto", { x: ruta }));
          else responder({ t: "insertar", texto: `#${rel} ` });
        }
        return;
      }
      case "abrirHilo": { const eventos = await s.abrirHilo(m.archivo); this.enviar({ t: "reset", eventos }); return this.estado(s); }
      case "agente": return this.nuevoAgente(m.nombre);
      case "abrirHiloBeat": { const eventos = await s.abrirHilo(basename(m.hilo)); this.enviar({ t: "reset", eventos }); this.enviar({ t: "verChat" }); return this.estado(s); }
      case "rechazar": {
        const rel = relative(cwd, resolve(cwd, m.archivo));
        if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(t("h.fuera", { x: m.archivo }));
        return rechazar(cwd, m.archivo);
      }
      case "diff": {
        const rel = relative(cwd, resolve(cwd, m.archivo));
        if (rel.startsWith("..") || isAbsolute(rel)) throw new Error(t("h.fuera", { x: m.archivo }));
        return web ? responder({ t: "diffTexto", archivo: m.archivo, texto: await verDiff(cwd, m.archivo) }) : this.verDiff(cwd, m.archivo);
      }
      case "adjuntarArchivo": {
        const r = await vscode.window.showOpenDialog({ canSelectMany: true, defaultUri: vscode.Uri.file(cwd) });
        for (const u of r ?? []) responder({ t: "insertar", texto: `#${aBarras(relative(cwd, u.fsPath))} ` });
        return;
      }
      case "adjuntarSeleccion": {
        const ed = vscode.window.activeTextEditor;
        if (!ed) return;
        const sel = ed.selection, rel = aBarras(relative(cwd, ed.document.uri.fsPath));
        const [a, b] = [sel.start.line + 1, sel.end.line + 1];
        // Si está dentro de la carpeta, expandirAdjuntos pone el contenido al enviar; si no, va el texto tal cual.
        responder({ t: "insertar", texto: rel.startsWith("..") || ed.document.isUntitled
          ? `\n\`\`\`\n${ed.document.getText(sel.isEmpty ? undefined : sel)}\n\`\`\`\n` : `#${rel}${sel.isEmpty ? "" : `:${a}-${b}`} ` });
        return;
      }
      case "enviar": {
        const c = (await this.estadoCuentas()).claude;
        if (!c.ok) {
          this.emitir({ t: "error", de: "sistema", texto: t("h.claude.nolisto", { x: c.texto }), ts: Date.now() });
          responder({ t: "insertar", texto: m.texto });  // el texto vuelve a la caja: no se pierde
          void this.configurar(true, "cuentas");
          return this.estado(s);
        }
        const dir = join(raiz(cwd), "imagenes");
        const rutas: string[] = [], { validas, avisos } = imagenesPermitidas(m.imagenes);
        for (const a of avisos) this.emitir({ t: "error", de: "sistema", texto: a, ts: Date.now() });
        for (const [i, img] of validas.entries()) {
          const ext = { "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" }[img.tipo] ?? "png";
          await mkdir(dir, { recursive: true });
          const ruta = join(dir, `${Date.now()}-${i}.${ext}`);
          await writeFile(ruta, Buffer.from(img.datos, "base64"));
          rutas.push(ruta);
        }
        const turno = s.turno(m.texto, rutas);
        void this.estado(s);
        await turno;
        return this.estado(s);
      }
    }
  }

  private async verDiff(cwd: string, archivo: string) {
    const uri = vscode.Uri.file(join(cwd, archivo));
    const git = vscode.extensions.getExtension("vscode.git");
    const api = git && (git.isActive ? git.exports : await git.activate())?.getAPI(1);
    if (api) await vscode.commands.executeCommand("vscode.diff", api.toGitUri(uri, "HEAD"), uri, t("h.diff", { a: archivo }));
    else await vscode.window.showTextDocument(uri);
  }

  async nuevoAgente(nombre?: string) {
    const p = this.sesion();
    if (!p) return void vscode.window.showWarningMessage(t("h.carpeta"));
    nombre ||= await vscode.window.showInputBox({ prompt: t("h.agente.prompt"), validateInput: (v) => /^[\w-]+$/.test(v) ? undefined : t("v.caracteres") });
    if (!nombre) return;
    const ruta = await (await p).nuevoAgente(nombre);
    await vscode.window.showTextDocument(vscode.Uri.file(ruta));
    vscode.window.showInformationMessage(t("h.agente.edita"));
  }
}
