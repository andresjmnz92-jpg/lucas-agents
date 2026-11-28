// src/herramientas-lucas.ts — Lucas corrige agentes: editar_agente (prompt), crear_hook (bloqueo en código) y crear_tool
// (subworkflow de código). Todo con tarjeta de aprobación; los respaldos van a historial/ y lo quitado a archivados/.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parsearAgente, parsearFrecuencia, type Agente } from "./agentes";
import { cargarTodos, corto, dirSquad } from "./lucas-dir";
import { archivar, correrTool, dirHooks, dirToolsAgente, dirToolsSquad, ejecutarHook, esquemaValido, guardarHooks, leerHooks, listarTools, marca, NOMBRE, PATRON_BORRADO, type Hook } from "./extras";
import type { HerramientaSdk, PedirPermiso } from "./claude";
import { t } from "../media/i18n";

const respuesta = (text: string) => ({ content: [{ type: "text" as const, text }] });
const intentar = async (f: () => Promise<string>) => { try { return respuesta(await f()); } catch (e) { return respuesta(`Error: ${(e as Error).message}`); } };
const leer = (r: string) => readFile(r, "utf8").then((t) => t.replace(/\r\n/g, "\n"), () => undefined);
const existe = (r: string) => access(r).then(() => true, () => false);
const CABECERA = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

/** Copia el archivo a <dir>/historial/AAAA-MM-DD-HHMM-<nombre> (sin pisar uno anterior). */
async function respaldar(dir: string, archivo: string) {
  if (!await existe(join(dir, archivo))) return;
  await mkdir(join(dir, "historial"), { recursive: true });
  let destino = join(dir, "historial", `${marca()}-${archivo}`);
  for (let i = 2; await existe(destino); i++) destino = join(dir, "historial", `${marca()}-${i}-${archivo}`);
  await copyFile(join(dir, archivo), destino);
}

export interface CambiosAgente { rol?: string; heartbeat?: string; alma?: string; modelo?: string; beat?: string; maxPorDia?: number; pausado?: boolean }

/** Cambia el agente con respaldo. `aprobar` recibe el diff (antes → después); false = no se toca nada. */
export async function editarAgente(a: Agente, c: CambiosAgente, aprobar: (diff: string) => Promise<boolean>): Promise<string> {
  if (!a.dir) throw new Error(t("m.agente.sincarpeta", { n: a.nombre }));
  const texto = await leer(join(a.dir, "AGENTS.md")), m = texto?.match(CABECERA);
  if (!m) throw new Error(t("m.agente.sincab", { n: a.nombre }));
  if (c.rol !== undefined) corto("rol", c.rol);
  if (c.heartbeat !== undefined) corto("heartbeat", c.heartbeat);
  if (c.alma !== undefined) corto("alma", c.alma, 300);
  if (c.beat !== undefined) parsearFrecuencia(a.nombre, c.beat.trim());
  if (c.modelo !== undefined && !/^[\w.[\]-]*$/.test(c.modelo)) throw new Error(t("m.modelo.invalido", { x: c.modelo }));
  const antesHb = (await leer(join(a.dir, "HEARTBEAT.md")))?.trim(), antesAlma = (await leer(join(a.dir, "SOUL.md")))?.trim();
  let cab = m[1];
  const campo = (k: string) => cab.match(new RegExp(`^${k}:(.*)$`, "m"))?.[1].trim();
  const poner = (k: string, v: string) => { const re = new RegExp(`^${k}:.*$`, "m"); cab = re.test(cab) ? cab.replace(re, `${k}: ${v}`) : `${cab}\n${k}: ${v}`; };
  const diff: string[] = [];
  const anotar = (k: string, antes: string | undefined, despues: string) => { if ((antes ?? "") !== despues) diff.push(`${k}: ${antes || t("m.vacio")} → ${despues || t("m.vacio")}`); };
  for (const [k, v] of [["modelo", c.modelo], ["beat", c.beat?.trim()], ["max-por-dia", c.maxPorDia?.toString()], ["pausado", c.pausado?.toString()]] as const)
    if (v !== undefined) { anotar(k, campo(k), v); poner(k, v); }
  const rol = c.rol?.trim() ?? m[2].trim();
  anotar("rol", m[2].trim(), rol);
  if (c.heartbeat !== undefined) anotar("heartbeat", antesHb, c.heartbeat.trim());
  if (c.alma !== undefined) anotar("alma", antesAlma, c.alma.trim());
  if (!diff.length) return t("m.nada");
  const nuevo = `---\n${cab}\n---\n${rol}\n`;
  parsearAgente(a.nombre, nuevo, c.heartbeat ?? antesHb);  // valida antes de escribir
  if (!await aprobar(`${t("m.editar", { n: a.nombre })}\n${diff.join("\n")}`)) return t("m.denegado");
  await respaldar(a.dir, "AGENTS.md");
  await writeFile(join(a.dir, "AGENTS.md"), nuevo, "utf8");
  if (c.heartbeat !== undefined && c.heartbeat.trim() !== antesHb) { await respaldar(a.dir, "HEARTBEAT.md"); await writeFile(join(a.dir, "HEARTBEAT.md"), c.heartbeat.trim() + "\n", "utf8"); }
  if (c.alma !== undefined && c.alma.trim() !== antesAlma) { await respaldar(a.dir, "SOUL.md"); await writeFile(join(a.dir, "SOUL.md"), c.alma.trim() + "\n", "utf8"); }
  return t("m.editado", { n: a.nombre, r: join(a.dir, "historial"), d: diff.join("\n") });
}

const esquemaEdicion = { agente: z.string(), rol: z.string().optional(), heartbeat: z.string().optional(), alma: z.string().optional(), modelo: z.string().optional(),
  beat: z.string().optional(), maxPorDia: z.number().int().min(1).optional(), pausado: z.boolean().optional() };

/** editar_agente para un Manager: solo sobre la gente de su squad. */
export function editarAgenteManager(o: { cwd: string; manager: Agente; pedirPermiso: PedirPermiso; signal: AbortSignal; recargar?: () => Promise<void> }) {
  return tool("editar_agente", t("d.editar") + t("d.editar.squad"), esquemaEdicion, async ({ agente, ...c }) => intentar(async () => {
    const a = (await cargarTodos(o.cwd)).find((x) => x.nombre === agente);
    if (!a || a.equipo !== o.manager.equipo || a.manager) return t("m.no.squad", { a: agente, e: o.manager.equipo! });
    const r = await editarAgente(a, c, (d) => o.pedirPermiso(o.manager.nombre, "editar_agente", d, o.signal));
    await o.recargar?.();
    return r;
  })) as HerramientaSdk;
}

/** Herramientas de Lucas (el orquestador) para corregir agentes. */
export function herramientasLucas(o: { cwd: string; de: string; pedirPermiso: PedirPermiso; signal: AbortSignal; recargar?: () => Promise<void> }) {
  const { cwd, de, signal } = o;
  const agente = async (n: string) => {
    const a = (await cargarTodos(cwd)).find((x) => x.nombre === n);
    if (!a?.dir) throw new Error(t("m.agente.no", { n }));
    return a;
  };
  /** Dónde vive una herramienta: la carpeta tools/ y la base para historial/. */
  const destino = async (x: { agente?: string; squad?: string }) => {
    if (!!x.agente === !!x.squad) throw new Error(t("m.destino"));
    if (x.agente) { const a = await agente(x.agente); return { raiz: dirToolsAgente(a), base: a.dir! }; }
    if (!NOMBRE.test(x.squad!) || !await existe(dirSquad(cwd, x.squad!))) throw new Error(t("m.squad.no", { n: x.squad! }));
    return { raiz: dirToolsSquad(cwd, x.squad!), base: dirSquad(cwd, x.squad!) };
  };
  const ejemplo = async (raiz: string, nombre: string, entrada: unknown) => {
    const t = JSON.parse(await readFile(join(raiz, nombre, "tool.json"), "utf8"));
    return correrTool(cwd, { dir: join(raiz, nombre), timeout: t.timeout }, raiz, entrada);
  };
  const caso = z.object({ herramienta: z.string(), entrada: z.record(z.string(), z.any()) });
  const donde = { agente: z.string().optional(), squad: z.string().optional() };
  return [
    tool("editar_agente", `${t("d.regla")} ${t("d.editar")}`, esquemaEdicion, async ({ agente: n, ...c }) => intentar(async () => {
      const r = await editarAgente(await agente(n), c, (d) => o.pedirPermiso(de, "editar_agente", d, signal));
      await o.recargar?.();
      return r;
    })),

    tool("crear_hook", `${t("d.regla")} ${t("d.hook", { borrado: JSON.stringify(PATRON_BORRADO) })}`,
    { agente: z.string(), nombre: z.string(), herramientas: z.string(), descripcion: z.string(), codigo: z.string(), bloquear: caso, permitir: caso },
    async (x) => intentar(async () => {
      const a = await agente(x.agente);
      if (!NOMBRE.test(x.nombre) || x.nombre.startsWith("_")) return t("m.hook.nombre", { n: x.nombre });
      try { new RegExp(x.herramientas); } catch { return t("m.hook.regex", { x: x.herramientas }); }
      if (!/^[\w|.*^$()[\]-]+$/.test(x.herramientas)) return t("m.hook.chars");
      const hooks = await leerHooks(a), archivo = `${x.nombre}.mjs`;
      if (hooks.some((h) => h.nombre === x.nombre) || await existe(join(dirHooks(a), archivo))) return t("m.hook.existe", { n: x.nombre });
      const h: Hook = { nombre: x.nombre, evento: "PreToolUse", herramientas: x.herramientas, archivo, descripcion: x.descripcion, ...a.motor === "codex" ? { formato: "codex" as const } : {} };
      const detalle = t("m.hook.detalle", { n: x.nombre, a: a.nombre, f: t(a.motor === "codex" ? "m.hook.formato.codex" : "m.hook.formato.lucas"), d: x.descripcion, h: x.herramientas,
        b: `${x.bloquear.herramienta} ${JSON.stringify(x.bloquear.entrada)}`, p: `${x.permitir.herramienta} ${JSON.stringify(x.permitir.entrada)}`, c: x.codigo });
      if (!await o.pedirPermiso(de, "crear_hook", detalle, signal)) return t("m.denegado");
      await mkdir(dirHooks(a), { recursive: true });
      await writeFile(join(dirHooks(a), archivo), x.codigo, { flag: "wx" });
      const b = await ejecutarHook(cwd, a, h, x.bloquear.herramienta, x.bloquear.entrada), p = await ejecutarHook(cwd, a, h, x.permitir.herramienta, x.permitir.entrada);
      const informe = `${t("m.hook.caso.bloquear", { x: b.permitir ? t("m.hook.permitio") : t("m.hook.bloqueo", { x: b.motivo ?? "" }) })}; ` +
        t("m.hook.caso.permitir", { x: p.permitir ? t("m.hook.permitio.ok") : t("m.hook.bloqueo.mal", { x: p.motivo ?? "" }) });
      if (b.permitir || !p.permitir) {
        await archivar(join(dirHooks(a), archivo), dirHooks(a), x.nombre);
        return t("m.hook.fallo", { i: informe });
      }
      await guardarHooks(a, [...hooks, h]);
      return t("m.hook.activo", { n: x.nombre, a: a.nombre, i: informe });
    })),
    tool("listar_hooks", t("d.listar_hooks"), { agente: z.string() }, async ({ agente: n }) => intentar(async () =>
      JSON.stringify(await leerHooks(await agente(n))))),
    tool("quitar_hook", t("d.quitar_hook"), { agente: z.string(), nombre: z.string() },
      async ({ agente: n, nombre }) => intentar(async () => {
        const a = await agente(n), hooks = await leerHooks(a), h = hooks.find((x) => x.nombre === nombre);
        if (!h) return t("m.hook.nohay", { a: a.nombre, n: nombre });
        await guardarHooks(a, hooks.filter((x) => x !== h));
        if (await existe(join(dirHooks(a), h.archivo))) await archivar(join(dirHooks(a), h.archivo), dirHooks(a), nombre);
        return t("m.hook.quitado", { n: nombre });
      })),

    tool("crear_tool", `${t("d.regla")} ${t("d.crear_tool")}`,
    { ...donde, nombre: z.string(), descripcion: z.string(), entrada: z.record(z.string(), z.any()), codigo: z.string(), ejemplo: z.record(z.string(), z.any()), timeout: z.number().int().min(1).max(600).optional() },
    async (x) => intentar(async () => {
      if (!NOMBRE.test(x.nombre) || x.nombre === "archivados") return t("m.tool.nombre", { n: x.nombre });
      if (!esquemaValido(x.entrada)) return t("m.tool.esquema");
      const { raiz } = await destino(x);
      if (await existe(join(raiz, x.nombre))) return t("m.tool.existe", { n: x.nombre });
      const json = JSON.stringify({ nombre: x.nombre, descripcion: x.descripcion, entrada: x.entrada, ...x.timeout ? { timeout: x.timeout } : {} }, null, 2);
      if (!await o.pedirPermiso(de, "crear_tool", t("m.tool.detalle", { n: x.nombre, d: x.agente ?? t("m.tool.para", { s: x.squad ?? "" }), x: x.descripcion, e: JSON.stringify(x.ejemplo), j: json, c: x.codigo }), signal))
        return t("m.denegado");
      await mkdir(join(raiz, x.nombre), { recursive: true });
      await writeFile(join(raiz, x.nombre, "tool.json"), json + "\n", "utf8");
      await writeFile(join(raiz, x.nombre, "index.mjs"), x.codigo, "utf8");
      try { return t("m.tool.activa", { n: x.nombre, o: await ejemplo(raiz, x.nombre, x.ejemplo) }); }
      catch (e) {
        await archivar(join(raiz, x.nombre), raiz, x.nombre);
        return t("m.tool.fallo", { x: (e as Error).message });
      }
    })),
    tool("editar_tool", t("d.editar_tool"),
    { ...donde, nombre: z.string(), descripcion: z.string().optional(), entrada: z.record(z.string(), z.any()).optional(), codigo: z.string().optional(), ejemplo: z.record(z.string(), z.any()) },
    async (x) => intentar(async () => {
      if (x.entrada && !esquemaValido(x.entrada)) return t("m.tool.esquema");
      const { raiz, base } = await destino(x), dir = join(raiz, x.nombre);
      if (!NOMBRE.test(x.nombre) || !await existe(join(dir, "tool.json"))) return t("m.tool.noexiste", { n: x.nombre });
      const viejo = JSON.parse(await readFile(join(dir, "tool.json"), "utf8"));
      const json = JSON.stringify({ ...viejo, nombre: x.nombre, ...x.descripcion ? { descripcion: x.descripcion } : {}, ...x.entrada ? { entrada: x.entrada } : {} }, null, 2);
      if (!await o.pedirPermiso(de, "editar_tool", t("m.tool.editar.detalle", { n: x.nombre, e: JSON.stringify(x.ejemplo), j: json, c: x.codigo ? `\n\nindex.mjs:\n${x.codigo}` : "" }), signal))
        return t("m.denegado");
      const antes = { json: await readFile(join(dir, "tool.json"), "utf8"), codigo: await readFile(join(dir, "index.mjs"), "utf8") };
      await mkdir(join(base, "historial"), { recursive: true });
      for (const f of ["tool.json", "index.mjs"]) await copyFile(join(dir, f), join(base, "historial", `${marca()}-${Date.now() % 100000}-${x.nombre}-${f}`));
      await writeFile(join(dir, "tool.json"), json + "\n", "utf8");
      if (x.codigo) await writeFile(join(dir, "index.mjs"), x.codigo, "utf8");
      try { return t("m.tool.editada", { n: x.nombre, o: await ejemplo(raiz, x.nombre, x.ejemplo) }); }
      catch (e) {
        await writeFile(join(dir, "tool.json"), antes.json, "utf8"); await writeFile(join(dir, "index.mjs"), antes.codigo, "utf8");
        return t("m.tool.restaurada", { x: (e as Error).message });
      }
    })),
    tool("listar_tools", t("d.listar_tools"), donde, async (x) => intentar(async () => {
      const ts = x.agente ? await listarTools(cwd, await agente(x.agente)) : (await destino(x), await listarTools(cwd, { equipo: x.squad } as Agente));
      return JSON.stringify(ts.map(({ dir: _d, ...t }) => t));
    })),
    tool("quitar_tool", t("d.quitar_tool"), { ...donde, nombre: z.string() }, async (x) => intentar(async () => {
      const { raiz } = await destino(x);
      if (!NOMBRE.test(x.nombre) || !await existe(join(raiz, x.nombre))) return t("m.tool.noexiste", { n: x.nombre });
      await archivar(join(raiz, x.nombre), raiz, x.nombre);
      return t("m.tool.archivada", { n: x.nombre });
    })),
  ] as HerramientaSdk[];
}
