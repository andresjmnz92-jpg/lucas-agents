// src/lucas-dir.ts — dónde vive todo en disco (.lucas/), la carga de agentes por carpeta y la migración desde .multiagente/.
// .lucas/lucas/<agente>/AGENTS.md · .lucas/squads/<squad>/{SQUAD.md,inbox.jsonl,<agente>/{AGENTS.md,HEARTBEAT.md,SOUL.md,memory/}}
// .lucas/squads/_sueltos/<agente>/ (con beat, sin squad) · .lucas/hilos/ · .lucas/beats.json · .lucas/archivados/
import { readFileSync } from "node:fs";
import { access, appendFile, cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parsearAgente, type Agente } from "./agentes";
import { t } from "../media/i18n";

export const SUELTOS = "_sueltos";
export const raiz = (cwd: string) => join(cwd, ".lucas");
export const dirLucas = (cwd: string) => join(raiz(cwd), "lucas");
export const dirSquads = (cwd: string) => join(raiz(cwd), "squads");
export const dirSquad = (cwd: string, squad: string) => join(dirSquads(cwd), squad);
export const dirHilos = (cwd: string) => join(raiz(cwd), "hilos");
export const dirArchivados = (cwd: string) => join(raiz(cwd), "archivados");
export const archivoBeats = (cwd: string) => join(raiz(cwd), "beats.json");
export const rutaSquad = (cwd: string, squad: string) => join(dirSquad(cwd, squad), "SQUAD.md");

/** Rol, heartbeat, alma, misión: cortos a propósito, para que el agente sea creativo. */
export function corto(campo: string, texto: string, max = 500) {
  const lineas = texto.trim().split("\n").length;
  if (texto.trim().length > max || lineas > 5)
    throw new Error(t("m.corto", { c: campo, n: texto.trim().length, l: lineas, max }));
}

const leer = (r: string) => readFile(r, "utf8").catch(() => undefined);
const subdirs = async (d: string) => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name);

/** Lee la carpeta de un agente: AGENTS.md (+ SOUL.md al rol) y HEARTBEAT.md como tarea del beat. */
export async function leerAgente(dir: string, nombre: string, squad?: string): Promise<Agente> {
  const texto = await leer(join(dir, "AGENTS.md"));
  if (texto === undefined) throw new Error(t("m.agente.falta", { n: nombre }));
  const a = parsearAgente(nombre, texto, await leer(join(dir, "HEARTBEAT.md")));
  const alma = (await leer(join(dir, "SOUL.md")))?.trim();
  if (alma) a.instrucciones = `${a.instrucciones}\n\n${alma}`;
  a.dir = dir;
  if (squad) a.equipo = squad; else delete a.equipo;
  return a;
}

/** Todos los agentes: los de Lucas y los de cada squad (y sueltos). `rotos` recibe los que no se pudieron leer. */
export async function cargarTodos(cwd: string, rotos?: (nombre: string, e: Error) => void): Promise<Agente[]> {
  const carpetas: [string, string, string?][] = (await subdirs(dirLucas(cwd))).map((n) => [join(dirLucas(cwd), n), n]);
  for (const s of await subdirs(dirSquads(cwd)))
    for (const n of await subdirs(dirSquad(cwd, s))) carpetas.push([join(dirSquad(cwd, s), n), n, s === SUELTOS ? undefined : s]);
  const r = await Promise.all(carpetas.map(([d, n, s]) => (/^[\w-]+$/.test(n) ? leerAgente(d, n, s)
    : Promise.reject(new Error(t("m.carpeta.invalida", { n })))).catch((e) => { rotos?.(n, e); return undefined; })));
  return r.filter((a): a is Agente => !!a);
}

/** Memoria diaria del agente: memory/YYYY-MM-DD.md (fecha local). */
const dia = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const rutaMemoria = (dir: string, ms = Date.now()) => join(dir, "memory", `${dia(ms)}.md`);
export async function anotarMemoria(dir: string, texto: string, ms = Date.now()) {
  if (!await existe(join(dir, "AGENTS.md"))) return;  // archivado o borrado mientras corría: no se recrea su carpeta
  await mkdir(join(dir, "memory"), { recursive: true });
  const d = new Date(ms);
  await appendFile(rutaMemoria(dir, ms), `- ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${texto.trim().replace(/\n+/g, " ").slice(0, 400)}\n`, "utf8");
}
/** Memoria de ayer y hoy, recortada (lo último manda). */
export async function memoriaReciente(dir: string, ms = Date.now(), max = 1500): Promise<string> {
  const partes = [];
  for (const t of [ms - 86_400_000, ms]) { const m = (await leer(rutaMemoria(dir, t)))?.trim(); if (m) partes.push(`### ${dia(t)}\n${m}`); }
  const s = partes.join("\n\n");
  return s.length > max ? "…" + s.slice(-max) : s;
}

const existe = (r: string) => access(r).then(() => true, () => false);

/** Una sola migración por carpeta aunque la pidan la Sesion y los beats a la vez. true si migró. Si falla, se puede reintentar. */
const migraciones = new Map<string, Promise<boolean>>();
/** Lo que la migración se saltó por ilegible, por carpeta (para avisarle al usuario). */
export const rotosMigracion = new Map<string, string[]>();
export const migrar = (cwd: string) => {
  if (!migraciones.has(cwd)) {
    const p = migrarYa(cwd);
    migraciones.set(cwd, p);
    p.catch(() => migraciones.delete(cwd));
  }
  return migraciones.get(cwd)!;
};

/** .multiagente/ → .lucas/. Copia lo transformado, mueve hilos e imágenes, y renombra .multiagente a .multiagente.migrado (no se borra nada). */
async function migrarYa(cwd: string): Promise<boolean> {
  const viejo = join(cwd, ".multiagente"), marca = join(raiz(cwd), ".migrando");
  // .lucas/ a medias de un intento que falló (tiene la marca): se sigue migrando
  if (!await existe(viejo) || (await existe(raiz(cwd)) && !await existe(marca))) return false;
  await mkdir(raiz(cwd), { recursive: true });
  await writeFile(marca, "", "utf8");
  const rotos: string[] = [];
  rotosMigracion.set(cwd, rotos);
  const agentes = join(viejo, "agentes");
  for (const f of (await readdir(agentes).catch(() => [] as string[])).filter((x) => x.endsWith(".md"))) {
    const original = await leer(join(agentes, f));
    if (original === undefined) { rotos.push(t("m.mig.noleer", { f })); continue; }
    const nombre = f.slice(0, -3), texto = original.replace(/\r\n/g, "\n");
    let destino = join(dirLucas(cwd), nombre), agentesMd = texto, heartbeat: string | undefined;
    try {
      const a = parsearAgente(nombre, texto);
      if (a.equipo || a.beat) destino = join(dirSquad(cwd, a.equipo ?? SUELTOS), nombre);
      if (a.beat) {
        heartbeat = a.beat.tarea;
        const fin = texto.indexOf("\n---", 3);
        const cab = texto.slice(0, fin).replace(/^tarea:.*\n?/m, "").replace(/^equipo:/m, "squad:").replace(/^rol-manager:/m, "manager:").replace(/\n+$/, "");
        agentesMd = `${cab}\n---\n${a.instrucciones}\n`;
      }
    } catch { /* ilegible: se copia tal cual a lucas/ para que el usuario lo arregle */ }
    await mkdir(destino, { recursive: true });
    await writeFile(join(destino, "AGENTS.md"), agentesMd, "utf8");
    if (heartbeat) await writeFile(join(destino, "HEARTBEAT.md"), heartbeat.trim() + "\n", "utf8");
  }
  for (const e of await subdirs(join(viejo, "equipos"))) {
    const de = join(viejo, "equipos", e);
    let meta: { mision?: unknown } = {};
    try { meta = JSON.parse(await leer(join(de, "equipo.json")) ?? "{}") ?? {}; } catch { rotos.push(t("m.mig.ilegible", { e })); }
    const plan = (await leer(join(de, "PLAN.md")))?.trim();
    await mkdir(dirSquad(cwd, e), { recursive: true });
    await writeFile(rutaSquad(cwd, e), textoSquad(e, typeof meta.mision === "string" ? meta.mision : "", plan), "utf8");
    if (await existe(join(de, "inbox.jsonl"))) await cp(join(de, "inbox.jsonl"), join(dirSquad(cwd, e), "inbox.jsonl"));
  }
  if (await existe(join(agentes, "archivados"))) await cp(join(agentes, "archivados"), dirArchivados(cwd), { recursive: true });
  for (const d of ["hilos", "imagenes"]) if (await existe(join(viejo, d))) await rename(join(viejo, d), join(raiz(cwd), d));
  if (await existe(join(viejo, "beats.json"))) await cp(join(viejo, "beats.json"), archivoBeats(cwd));
  await rename(viejo, join(cwd, ".multiagente.migrado"));
  await rm(marca, { force: true });
  return true;
}

const largo = (t: string) => t.trim().length > 500 || t.trim().split("\n").length > 5;
const CABECERA = /^(---\n[\s\S]*?\n---\n?)([\s\S]*)$/;

/** Corta por la última oración completa que quepa en 5 líneas y 500 caracteres. */
export function cortarOracion(texto: string): string {
  const s = texto.trim().split("\n").slice(0, 5).join("\n").slice(0, 500);
  const fin = [...s.matchAll(/[.!?](?=\s|$)/g)].pop()?.index;
  return fin === undefined ? s.slice(0, Math.max(s.lastIndexOf(" "), 1)).trimEnd() : s.slice(0, fin + 1);
}

/** Acorta los prompts largos de agentes ya en .lucas/. El original queda al lado como AGENTS.largo.md / HEARTBEAT.largo.md
 * (si ya existe, no se toca de nuevo). Devuelve cuántos agentes cambió. */
export async function acortarPrompts(cwd: string, plantillas: string, resumir: (texto: string, tipo: "rol" | "heartbeat") => Promise<string>): Promise<number> {
  const final = async (texto: string, tipo: "rol" | "heartbeat") => {
    const r = (await resumir(texto, tipo).catch(() => "")).trim();
    return !r || largo(r) ? cortarOracion(r || texto) : r;
  };
  const cambiar = async (dir: string, archivo: string, nuevo: (texto: string) => Promise<string | undefined>) => {
    const ruta = join(dir, archivo), respaldo = join(dir, archivo.replace(/\.md$/, ".largo.md"));
    const original = await leer(ruta);
    if (original === undefined || await existe(respaldo)) return false;
    const n = await nuevo(original.replace(/\r\n/g, "\n"));
    if (n === undefined) return false;
    await writeFile(respaldo, original, "utf8");
    await writeFile(ruta, n, "utf8");
    return true;
  };
  const lucas = ["claude", "codex", "revisor"].map(async (nombre) =>
    cambiar(join(dirLucas(cwd), nombre), "AGENTS.md", async (t) => {
      const m = t.match(CABECERA), p = (await leer(join(plantillas, `${nombre}.md`)))?.replace(/\r\n/g, "\n").match(CABECERA);
      return m && p && largo(m[2]) ? m[1] + p[2] : undefined;
    }));
  const squads: Promise<boolean>[] = [];
  for (const s of await subdirs(dirSquads(cwd)))
    for (const n of await subdirs(dirSquad(cwd, s))) {
      const dir = join(dirSquad(cwd, s), n);
      squads.push(Promise.all([
        cambiar(dir, "AGENTS.md", async (t) => { const m = t.match(CABECERA); return m && largo(m[2]) ? `${m[1]}${await final(m[2].trim(), "rol")}\n` : undefined; }),
        cambiar(dir, "HEARTBEAT.md", async (t) => largo(t) ? `${await final(t.trim(), "heartbeat")}\n` : undefined),
      ]).then((r) => r.some(Boolean)));
    }
  return (await Promise.all([...lucas, ...squads])).filter(Boolean).length;
}

/** Tope de agentes del squad (Manager incluido): 6 si no se dio; rango válido 1-20. Se guarda en la cabecera de SQUAD.md. */
export const TOPE_EQUIPO = 6, TOPE_MAX = 20;
export const topeValido = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= TOPE_MAX;
export const textoSquad = (squad: string, mision: string, plan?: string, tope?: number) =>
  `${tope === undefined ? "" : `---\nmax-agentes: ${tope}\n---\n`}# ${squad}\n\n${mision.trim()}\n\n## Plan\n${plan?.trim() || t("plan.vacio")}\n`;
export function topeGuardado(cwd: string, squad: string) {
  try {
    const n = Number(/^---\r?\nmax-agentes: (\S+)\r?\n---/.exec(readFileSync(rutaSquad(cwd, squad), "utf8"))?.[1]);
    return topeValido(n) ? n : undefined;
  } catch { return undefined; }
}
export const leerTope = (cwd: string, squad: string) => topeGuardado(cwd, squad) ?? TOPE_EQUIPO;
export async function leerMision(cwd: string, squad: string) {
  const t = (await leer(rutaSquad(cwd, squad)))?.replace(/\r\n/g, "\n") ?? "";
  return t.replace(/^---\nmax-agentes: .*\n---\n/, "").replace(/^# .*\n/, "").split(/^## Plan/m)[0].trim();
}
