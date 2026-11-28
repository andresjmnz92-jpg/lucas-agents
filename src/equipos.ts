// src/equipos.ts — squads al estilo Paperclip: el usuario (o Lucas) contrata un Manager con una misión; el Manager
// propone a su gente (el usuario aprueba cada contratación), les asigna trabajo y le informa por el Inbox.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { join } from "node:path";
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parsearFrecuencia, type Agente } from "./agentes";
import { t } from "../media/i18n";
import { cargarTodos, corto, dirArchivados, dirSquad, dirSquads, leerMision, leerTope, rutaSquad, SUELTOS, textoSquad, TOPE_EQUIPO, TOPE_MAX, topeGuardado, topeValido } from "./lucas-dir";
import type { Beats, Frecuencia } from "./beats-tipos";
import type { HerramientaSdk, ModeloAlCrear, PedirPermiso } from "./claude";
import type { Resolver } from "./motor";
import type { Asignar } from "./beats";

export { TOPE_EQUIPO };
/** La misión es el brief del squad (va completa a SQUAD.md); el rol del Manager sigue corto. */
export const MAX_MISION = 2000;
const validarMision = (m: string) => { if (m.trim().length > MAX_MISION) throw new Error(t("m.mision.larga", { n: m.trim().length, max: MAX_MISION })); };
const validarTope = (n?: number) => { if (n !== undefined && !topeValido(n)) throw new Error(t("m.squad.tope", { n, max: TOPE_MAX })); };
export interface Reporte { equipo: string; de: string; texto: string; ts: number }
export interface Equipo { nombre: string; mision: string; manager?: string; miembros: string[]; inbox: Reporte[]; aviso?: string }

const NOMBRE = /^[\w-]+$/;
const respuesta = (text: string) => ({ content: [{ type: "text" as const, text }] });
const intentar = async (f: () => Promise<string>) => { try { return respuesta(await f()); } catch (e) { return respuesta(`Error: ${(e as Error).message}`); } };
const dirEquipo = dirSquad;
export const rutaPlan = rutaSquad;
const describir = (f: Frecuencia) => f.tipo === "manual" ? t("m.fr.manual") : f.tipo === "cada" ? t("fr.cada", { n: f.horas })
  : f.tipo === "diario" ? t("fr.diario", { h: f.hora }) : t("fr.despues", { n: f.de });

/** Contrataciones de un squad, una a la vez (contar → aprobar → crear no se mezcla entre dos). */
const colas = new Map<string, Promise<unknown>>();
function enCola<T>(cwd: string, equipo: string, f: () => Promise<T>): Promise<T> {
  const clave = join(cwd, equipo), r = (colas.get(clave) ?? Promise.resolve()).then(f, f);
  colas.set(clave, r.catch(() => {}));
  return r;
}
const agentesDe = (cwd: string) => cargarTodos(cwd).catch(() => [] as Agente[]);

export async function leerInbox(cwd: string, equipo: string): Promise<Reporte[]> {
  const t = await readFile(join(dirEquipo(cwd, equipo), "inbox.jsonl"), "utf8").catch(() => "");
  return t.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
}
export async function agregarInbox(cwd: string, r: Reporte) {
  await mkdir(dirEquipo(cwd, r.equipo), { recursive: true });
  await appendFile(join(dirEquipo(cwd, r.equipo), "inbox.jsonl"), JSON.stringify(r) + "\n", "utf8");
}
/** El plan va en SQUAD.md, debajo de la misión. */
export async function guardarPlan(cwd: string, equipo: string, texto: string) {
  await mkdir(dirEquipo(cwd, equipo), { recursive: true });
  await writeFile(rutaPlan(cwd, equipo), textoSquad(equipo, await leerMision(cwd, equipo), texto, topeGuardado(cwd, equipo)), "utf8");
}

/** Squads con su Manager arriba y su gente; la misión vive en squads/<squad>/SQUAD.md. */
export async function listarEquipos(cwd: string): Promise<Equipo[]> {
  const agentes = await agentesDe(cwd);
  const carpetas = (await readdir(dirSquads(cwd), { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && d.name !== SUELTOS).map((d) => d.name);
  const nombres = [...new Set([...carpetas, ...agentes.map((a) => a.equipo).filter((e): e is string => !!e)])].sort();
  return Promise.all(nombres.map(async (nombre) => {
    const del = agentes.filter((a) => a.equipo === nombre), managers = del.filter((a) => a.manager).map((a) => a.nombre);
    return { nombre, mision: await leerMision(cwd, nombre), manager: managers[0],
      miembros: del.filter((a) => a.nombre !== managers[0]).map((a) => a.nombre), inbox: (await leerInbox(cwd, nombre)).reverse(),
      ...managers.length > 1 ? { aviso: t("m.squad.managers", { n: managers.length, m: managers.join(", ") }) } : {} };
  }));
}

/** Despedir = mover la carpeta del agente a .lucas/archivados/ (nunca borrar). */
export async function despedir(cwd: string, nombre: string) {
  if (!NOMBRE.test(nombre)) throw new Error(t("m.nombre.novalido", { n: nombre }));
  const a = (await agentesDe(cwd)).find((x) => x.nombre === nombre);
  if (!a?.dir) throw new Error(t("m.agente.no", { n: nombre }));
  await mkdir(dirArchivados(cwd), { recursive: true });
  await rename(a.dir, join(dirArchivados(cwd), `${nombre}-${Date.now()}`));
}
/** Archivar un squad = mover su carpeta entera (SQUAD.md, inbox y agentes) a .lucas/archivados/. */
export async function archivarSquad(cwd: string, squad: string) {
  if (!NOMBRE.test(squad) || squad === SUELTOS) throw new Error(t("m.squad.novalido", { n: squad }));
  await mkdir(dirArchivados(cwd), { recursive: true });
  await rename(dirEquipo(cwd, squad), join(dirArchivados(cwd), `squad-${squad}-${Date.now()}`));
}


export async function crearEquipo(cwd: string, beats: Beats, o: { equipo: string; mision: string; frecuencia: Frecuencia; modelo?: string; maxAgentes?: number; maxPorDia?: number }) {
  if (!NOMBRE.test(o.equipo) || o.equipo === SUELTOS) throw new Error(t("m.squad.nombre", { n: o.equipo }));
  validarMision(o.mision);
  validarTope(o.maxAgentes);
  if ((await listarEquipos(cwd)).some((e) => e.nombre === o.equipo)) throw new Error(t("m.squad.existe", { e: o.equipo }));
  const nombre = `manager-${o.equipo}`;
  await beats.crear({ nombre, motor: "claude", modelo: o.modelo, frecuencia: o.frecuencia, maxPorDia: o.maxPorDia ?? 6, equipo: o.equipo, manager: true,
    tarea: t("manager.tarea", { n: o.maxAgentes ?? TOPE_EQUIPO }), rol: t("manager.rol", { e: o.equipo }) });
  await writeFile(rutaPlan(cwd, o.equipo), textoSquad(o.equipo, o.mision, undefined, o.maxAgentes), "utf8");
  return nombre;
}

/** Herramientas del Manager: contratar (con aprobación, tope del squad), asignar (solo a su squad), informar y plan. */
export function herramientasManager(o: { cwd: string; beats: Beats; manager: Agente; pedirPermiso: PedirPermiso; signal: AbortSignal;
  asignar: Asignar; informar: (r: Reporte) => void; resolver?: Resolver; alCrear?: ModeloAlCrear }) {
  const { cwd, beats, manager: m } = o, equipo = m.equipo!;
  return [
    tool("contratar", `${t("d.contratar", { max: leerTope(cwd, equipo) })} ${t("d.corto")} ${t("d.contratar.freq")}`,
      { nombre: z.string(), motor: z.enum(["claude", "codex"]), modelo: z.string().optional(), rol: z.string(), heartbeat: z.string().describe(t("d.heartbeat")), alma: z.string().optional(),
        frecuencia: z.string(), maxPorDia: z.number().int().min(1), porque: z.string().optional() },
      async ({ heartbeat: tarea, ...x }) => intentar(() => enCola(cwd, equipo, async () => {
        let a = { ...x, tarea };
        corto("rol", a.rol); corto("heartbeat", a.tarea); if (a.alma) corto("alma", a.alma, 300);
        const frecuencia = parsearFrecuencia(a.nombre, a.frecuencia.trim());
        const lleno = async () => { const n = (await agentesDe(cwd)).filter((x) => x.equipo === equipo).length, max = leerTope(cwd, equipo);
          return n >= max ? t("m.squad.lleno", { e: equipo, n, max }) : undefined; };
        const antes = await lleno();
        if (antes) return antes;
        const e = o.alCrear ? await o.alCrear(a.motor, a.nombre, a.tarea, a.modelo, m.nombre, o.signal) : { modelo: a.modelo };
        if (typeof e === "string") return e;
        a = { ...a, modelo: e.modelo };
        const detalle = t("m.contratar.detalle", { m: m.nombre, a: a.nombre, e: equipo, mo: `${a.motor === "claude" ? "Claude" : "Codex"}${a.modelo ? " " + a.modelo : ""}`,
          f: describir(frecuencia), x: a.maxPorDia, h: a.tarea, r: a.rol }) + (a.porque ? t("m.contratar.porque", { p: a.porque }) : "");
        if (!await o.pedirPermiso(m.nombre, "contratar", detalle, o.signal)) return t("m.denegado");
        const despues = await lleno();  // se revalida: el squad pudo llenarse mientras el usuario decidía
        if (despues) return despues;
        const avisos = await beats.crear({ nombre: a.nombre, motor: a.motor, modelo: a.modelo, rol: a.rol, alma: a.alma, tarea: a.tarea, frecuencia, maxPorDia: a.maxPorDia, equipo, jefe: m.nombre });
        return [t("m.contratado", { a: a.nombre, e: equipo }), ...avisos].join(" ");
      }))),
    tool("asignar", t("d.asignar"),
      { agente: z.string(), tarea: z.string(), modelo: z.string().optional(), razonamiento: z.string().optional() },
      async ({ agente, tarea, modelo, razonamiento }) => intentar(async () => {
        const b = (await agentesDe(cwd)).find((x) => x.nombre === agente);
        if (!b || b.equipo !== equipo || b.manager) return t("m.no.squad", { a: agente, e: equipo });
        const e = o.resolver ? await o.resolver(b, tarea, { modelo, razonamiento }, m.nombre, o.signal) : {};
        return typeof e === "string" ? e : o.asignar(agente, tarea, e);
      })),
    tool("informar", t("d.informar"), { resumen: z.string() },
      async ({ resumen }) => intentar(async () => {
        const r = { equipo, de: m.nombre, texto: resumen.trim(), ts: Date.now() };
        await agregarInbox(cwd, r); o.informar(r);
        return t("m.reporte.ok");
      })),
    tool("plan", t("d.plan"), { texto: z.string() },
      async ({ texto }) => intentar(async () => { await guardarPlan(cwd, equipo, texto); return t("m.plan.ok"); })),
  ] as HerramientaSdk[];
}

/** Para Lucas (el orquestador): armar un squad nuevo (con aprobación). */
export function herramientasEquipos(o: { cwd: string; beats: Beats; pedirPermiso: PedirPermiso; de: string; signal: AbortSignal; alCrear?: ModeloAlCrear }) {
  return [tool("crear_squad", t("d.crear_squad"),
  { squad: z.string(), mision: z.string(), frecuencia: z.string().optional(), modelo: z.string().optional(), maxAgentes: z.number().optional() },
  async ({ squad: equipo, ...x }) => intentar(async () => {
    let a = { ...x, equipo };
    validarMision(a.mision);
    validarTope(a.maxAgentes);
    const frecuencia = parsearFrecuencia(a.equipo, (a.frecuencia ?? "diario 09:00").trim());
    const e = o.alCrear ? await o.alCrear("claude", `manager-${a.equipo}`, a.mision, a.modelo, o.de, o.signal) : { modelo: a.modelo };
    if (typeof e === "string") return e;
    a = { ...a, modelo: e.modelo };
    if (!await o.pedirPermiso(o.de, "crear_squad", t("m.crearsquad.detalle", { e: a.equipo, f: describir(frecuencia), mo: a.modelo ? " · " + a.modelo : "", m: a.mision }), o.signal))
      return t("m.denegado");
    return t("m.squad.creado", { n: await crearEquipo(o.cwd, o.beats, { ...a, frecuencia }) });
  }))] as HerramientaSdk[];
}
