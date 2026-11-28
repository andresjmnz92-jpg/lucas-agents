// src/equipos.ts — squads al estilo Paperclip: el usuario (o Lucas) contrata un Manager con una misión; el Manager
// propone a su gente (el usuario aprueba cada contratación), les asigna trabajo y le informa por el Inbox.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { join } from "node:path";
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { parsearFrecuencia, type Agente } from "./agentes";
import { cargarTodos, corto, dirArchivados, dirSquad, dirSquads, leerMision, rutaSquad, SUELTOS, textoSquad } from "./lucas-dir";
import type { Beats, Frecuencia } from "./beats-tipos";
import type { HerramientaSdk, ModeloAlCrear, PedirPermiso } from "./claude";
import type { Resolver } from "./motor";
import type { Asignar } from "./beats";

export const TOPE_EQUIPO = 6;
export interface Reporte { equipo: string; de: string; texto: string; ts: number }
export interface Equipo { nombre: string; mision: string; manager?: string; miembros: string[]; inbox: Reporte[]; aviso?: string }

const NOMBRE = /^[\w-]+$/;
const respuesta = (text: string) => ({ content: [{ type: "text" as const, text }] });
const intentar = async (f: () => Promise<string>) => { try { return respuesta(await f()); } catch (e) { return respuesta(`Error: ${(e as Error).message}`); } };
const dirEquipo = dirSquad;
export const rutaPlan = rutaSquad;
const describir = (f: Frecuencia) => f.tipo === "manual" ? "solo a mano" : f.tipo === "cada" ? `cada ${f.horas} h`
  : f.tipo === "diario" ? `todos los días ${f.hora}` : `después de ${f.de}`;

/** Contrataciones de un squad, una a la vez (contar → aprobar → crear no se mezcla entre dos). */
const colas = new Map<string, Promise<unknown>>();
function enCola<T>(cwd: string, equipo: string, f: () => Promise<T>): Promise<T> {
  const clave = join(cwd, equipo), r = (colas.get(clave) ?? Promise.resolve()).then(f, f);
  colas.set(clave, r.catch(() => {}));
  return r;
}
const agentesDe = (cwd: string) => cargarTodos(cwd).catch(() => [] as Agente[]);
const CORTO = "rol y heartbeat: máximo 5 líneas / 500 caracteres cada uno (quién es, para qué está y qué entrega; sin listas de reglas). alma opcional: 2-3 líneas de personalidad.";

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
  await writeFile(rutaPlan(cwd, equipo), textoSquad(equipo, await leerMision(cwd, equipo), texto), "utf8");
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
      ...managers.length > 1 ? { aviso: `Este squad tiene ${managers.length} Managers (${managers.join(", ")}); deja "manager: true" solo en uno.` } : {} };
  }));
}

/** Despedir = mover la carpeta del agente a .lucas/archivados/ (nunca borrar). */
export async function despedir(cwd: string, nombre: string) {
  if (!NOMBRE.test(nombre)) throw new Error(`Nombre no válido: ${nombre}`);
  const a = (await agentesDe(cwd)).find((x) => x.nombre === nombre);
  if (!a?.dir) throw new Error(`No hay agente ${nombre}`);
  await mkdir(dirArchivados(cwd), { recursive: true });
  await rename(a.dir, join(dirArchivados(cwd), `${nombre}-${Date.now()}`));
}
/** Archivar un squad = mover su carpeta entera (SQUAD.md, inbox y agentes) a .lucas/archivados/. */
export async function archivarSquad(cwd: string, squad: string) {
  if (!NOMBRE.test(squad) || squad === SUELTOS) throw new Error(`Squad no válido: ${squad}`);
  await mkdir(dirArchivados(cwd), { recursive: true });
  await rename(dirEquipo(cwd, squad), join(dirArchivados(cwd), `squad-${squad}-${Date.now()}`));
}

const TAREA_MANAGER = "Si el plan de SQUAD.md está vacío, decide qué gente necesitas (máximo " + TOPE_EQUIPO + "), guárdalo con `plan` y contrata con `contratar`.\n" +
  "Si ya tienes gente, reparte el trabajo con `asignar` y al final reporta con `informar`.";

export async function crearEquipo(cwd: string, beats: Beats, o: { equipo: string; mision: string; frecuencia: Frecuencia; modelo?: string }) {
  if (!NOMBRE.test(o.equipo) || o.equipo === SUELTOS) throw new Error(`Nombre de squad no válido: ${o.equipo} (solo letras, números, - y _)`);
  corto("mision", o.mision, 380);
  if ((await listarEquipos(cwd)).some((e) => e.nombre === o.equipo)) throw new Error(`Ya existe el squad ${o.equipo}`);
  const nombre = `manager-${o.equipo}`;
  await beats.crear({ nombre, motor: "claude", modelo: o.modelo, frecuencia: o.frecuencia, maxPorDia: 6, equipo: o.equipo, manager: true, tarea: TAREA_MANAGER,
    rol: `Eres el Manager del squad "${o.equipo}": armas tu gente, repartes el trabajo y le reportas al usuario.\nMisión: ${o.mision.trim().replace(/\s*\n\s*/g, " ")}` });
  await writeFile(rutaPlan(cwd, o.equipo), textoSquad(o.equipo, o.mision), "utf8");
  return nombre;
}

/** Herramientas del Manager: contratar (con aprobación, tope 6), asignar (solo a su squad), informar y plan. */
export function herramientasManager(o: { cwd: string; beats: Beats; manager: Agente; pedirPermiso: PedirPermiso; signal: AbortSignal;
  asignar: Asignar; informar: (r: Reporte) => void; resolver?: Resolver; alCrear?: ModeloAlCrear }) {
  const { cwd, beats, manager: m } = o, equipo = m.equipo!;
  return [
    tool("contratar", `Contrata a un agente para tu squad (el usuario lo aprueba). Máximo ${TOPE_EQUIPO} por squad, incluyendo al Manager. rol: quién es y qué entrega; heartbeat: qué hace cada vez que despierta. ${CORTO} ` +
      `frecuencia: "manual", "cada 4h", "diario 09:00" o "despues de <agente>". Para rutina, modelo barato (haiku).`,
      { nombre: z.string(), motor: z.enum(["claude", "codex"]), modelo: z.string().optional(), rol: z.string(), heartbeat: z.string().describe("Lo que hace en CADA beat, como acción concreta (\"Revisa X y reporta Y\"), no condicional (\"si te piden…\")"), alma: z.string().optional(),
        frecuencia: z.string(), maxPorDia: z.number().int().min(1), porque: z.string().optional() },
      async ({ heartbeat: tarea, ...x }) => intentar(() => enCola(cwd, equipo, async () => {
        let a = { ...x, tarea };
        corto("rol", a.rol); corto("heartbeat", a.tarea); if (a.alma) corto("alma", a.alma, 300);
        const frecuencia = parsearFrecuencia(a.nombre, a.frecuencia.trim());
        const lleno = async () => { const n = (await agentesDe(cwd)).filter((x) => x.equipo === equipo).length;
          return n >= TOPE_EQUIPO ? `Error: el squad ${equipo} ya tiene ${n} agentes (tope ${TOPE_EQUIPO}, incluyendo al Manager).` : undefined; };
        const antes = await lleno();
        if (antes) return antes;
        const e = o.alCrear ? await o.alCrear(a.motor, a.nombre, a.tarea, a.modelo, m.nombre, o.signal) : { modelo: a.modelo };
        if (typeof e === "string") return e;
        a = { ...a, modelo: e.modelo };
        const detalle = `${m.nombre} quiere contratar a ${a.nombre} para ${equipo} · ${a.motor === "claude" ? "Claude" : "Codex"}${a.modelo ? " " + a.modelo : ""} · ` +
          `${describir(frecuencia)} · máx ${a.maxPorDia}/día · heartbeat: ${a.tarea} · rol: ${a.rol}${a.porque ? ` · porqué: ${a.porque}` : ""}`;
        if (!await o.pedirPermiso(m.nombre, "contratar", detalle, o.signal)) return "El usuario lo denegó";
        const despues = await lleno();  // se revalida: el squad pudo llenarse mientras el usuario decidía
        if (despues) return despues;
        const avisos = await beats.crear({ nombre: a.nombre, motor: a.motor, modelo: a.modelo, rol: a.rol, alma: a.alma, tarea: a.tarea, frecuencia, maxPorDia: a.maxPorDia, equipo, jefe: m.nombre });
        return [`${a.nombre} contratado en ${equipo}.`, ...avisos].join(" ");
      }))),
    tool("asignar", "Le pasa una tarea a alguien de TU squad, lo corre ya y devuelve su respuesta. modelo/razonamiento (opcionales) solo para este turno, como pedir_a.",
      { agente: z.string(), tarea: z.string(), modelo: z.string().optional(), razonamiento: z.string().optional() },
      async ({ agente, tarea, modelo, razonamiento }) => intentar(async () => {
        const b = (await agentesDe(cwd)).find((x) => x.nombre === agente);
        if (!b || b.equipo !== equipo || b.manager) return `Error: ${agente} no es de tu squad (${equipo}).`;
        const e = o.resolver ? await o.resolver(b, tarea, { modelo, razonamiento }, m.nombre, o.signal) : {};
        return typeof e === "string" ? e : o.asignar(agente, tarea, e);
      })),
    tool("informar", "Deja un reporte para el usuario en el Inbox del squad.", { resumen: z.string() },
      async ({ resumen }) => intentar(async () => {
        const r = { equipo, de: m.nombre, texto: resumen.trim(), ts: Date.now() };
        await agregarInbox(cwd, r); o.informar(r);
        return "Reporte enviado al usuario.";
      })),
    tool("plan", "Guarda o actualiza el plan del squad (sección Plan de SQUAD.md): contratación y trabajo, corto.", { texto: z.string() },
      async ({ texto }) => intentar(async () => { await guardarPlan(cwd, equipo, texto); return "Plan guardado."; })),
  ] as HerramientaSdk[];
}

/** Para Lucas (el orquestador): armar un squad nuevo (con aprobación). */
export function herramientasEquipos(o: { cwd: string; beats: Beats; pedirPermiso: PedirPermiso; de: string; signal: AbortSignal; alCrear?: ModeloAlCrear }) {
  return [tool("crear_squad", "Contrata un Manager con una misión: él arma su squad (cada contratación la aprueba el usuario), reparte el trabajo y reporta. " +
    "squad: nombre corto sin espacios. mision: máximo 5 líneas / 380 caracteres, qué tiene que lograr (sin listas de reglas). " +
    "frecuencia del Manager: \"diario 09:00\" por defecto. Después puedes correrlo con correr_agente(manager-<squad>).",
  { squad: z.string(), mision: z.string(), frecuencia: z.string().optional(), modelo: z.string().optional() },
  async ({ squad: equipo, ...x }) => intentar(async () => {
    let a = { ...x, equipo };
    corto("mision", a.mision, 380);
    const frecuencia = parsearFrecuencia(a.equipo, (a.frecuencia ?? "diario 09:00").trim());
    const e = o.alCrear ? await o.alCrear("claude", `manager-${a.equipo}`, a.mision, a.modelo, o.de, o.signal) : { modelo: a.modelo };
    if (typeof e === "string") return e;
    a = { ...a, modelo: e.modelo };
    if (!await o.pedirPermiso(o.de, "crear_squad", `Crear squad ${a.equipo} con su Manager · ${describir(frecuencia)}${a.modelo ? " · " + a.modelo : ""} · misión: ${a.mision}`, o.signal))
      return "El usuario lo denegó";
    return `Squad creado. Su Manager es ${await crearEquipo(o.cwd, o.beats, { ...a, frecuencia })}.`;
  }))] as HerramientaSdk[];
}
