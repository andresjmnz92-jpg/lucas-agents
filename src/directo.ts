// src/directo.ts — hablar directo con un agente (el pop-up): su propio hilo, su propia sesión.
import { join } from "node:path";
import { dirHilos } from "./lucas-dir";
import { Hilo, type Evento } from "./hilo";
import { SesionClaude, type PedirPermiso, type HerramientaSdk } from "./claude";
import { correrCodex } from "./codex";
import { t } from "../media/i18n";
import { argsHooksCodex, lineasCodex } from "./extras";
import type { Agente } from "./agentes";
import type { MotorId } from "./cuentas";

/** Hilo del pop-up: el de beats si el agente tiene beat; si no, uno propio. */
export const archivoDirecto = (cwd: string, a: Agente) => join(dirHilos(cwd), `${a.beat ? "beat" : "directo"}-${a.nombre}.jsonl`);

export class Directos {
  private sesiones = new Map<string, SesionClaude>();
  private hilosCodex = new Map<string, string>();
  private aborts = new Map<string, AbortController>();
  constructor(private o: { cwd: string; env?: (m: MotorId) => Promise<Record<string, string>>;
    emitir: (agente: string, e: Evento) => void; pedirPermiso: (agente: string) => PedirPermiso;
    extras?: (a: Agente, signal: AbortSignal) => HerramientaSdk[] }) {}

  leer = (a: Agente) => Hilo.leer(archivoDirecto(this.o.cwd, a));
  trabajando = (nombre: string) => this.aborts.has(nombre);
  parar(nombre: string) { this.aborts.get(nombre)?.abort(); }

  async enviar(a: Agente, texto: string) {
    if (this.aborts.has(a.nombre)) throw new Error(t("d.respondiendo", { n: a.nombre }));
    const abort = new AbortController(); this.aborts.set(a.nombre, abort);
    const hilo = new Hilo(archivoDirecto(this.o.cwd, a));
    const emitir = (e: Evento) => { this.o.emitir(a.nombre, e); hilo.agregar(e).catch(() => {}); };
    emitir({ t: "mensaje", de: "usuario", para: a.nombre, texto, ts: Date.now() });
    try {
      let r: string;
      if (a.motor === "codex") {
        const c = await correrCodex({ cwd: this.o.cwd, signal: abort.signal, env: await this.o.env?.("codex"), modelo: a.modelo,
          tarea: this.hilosCodex.has(a.nombre) ? texto : `${a.instrucciones}\n\n${t("prompt.idioma")}${await lineasCodex(this.o.cwd, a)}\n\n---\n${t("prompt.tarea")}\n${texto}`, threadId: this.hilosCodex.get(a.nombre), extra: await argsHooksCodex(this.o.cwd, a),
          sandbox: a.permisos === "editar" ? "workspace-write" : "read-only",
          onEvento: (tipo, t) => { if (tipo === "comando") emitir({ t: "herramienta", de: a.nombre, nombre: "shell", detalle: t.slice(0, 200), ts: Date.now() }); } });
        this.hilosCodex.set(a.nombre, c.threadId); r = c.texto;
      } else {
        if (!this.sesiones.has(a.nombre)) this.sesiones.set(a.nombre, new SesionClaude({ agente: a, cwd: this.o.cwd, emitir,
          pedirPermiso: this.o.pedirPermiso(a.nombre), env: this.o.env && (() => this.o.env!("claude")),
          extras: this.o.extras && ((s) => this.o.extras!(a, s)) }));
        r = await this.sesiones.get(a.nombre)!.enviar(texto, abort.signal);
      }
      emitir({ t: "mensaje", de: a.nombre, para: "usuario", texto: r, ts: Date.now() });
    } catch (err) {
      emitir({ t: "error", de: a.nombre, texto: (err as Error).message, ts: Date.now() });
    } finally { this.aborts.delete(a.nombre); }
  }
}
