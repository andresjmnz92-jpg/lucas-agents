// src/equipos-vista.ts — puente entre el webview y los squads + pop-up directo. Sin vscode: Vista le pasa lo que necesita.
import { basename, join } from "node:path";
import { parsearFrecuencia, type Agente } from "./agentes";
import { cargarTodos, dirLucas, rutaMemoria } from "./lucas-dir";
import { t } from "../media/i18n";
import type { Beats } from "./beats-tipos";
import type { HerramientaSdk, ModeloAlCrear, PedirPermiso } from "./claude";
import type { Evento } from "./hilo";
import type { MotorId } from "./cuentas";
import type { Resolver } from "./motor";
import type { Asignar } from "./beats";
import { Directos, archivoDirecto } from "./directo";
import { editarAgenteManager, herramientasLucas } from "./herramientas-lucas";
import { archivar, dirHooks, guardarHooks, leerHooks, listarTools } from "./extras";
import { archivarSquad, crearEquipo, despedir, herramientasEquipos, herramientasManager, listarEquipos, rutaPlan, type Reporte } from "./equipos";

export type MensajeEquipos =
  | { t: "equipos" } | { t: "crearEquipo"; equipo: string; mision: string; frecuencia: string; modelo?: string; maxAgentes?: number; maxPorDia?: number }
  | { t: "despedir"; nombre: string } | { t: "verPlan"; equipo: string } | { t: "pausar"; nombre: string; pausado: boolean }
  | { t: "archivarSquad"; equipo: string } | { t: "abrirMemoria"; nombre: string } | { t: "editarAgente"; nombre: string }
  | { t: "abrirDirecto"; nombre: string } | { t: "enviarDirecto"; nombre: string; texto: string } | { t: "pararDirecto"; nombre: string }
  | { t: "abrirExtra" | "archivarExtra"; agente: string; tipo: "tool" | "hook"; nombre: string };

export interface Extras { tools: { nombre: string; descripcion: string }[]; hooks: { nombre: string; descripcion: string }[] }

export class PuenteEquipos {
  static readonly MENSAJES = new Set(["equipos", "crearEquipo", "despedir", "verPlan", "pausar", "archivarSquad", "abrirMemoria", "editarAgente", "abrirDirecto", "enviarDirecto", "pararDirecto", "abrirExtra", "archivarExtra"]);
  readonly directos: Directos;
  constructor(private o: { cwd: string; beats: Beats; env?: (m: MotorId) => Promise<Record<string, string>>;
    enviar: (m: unknown) => void; pedirPermiso: PedirPermiso; permisoCon: (emitir: (e: Evento) => void) => PedirPermiso;
    abrir: (ruta: string) => Promise<void>; confirmar: (texto: string, boton?: string) => Promise<boolean>; notificar: (r: Reporte) => void; resolver?: Resolver;
    /** La regla de modelo al crear, con la tarjeta "Preguntarme" saliendo por `emitir` (chat si no viene). */
    alCrear?: (emitir?: (e: Evento) => void) => ModeloAlCrear }) {
    this.directos = new Directos({ cwd: o.cwd, env: o.env, emitir: (agente, e) => o.enviar({ t: "eventoDirecto", agente, e }),
      pedirPermiso: (agente) => o.permisoCon((e) => o.enviar({ t: "eventoDirecto", agente, e })),
      extras: (a, s) => this.herramientas(a, s, undefined, (e) => o.enviar({ t: "eventoDirecto", agente: a.nombre, e })) });
  }

  private agentes = () => cargarTodos(this.o.cwd).catch(() => [] as Agente[]);
  private informar = (r: Reporte) => { this.o.enviar({ t: "reporte", r }); this.o.notificar(r); void this.enviarEquipos(); };
  /** Squads y, aparte, los agentes de Lucas (claude, codex, revisor) para su tarjeta. */
  async enviarEquipos() {
    const lucas = (await this.agentes()).filter((a) => a.dir?.startsWith(dirLucas(this.o.cwd)))
      .map((a) => ({ nombre: a.nombre, motor: a.motor, modelo: a.modelo, orquestador: a.orquestador }));
    const todos = await this.agentes(), extras: Record<string, Extras> = {};
    for (const a of todos) extras[a.nombre] = await this.extras(a);
    this.o.enviar({ t: "equipos", lista: await listarEquipos(this.o.cwd), lucas, extras });
  }
  /** Herramientas y hooks del agente para su tarjeta y su pop-up. */
  private async extras(a: Agente): Promise<Extras> {
    return { tools: (await listarTools(this.o.cwd, a)).map((t) => ({ nombre: t.nombre, descripcion: t.descripcion })),
      hooks: (await leerHooks(a)).map((h) => ({ nombre: h.nombre, descripcion: h.descripcion ?? h.herramientas })) };
  }
  /** Archivo de una herramienta (index.mjs) o de un hook; undefined si no existe. */
  private async rutaExtra(a: Agente, tipo: "tool" | "hook", nombre: string) {
    if (tipo === "hook") { const h = (await leerHooks(a)).find((x) => x.nombre === nombre); return h && { ruta: join(dirHooks(a), h.archivo), h }; }
    const t = (await listarTools(this.o.cwd, a)).find((x) => x.nombre === nombre);
    return t && { ruta: join(t.dir, "index.mjs"), dir: t.dir };
  }

  /** Herramientas extra por agente: Manager → contratar/asignar/informar/plan/editar_agente; Lucas (orquestador) → crear_squad y editar/hooks/tools. */
  herramientas(a: Agente, signal: AbortSignal, asignar?: Asignar, emitir?: (e: Evento) => void): HerramientaSdk[] {
    const { cwd, beats } = this.o, pedirPermiso = emitir ? this.o.permisoCon(emitir) : this.o.pedirPermiso, alCrear = this.o.alCrear?.(emitir);
    const recargar = () => beats.recargar();
    if (a.manager && a.equipo) return [...herramientasManager({ cwd, beats, manager: a, pedirPermiso, signal, informar: this.informar, resolver: this.o.resolver, alCrear,
      asignar: asignar ?? ((n, t, m) => beats.asignar(n, t, a.nombre, 1, m)) }), editarAgenteManager({ cwd, manager: a, pedirPermiso, signal, recargar })];
    if (a.orquestador) return [...herramientasEquipos({ cwd, beats, pedirPermiso, de: a.nombre, signal, alCrear }),
      ...herramientasLucas({ cwd, de: a.nombre, pedirPermiso, signal, recargar })];
    return [];
  }

  /** true si el mensaje era suyo. */
  async recibir(m: { t: string }): Promise<boolean> {
    const x = m as MensajeEquipos, { cwd, beats } = this.o;
    switch (x.t) {
      case "equipos": await this.enviarEquipos(); return true;
      case "crearEquipo":
        try { await crearEquipo(cwd, beats, { equipo: x.equipo, mision: x.mision, modelo: x.modelo, frecuencia: parsearFrecuencia(x.equipo, x.frecuencia), maxAgentes: x.maxAgentes, maxPorDia: x.maxPorDia }); }
        catch (err) { this.o.enviar({ t: "crearError", texto: (err as Error).message }); return true; }
        this.o.enviar({ t: "creado", nombre: `manager-${x.equipo}` }); await this.enviarEquipos();
        void beats.correrYa(`manager-${x.equipo}`, t("m.armar")).catch(() => {});  // arma su equipo ya; cada contratación pide aprobación
        return true;
      case "despedir": {
        const a = (await this.agentes()).find((y) => y.nombre === x.nombre);
        if (!a || !await this.o.confirmar(t("m.despedir.confirma", { n: x.nombre }))) return true;
        await despedir(cwd, x.nombre); await beats.recargar(); await this.enviarEquipos(); return true;
      }
      case "verPlan": await this.o.abrir(rutaPlan(cwd, x.equipo)); return true;
      case "archivarSquad":
        if (!await this.o.confirmar(t("m.squad.archivar.confirma", { e: x.equipo }), t("m.archivar.btn"))) return true;
        await archivarSquad(cwd, x.equipo); await beats.recargar(); await this.enviarEquipos(); return true;
      case "abrirMemoria": case "editarAgente": {
        const a = (await this.agentes()).find((y) => y.nombre === x.nombre);
        if (a?.dir) await this.o.abrir(x.t === "abrirMemoria" ? rutaMemoria(a.dir) : join(a.dir, "AGENTS.md"));
        return true;
      }
      case "pausar": {  // pausar al Manager pausa a todo su squad
        const todos = await this.agentes(), a = todos.find((y) => y.nombre === x.nombre);
        if (!a?.manager) return false;
        for (const b of todos.filter((y) => y.equipo === a.equipo && y.beat)) await beats.pausar(b.nombre, x.pausado);
        return true;
      }
      case "abrirDirecto": {
        const a = (await this.agentes()).find((y) => y.nombre === x.nombre);
        if (!a) { this.o.enviar({ t: "directo", nombre: x.nombre, error: t("m.agente.no", { n: x.nombre }) }); return true; }
        this.o.enviar({ t: "directo", nombre: a.nombre, manager: !!a.manager, extras: await this.extras(a), hilo: basename(archivoDirecto(cwd, a)), memoria: !!a.dir, eventos: await this.directos.leer(a), trabajando: this.directos.trabajando(a.nombre) });
        return true;
      }
      case "enviarDirecto": {
        const a = (await this.agentes()).find((y) => y.nombre === x.nombre);
        if (a) await this.directos.enviar(a, x.texto);
        return true;
      }
      case "pararDirecto": this.directos.parar(x.nombre); return true;
      case "abrirExtra": case "archivarExtra": {
        const a = (await this.agentes()).find((y) => y.nombre === x.agente), e = a && await this.rutaExtra(a, x.tipo, x.nombre);
        if (!a || !e) return true;
        if (x.t === "abrirExtra") { await this.o.abrir(e.ruta); return true; }
        if (!await this.o.confirmar(t("m.extra.archivar.confirma", { k: t(x.tipo === "hook" ? "m.extra.hook" : "m.extra.tool"), n: x.nombre }), t("m.archivar.btn"))) return true;
        if (e.h) { await guardarHooks(a, (await leerHooks(a)).filter((h) => h.nombre !== x.nombre)); await archivar(e.ruta, dirHooks(a), x.nombre); }
        else await archivar(e.dir!, join(e.dir!, ".."), x.nombre);
        await this.enviarEquipos(); return true;
      }
    }
    return false;
  }
}
