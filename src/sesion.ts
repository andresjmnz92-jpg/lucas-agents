// src/sesion.ts — el cableado que comparten la CLI y la extensión
import { join, basename } from "node:path";
import { mkdir, readdir, readFile, copyFile, writeFile } from "node:fs/promises";
import { parsearAgente, validarEquipo, type Agente } from "./agentes";
import { acortarPrompts, cargarTodos, dirHilos, dirLucas, migrar, rotosMigracion } from "./lucas-dir";
import { Hilo, tituloDe, type Evento } from "./hilo";
import { Motor, type Ejecutor, type Resolver } from "./motor";
import { SesionClaude, resumirClaude, tituloClaude, type PedirPermiso, type PrefsClaude, type HerramientaSdk, type ModeloAlCrear } from "./claude";
import { correrCodex, ESFUERZOS_CODEX, type Sandbox } from "./codex";
import { argsHooksCodex, lineasCodex } from "./extras";
import { buscarModelo, clasificarClaude, modeloPara, ALIAS_CLAUDE, NIVEL, type Categoria, type Eleccion, type Modelo } from "./modelos";
import { fotoCambios, cambiadosDesde } from "./cambios";
import { expandirAdjuntos } from "./adjuntos";
import type { MotorId } from "./cuentas";
import type { Beats } from "./beats-tipos";
import { t, idioma } from "../media/i18n";

/** Lo que el usuario elige en la caja de entrada; se lee en cada turno. */
export interface Prefs { modelo?: string; esfuerzo?: PrefsClaude["esfuerzo"]; permisos?: PrefsClaude["permisos"];
  codexModelo?: string; codexEsfuerzo?: string; codexSandbox?: Sandbox; eleccion?: Eleccion }
type Orquestar = (texto: string, signal: AbortSignal, imagenes: string[], modelo?: string) => Promise<string>;
interface Opciones {
  cwd: string; plantillas: string; emitir: (e: Evento) => void; pedirPermiso: PedirPermiso; tope: number;
  env?: (motor: MotorId) => Promise<Record<string, string>>;  // la extensión: env con o sin API key; lanza si el motor no está listo
  prefs?: () => Prefs;
  modelos?: (motor: MotorId) => Promise<Modelo[]>;  // listas reales: catálogo de Claude y models_cache de Codex
  /** "Preguntarme": tarjeta con el modelo propuesto y los demás; undefined = el usuario no eligió (turno parado). */
  preguntarModelo?: (de: string, para: string, tarea: string, propuesto: string, lista: Modelo[], signal: AbortSignal) => Promise<string | undefined>;
  clasificar?: (texto: string) => Promise<Categoria>;
  herramientasDe?: (a: Agente, signal: AbortSignal) => HerramientaSdk[];  // extras por agente (equipos)
  beats?: Beats;  // si viene, el orquestador puede listar, crear, pausar y correr agentes con beat
  ejecutor?: Ejecutor; orquestar?: Orquestar; titular?: (texto: string) => Promise<string>;  // para pruebas: reemplazan a Claude y Codex
  acortar?: (texto: string, tipo: "rol" | "heartbeat") => Promise<string>;
}

/** La regla de modelo de una delegación (pedir_a, asignar) o de un agente nuevo; un string = el usuario no eligió. */
export const resolverModelo = (o: Pick<Opciones, "prefs" | "modelos" | "preguntarModelo">): Resolver => async (a, tarea, pedido, de, signal) => {
  const p = o.prefs?.() ?? {}, modo = p.eleccion ?? "lucas";
  if (modo === "fijo" || de === "usuario") return {};
  const lista = await o.modelos?.(a.motor) ?? [];
  let elegido = buscarModelo(pedido.modelo, lista);
  if (modo === "preguntar") {
    const propuesto = elegido ?? buscarModelo((a.motor === "codex" && p.codexModelo) || a.modelo, lista) ?? lista[0];
    if (!propuesto || !o.preguntarModelo) return {};
    const v = await o.preguntarModelo(de, a.nombre, tarea, propuesto.value, lista, signal);
    if (!v) return t("s.sin.modelo.deleg");
    elegido = buscarModelo(v, lista);
  }
  if (!elegido) return {};
  const r = a.motor === "codex" && pedido.razonamiento && (elegido.niveles ?? ESFUERZOS_CODEX).includes(pedido.razonamiento) ? pedido.razonamiento : undefined;
  return { modelo: elegido.value, razonamiento: r, etiqueta: [elegido.nombre, ...r ? [t("s.razonamiento", { x: NIVEL(r) })] : []].join(" · ") };
};

/** Al crear un agente un modelo válido pedido se respeta en cualquier modo (es configuración, no el turno); en "Preguntarme"
 * la tarjeta propone el pedido o el clasificado. `preguntar` = dónde sale la tarjeta (chat o pop-up). */
export const modeloAlCrear = (o: Pick<Opciones, "prefs" | "modelos" | "clasificar">, preguntar?: Opciones["preguntarModelo"]): ModeloAlCrear =>
  async (motor, nombre, tarea, pedido, de, signal) => {
    const lista = await o.modelos?.(motor) ?? [];
    const elegido = buscarModelo(pedido, lista);
    if ((o.prefs?.().eleccion ?? "lucas") !== "preguntar" || !preguntar) return { modelo: elegido?.value };
    const propuesto = elegido ?? (o.clasificar && modeloPara(await o.clasificar(tarea), motor, lista)) ?? lista[0];
    if (!propuesto) return {};
    const v = await preguntar(de, nombre, tarea, propuesto.value, lista, signal);
    return v ? { modelo: buscarModelo(v, lista)?.value } : t("s.sin.modelo.crear");
  };

const TIPOS_IMAGEN = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export const MAX_IMAGENES = 10, MAX_MB_IMAGEN = 5;
/** Imágenes que se aceptan en un turno: png/jpg/gif/webp, hasta 10 y 5 MB cada una. `avisos` dice qué se dejó fuera. */
export function imagenesPermitidas<T extends { tipo: string; datos: string }>(imgs: T[]): { validas: T[]; avisos: string[] } {
  const avisos: string[] = [], validas: T[] = [];
  for (const i of imgs) {
    if (!TIPOS_IMAGEN.has(i.tipo)) avisos.push(t("s.img.tipo", { x: i.tipo || t("s.sin.tipo") }));
    else if (i.datos.length * 3 / 4 > MAX_MB_IMAGEN * 1024 * 1024) avisos.push(t("s.img.mb", { n: MAX_MB_IMAGEN }));
    else if (validas.length >= MAX_IMAGENES) { avisos.push(t("s.img.max", { n: MAX_IMAGENES })); break; }
    else validas.push(i);
  }
  return { validas, avisos };
}

export class Sesion {
  readonly dirAgentes: string;
  private readonly dirHilos: string;
  private hilo: Hilo;
  private abort?: AbortController;
  private constructor(private o: Opciones, readonly agentes: Agente[], readonly orquestador: Agente,
    private motor: Motor, private orquestar: Orquestar) {
    this.dirAgentes = dirLucas(o.cwd);
    this.dirHilos = dirHilos(o.cwd);
    this.hilo = new Hilo(this.nombreHilo());
  }

  /** Migra .multiagente/ si hace falta y crea a Lucas (.lucas/lucas/<agente>/AGENTS.md) si no existe. Devuelve true si lo creó. */
  static async prepararAgentes(cwd: string, plantillas: string): Promise<boolean> {
    await migrar(cwd);
    const dir = dirLucas(cwd);
    await mkdir(dir, { recursive: true });
    if ((await readdir(dir)).length) return false;
    const origen = idioma() === "es" ? plantillas : join(plantillas, idioma());
    for (const f of (await readdir(origen)).filter((x) => x.endsWith(".md"))) {
      await mkdir(join(dir, f.slice(0, -3)), { recursive: true });
      await copyFile(join(origen, f), join(dir, f.slice(0, -3), "AGENTS.md"));
    }
    return true;
  }

  /** Orquestador de la plantilla vieja (solo-lectura): se cambia solo por la nueva, una vez; el original queda en AGENTS.respaldo.md. */
  static async actualizarPlantilla(cwd: string, plantillas: string): Promise<boolean> {
    const dir = join(dirLucas(cwd), "claude"), actual = join(dir, "AGENTS.md"), respaldo = join(dir, "AGENTS.respaldo.md");
    const texto = await readFile(actual, "utf8").catch(() => undefined);
    if (texto === undefined || await readFile(respaldo).then(() => true, () => false)) return false;
    try { const a = parsearAgente("claude", texto); if (!a.orquestador || a.permisos !== "solo-lectura") return false; } catch { return false; }
    await writeFile(respaldo, texto, "utf8");
    await copyFile(join(idioma() === "es" ? plantillas : join(plantillas, idioma()), "claude.md"), actual);
    return true;
  }

  static async crear(o: Opciones): Promise<Sesion> {
    const migrado = await migrar(o.cwd);
    await Sesion.prepararAgentes(o.cwd, o.plantillas);
    if (migrado) o.emitir({ t: "mensaje", de: "sistema", para: "usuario", ts: Date.now(),
      texto: t("s.migrado") +
        (rotosMigracion.get(o.cwd)?.length ? t("s.migrado.roto", { x: rotosMigracion.get(o.cwd)!.join(", ") }) : "") });
    const acortados = await acortarPrompts(o.cwd, o.plantillas, o.acortar ?? (async (t, k) => resumirClaude(t, k, await o.env?.("claude"))));
    if (acortados) o.emitir({ t: "mensaje", de: "sistema", para: "usuario", ts: Date.now(),
      texto: t("s.acortados", { n: acortados }) });
    if (await Sesion.actualizarPlantilla(o.cwd, o.plantillas)) o.emitir({ t: "mensaje", de: "sistema", para: "usuario", ts: Date.now(), texto: t("s.plantilla") });
    const agentes = await cargarTodos(o.cwd);
    const orq = validarEquipo(agentes);
    let s: Sesion | undefined;
    const emitir = (e: Evento) => { o.emitir(e); s?.hilo.agregar(e).catch(() => {}); };

    const hilosCodex = new Map<string, string>();
    const sesiones = new Map<string, SesionClaude>();
    const ejecutor: Ejecutor = o.ejecutor ?? (async (a, tarea, signal, m) => {
      const imagenes = s!.vieronImagenes.has(a.nombre) ? [] : s!.imagenesTurno;
      s!.vieronImagenes.add(a.nombre);
      if (a.motor === "codex") {
        const r = await correrCodex({ cwd: o.cwd, signal, env: await o.env?.("codex"),
          tarea: hilosCodex.has(a.nombre) ? tarea : `${a.instrucciones}\n\n${t("prompt.idioma")}${await lineasCodex(o.cwd, a)}\n\n---\n${t("prompt.tarea")}\n${tarea}`, extra: await argsHooksCodex(o.cwd, a),
          sandbox: a.permisos === "editar" ? o.prefs?.().codexSandbox ?? "workspace-write" : "read-only", modelo: m?.modelo ?? o.prefs?.().codexModelo, esfuerzo: m?.razonamiento ?? o.prefs?.().codexEsfuerzo, threadId: hilosCodex.get(a.nombre), imagenes,
          onEvento: (tipo, t) => { if (tipo === "comando") emitir({ t: "herramienta", de: a.nombre, nombre: "shell", detalle: t.slice(0, 200), ts: Date.now() }); } });
        hilosCodex.set(a.nombre, r.threadId);
        return r.texto;
      }
      if (!sesiones.has(a.nombre)) sesiones.set(a.nombre, new SesionClaude({ agente: a, cwd: o.cwd, emitir, pedirPermiso: o.pedirPermiso, env: o.env && (() => o.env!("claude")),
        prefs: () => ({ permisos: o.prefs?.().permisos }), extras: o.herramientasDe && ((sig) => o.herramientasDe!(a, sig)) }));
      return sesiones.get(a.nombre)!.enviar(tarea, signal, imagenes, m?.modelo);
    });
    const resolver = resolverModelo(o);
    const motor = new Motor({ agentes, emitir, tope: o.tope, ejecutor, resolver });
    let orquestar = o.orquestar;
    if (!orquestar) {
      o.titular ??= async (t) => tituloClaude(t, await o.env?.("claude"));
      o.clasificar ??= async (t) => clasificarClaude(t, await o.env?.("claude"));
      const sc = new SesionClaude({ agente: orq, cwd: o.cwd, emitir, pedirPermiso: o.pedirPermiso, motor, beats: o.beats, alCrear: modeloAlCrear(o, o.preguntarModelo), extras: o.herramientasDe && ((sig) => o.herramientasDe!(orq, sig)),
        modelos: async () => o.modelos ? "Modelos reales: " + (await Promise.all((["claude", "codex"] as const).map(async (m) =>
          `${m}: ${(await o.modelos!(m)).map((x) => `${x.value}${x.niveles ? ` (${x.niveles.join("/")})` : ""}`).join(", ")}`))).join("; ") : "", env: o.env && (() => o.env!("claude")),
        prefs: () => { const p = o.prefs?.(); return { modelo: p?.modelo, esfuerzo: p?.esfuerzo, permisos: p?.permisos }; } });
      orquestar = (texto, signal, imagenes, modelo) => sc.enviar(texto, signal, imagenes, modelo);
    }
    s = new Sesion({ ...o, emitir }, agentes, orq, motor, orquestar);
    return s;
  }

  private titulado = false;
  private imagenesTurno: string[] = [];
  private vieronImagenes = new Set<string>();  // agentes que ya recibieron las imágenes de este turno
  private nombreHilo() { return join(this.dirHilos, `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`); }

  get archivoHilo() { return this.hilo.archivo; }
  get trabajando() { return !!this.abort; }

  async turno(entrada: string, imagenes: string[]): Promise<void> {
    if (this.abort) throw new Error(t("s.turno.curso"));
    this.abort = new AbortController();
    const { emitir, cwd } = this.o;
    const antes = await fotoCambios(cwd).catch(() => new Map<string, string>());
    try {
      this.imagenesTurno = imagenes; this.vieronImagenes.clear();
      const texto = await expandirAdjuntos(entrada, cwd);
      const destino = texto.match(/^@(\S+)\s/)?.[1], solo = texto.trim().match(/^@(\S+)$/)?.[1];
      this.motor.nuevoTurno();
      if (solo && solo !== this.orquestador.nombre) {
        emitir({ t: "error", de: "sistema", texto: t("s.falta.tarea", { n: solo }), ts: Date.now() });
      } else if (destino && destino !== this.orquestador.nombre) {
        await this.motor.pedirA(destino, texto.replace(/^@\S+\s/, ""), "usuario", this.abort.signal);
      } else {
        emitir({ t: "mensaje", de: "usuario", para: this.orquestador.nombre, texto, ts: Date.now() });
        if (!this.titulado) void this.autoTitulo(entrada);
        const r = await this.orquestar(texto.replace(/^@\S+\s/, ""), this.abort.signal, imagenes, await this.modeloTurno(texto));
        emitir({ t: "mensaje", de: this.orquestador.nombre, para: "usuario", texto: r, ts: Date.now() });
      }
    } catch (err) {
      emitir({ t: "error", de: "sistema", texto: (err as Error).message, ts: Date.now() });
    } finally {
      this.abort = undefined;
      const archivos = await cambiadosDesde(cwd, antes).catch(() => []);
      if (archivos.length) emitir({ t: "cambios", archivos, ts: Date.now() });
    }
  }

  /** "Lucas decide" sin modelo fijado en el chip: clasificación barata → Haiku / Sonnet / Opus para este turno. */
  private async modeloTurno(texto: string): Promise<string | undefined> {
    const p = this.o.prefs?.() ?? {};
    if ((p.eleccion ?? "lucas") !== "lucas" || p.modelo || !this.o.clasificar) return;
    const categoria = await this.o.clasificar(texto).catch((): Categoria => "normal");
    const lista = await this.o.modelos?.("claude") ?? [];
    const m = modeloPara(categoria, "claude", lista) ?? modeloPara(categoria, "claude", ALIAS_CLAUDE)!;
    this.o.emitir({ t: "modelo", de: this.orquestador.nombre, modelo: m.nombre, categoria, ts: Date.now() });
    return m.value;
  }

  parar() { this.abort?.abort(); }
  /** Cambiar de hilo en pleno turno partiría la conversación en dos archivos: se rechaza. */
  private sinTurno(que: string) { if (this.abort) throw new Error(t("s.turno.antes", { que })); }
  nuevoHilo() { this.sinTurno(t("s.que.nuevo")); this.hilo = new Hilo(this.nombreHilo()); this.titulado = false; }
  async abrirHilo(archivo: string): Promise<Evento[]> {
    this.sinTurno(t("s.que.abrir"));
    const nombre = basename(archivo);
    if (!/^[\w.-]+\.jsonl$/.test(nombre)) throw new Error(t("s.hilo.invalido", { x: archivo }));
    if (!(await this.hilos()).includes(nombre)) throw new Error(t("s.hilo.noexiste", { n: nombre }));
    const hilo = new Hilo(join(this.dirHilos, nombre));
    const eventos = await Hilo.leer(hilo.archivo);
    this.sinTurno(t("s.que.abrir"));
    this.hilo = hilo;
    this.titulado = !!tituloDe(eventos) || eventos.some((e) => e.t === "mensaje");
    return eventos;
  }
  renombrar(texto: string) {
    const t = texto.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!t) return;
    this.titulado = true;
    this.o.emitir({ t: "titulo", texto: t, ts: Date.now() });
  }
  /** Con haiku si Claude está listo; si falla, las primeras 6 palabras. */
  private async autoTitulo(texto: string) {
    this.titulado = true;
    const hilo = this.hilo;
    const t = await this.o.titular?.(texto).catch(() => "") || texto.split(/\s+/).slice(0, 6).join(" ");
    if (hilo === this.hilo) this.renombrar(t);
  }
  /** Hilos con su título y la fecha del último evento, del más reciente al más viejo. */
  async resumenHilos(): Promise<{ archivo: string; titulo?: string; ts: number }[]> {
    const r = await Promise.all((await this.hilos()).map(async (archivo) => {
      const ev = await Hilo.leer(join(this.dirHilos, archivo));
      return { archivo, titulo: tituloDe(ev), ts: ev.at(-1)?.ts ?? 0 };
    }));
    return r.sort((a, b) => b.ts - a.ts);
  }
  async hilos(): Promise<string[]> {
    return (await readdir(this.dirHilos).catch(() => [])).filter((f) => f.endsWith(".jsonl")).sort().reverse();
  }
  /** Suma los agentes creados después de abrir la sesión (beats, squads) para que `@nombre` los encuentre. */
  async recargarAgentes() {
    const nuevos = await cargarTodos(this.o.cwd).catch(() => [] as Agente[]);
    for (const a of nuevos) if (!this.agentes.some((x) => x.nombre === a.nombre)) this.agentes.push(a);
    for (let i = this.agentes.length - 1; i >= 0; i--) if (!nuevos.some((x) => x.nombre === this.agentes[i].nombre)) this.agentes.splice(i, 1);
  }
  async nuevoAgente(nombre: string): Promise<string> {
    if (!/^[\w-]+$/.test(nombre)) throw new Error(t("m.nombre.invalido", { n: nombre }));
    await mkdir(join(this.dirAgentes, nombre), { recursive: true });
    const ruta = join(this.dirAgentes, nombre, "AGENTS.md");
    await writeFile(ruta, `---\nmotor: codex\npermisos: solo-lectura\n---\n${t("agente.plantilla")}\n`, { flag: "wx" });
    return ruta;
  }
}
