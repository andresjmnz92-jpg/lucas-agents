// src/herramientas-lucas.ts — Lucas corrige agentes: editar_agente (prompt), crear_hook (bloqueo en código) y crear_tool
// (subworkflow de código). Todo con tarjeta de aprobación; los respaldos van a historial/ y lo quitado a archivados/.
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parsearAgente, parsearFrecuencia, type Agente } from "./agentes";
import { cargarTodos, corto, dirSquad } from "./lucas-dir";
import { archivar, correrTool, dirHooks, dirToolsAgente, dirToolsSquad, ejecutarHook, esquemaValido, guardarHooks, leerHooks, listarTools, marca, NOMBRE, PATRON_BORRADO, REGLA, type Hook } from "./extras";
import type { HerramientaSdk, PedirPermiso } from "./claude";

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
  if (!a.dir) throw new Error(`${a.nombre} no tiene carpeta`);
  const texto = await leer(join(a.dir, "AGENTS.md")), m = texto?.match(CABECERA);
  if (!m) throw new Error(`${a.nombre}: AGENTS.md sin cabecera`);
  if (c.rol !== undefined) corto("rol", c.rol);
  if (c.heartbeat !== undefined) corto("heartbeat", c.heartbeat);
  if (c.alma !== undefined) corto("alma", c.alma, 300);
  if (c.beat !== undefined) parsearFrecuencia(a.nombre, c.beat.trim());
  if (c.modelo !== undefined && !/^[\w.[\]-]*$/.test(c.modelo)) throw new Error(`Modelo no válido: ${c.modelo}`);
  const antesHb = (await leer(join(a.dir, "HEARTBEAT.md")))?.trim(), antesAlma = (await leer(join(a.dir, "SOUL.md")))?.trim();
  let cab = m[1];
  const campo = (k: string) => cab.match(new RegExp(`^${k}:(.*)$`, "m"))?.[1].trim();
  const poner = (k: string, v: string) => { const re = new RegExp(`^${k}:.*$`, "m"); cab = re.test(cab) ? cab.replace(re, `${k}: ${v}`) : `${cab}\n${k}: ${v}`; };
  const diff: string[] = [];
  const anotar = (k: string, antes: string | undefined, despues: string) => { if ((antes ?? "") !== despues) diff.push(`${k}: ${antes || "(vacío)"} → ${despues || "(vacío)"}`); };
  for (const [k, v] of [["modelo", c.modelo], ["beat", c.beat?.trim()], ["max-por-dia", c.maxPorDia?.toString()], ["pausado", c.pausado?.toString()]] as const)
    if (v !== undefined) { anotar(k, campo(k), v); poner(k, v); }
  const rol = c.rol?.trim() ?? m[2].trim();
  anotar("rol", m[2].trim(), rol);
  if (c.heartbeat !== undefined) anotar("heartbeat", antesHb, c.heartbeat.trim());
  if (c.alma !== undefined) anotar("alma", antesAlma, c.alma.trim());
  if (!diff.length) return "Nada que cambiar.";
  const nuevo = `---\n${cab}\n---\n${rol}\n`;
  parsearAgente(a.nombre, nuevo, c.heartbeat ?? antesHb);  // valida antes de escribir
  if (!await aprobar(`Editar ${a.nombre}\n${diff.join("\n")}`)) return "El usuario lo denegó";
  await respaldar(a.dir, "AGENTS.md");
  await writeFile(join(a.dir, "AGENTS.md"), nuevo, "utf8");
  if (c.heartbeat !== undefined && c.heartbeat.trim() !== antesHb) { await respaldar(a.dir, "HEARTBEAT.md"); await writeFile(join(a.dir, "HEARTBEAT.md"), c.heartbeat.trim() + "\n", "utf8"); }
  if (c.alma !== undefined && c.alma.trim() !== antesAlma) { await respaldar(a.dir, "SOUL.md"); await writeFile(join(a.dir, "SOUL.md"), c.alma.trim() + "\n", "utf8"); }
  return `${a.nombre} editado (respaldo en ${join(a.dir, "historial")}):\n${diff.join("\n")}`;
}

const esquemaEdicion = { agente: z.string(), rol: z.string().optional(), heartbeat: z.string().optional(), alma: z.string().optional(), modelo: z.string().optional(),
  beat: z.string().optional(), maxPorDia: z.number().int().min(1).optional(), pausado: z.boolean().optional() };
const DESC_EDITAR = "Cambia rol, heartbeat, alma, modelo, beat (\"manual\", \"cada 4h\", \"diario 09:00\", \"despues de <agente>\"), maxPorDia o pausado de un agente. " +
  "Rol y heartbeat: máximo 5 líneas / 500 caracteres. El usuario aprueba el cambio viendo el antes → después; la versión anterior queda en historial/. ";

/** editar_agente para un Manager: solo sobre la gente de su squad. */
export function editarAgenteManager(o: { cwd: string; manager: Agente; pedirPermiso: PedirPermiso; signal: AbortSignal; recargar?: () => Promise<void> }) {
  return tool("editar_agente", DESC_EDITAR + "Solo la gente de tu squad.", esquemaEdicion, async ({ agente, ...c }) => intentar(async () => {
    const a = (await cargarTodos(o.cwd)).find((x) => x.nombre === agente);
    if (!a || a.equipo !== o.manager.equipo || a.manager) return `Error: ${agente} no es de tu squad (${o.manager.equipo}).`;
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
    if (!a?.dir) throw new Error(`No hay agente ${n}`);
    return a;
  };
  /** Dónde vive una herramienta: la carpeta tools/ y la base para historial/. */
  const destino = async (x: { agente?: string; squad?: string }) => {
    if (!!x.agente === !!x.squad) throw new Error("Indica agente o squad (uno de los dos)");
    if (x.agente) { const a = await agente(x.agente); return { raiz: dirToolsAgente(a), base: a.dir! }; }
    if (!NOMBRE.test(x.squad!) || !await existe(dirSquad(cwd, x.squad!))) throw new Error(`No hay squad ${x.squad}`);
    return { raiz: dirToolsSquad(cwd, x.squad!), base: dirSquad(cwd, x.squad!) };
  };
  const ejemplo = async (raiz: string, nombre: string, entrada: unknown) => {
    const t = JSON.parse(await readFile(join(raiz, nombre, "tool.json"), "utf8"));
    return correrTool(cwd, { dir: join(raiz, nombre), timeout: t.timeout }, raiz, entrada);
  };
  const caso = z.object({ herramienta: z.string(), entrada: z.record(z.string(), z.any()) });
  const donde = { agente: z.string().optional(), squad: z.string().optional() };
  return [
    tool("editar_agente", `${REGLA} ${DESC_EDITAR}`, esquemaEdicion, async ({ agente: n, ...c }) => intentar(async () => {
      const r = await editarAgente(await agente(n), c, (d) => o.pedirPermiso(de, "editar_agente", d, signal));
      await o.recargar?.();
      return r;
    })),

    tool("crear_hook", `${REGLA} Hook = código que bloquea una acción dañina del agente antes de que pase (PreToolUse). ` +
      "herramientas: regex de nombres (\"Bash|PowerShell\", \"Write|Edit\", \"mcp__tools__x\"). " +
      "Agente Claude: codigo es un .mjs que lee de stdin {herramienta, entrada, agente, cwd} y escribe en stdout {\"permitir\": true} o {\"permitir\": false, \"motivo\": \"…\"}. " +
      "Agente Codex: el código lo escribe codex (pídeselo con pedir_a) en el formato NATIVO de hooks de Codex: stdin {tool_name, tool_input:{command}, cwd}; para negar, stdout " +
      "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"…\"}}; para permitir, nada. Codex en Windows corre PowerShell (Remove-Item, del…). " +
      "Si el hook falla, tarda más de 10 s o responde mal, se bloquea. El usuario aprueba viendo el código; luego se prueba con tus dos casos (bloquear y permitir) y solo se activa si dan lo esperado. " +
      "Para no borrar ni pisar: herramientas \"Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit|mcp__tools__.*\" (Codex: \"Bash\"); compara JSON.stringify(entrada) SIN distinguir mayúsculas " +
      `contra new RegExp(${JSON.stringify(PATRON_BORRADO)}, "i") (rm/del/erase/rd/rmdir/ri y alias de PowerShell, Move/Set/Clear-Content, Out-File, node -e con fs.*, git clean/checkout/reset, ` +
      "redirecciones > y >>, [IO.File]); en Write/Edit revisa además entrada.file_path contra las rutas a proteger. Un hook por regex es una red, no un muro: se esquiva con un script, " +
      "otro lenguaje o variables. Lo que no debe pasar nunca se limita además con permisos (solo-lectura) o el sandbox de Codex.",
    { agente: z.string(), nombre: z.string(), herramientas: z.string(), descripcion: z.string(), codigo: z.string(), bloquear: caso, permitir: caso },
    async (x) => intentar(async () => {
      const a = await agente(x.agente);
      if (!NOMBRE.test(x.nombre) || x.nombre.startsWith("_")) return `Error: nombre no válido: ${x.nombre} (letras, números, - y _)`;
      try { new RegExp(x.herramientas); } catch { return `Error: herramientas no es un regex válido: ${x.herramientas}`; }
      if (!/^[\w|.*^$()[\]-]+$/.test(x.herramientas)) return "Error: herramientas solo admite nombres y | . * ^ $ ( ) [ ] -";
      const hooks = await leerHooks(a), archivo = `${x.nombre}.mjs`;
      if (hooks.some((h) => h.nombre === x.nombre) || await existe(join(dirHooks(a), archivo))) return `Error: ya existe el hook ${x.nombre}`;
      const h: Hook = { nombre: x.nombre, evento: "PreToolUse", herramientas: x.herramientas, archivo, descripcion: x.descripcion, ...a.motor === "codex" ? { formato: "codex" as const } : {} };
      const detalle = `Hook ${x.nombre} para ${a.nombre} (${a.motor === "codex" ? "formato Codex" : "formato Lucas"}) · ${x.descripcion}\nVigila: ${x.herramientas}\n` +
        `Prueba que debe bloquear: ${x.bloquear.herramienta} ${JSON.stringify(x.bloquear.entrada)}\nPrueba que debe permitir: ${x.permitir.herramienta} ${JSON.stringify(x.permitir.entrada)}\n\n${x.codigo}`;
      if (!await o.pedirPermiso(de, "crear_hook", detalle, signal)) return "El usuario lo denegó";
      await mkdir(dirHooks(a), { recursive: true });
      await writeFile(join(dirHooks(a), archivo), x.codigo, { flag: "wx" });
      const b = await ejecutarHook(cwd, a, h, x.bloquear.herramienta, x.bloquear.entrada), p = await ejecutarHook(cwd, a, h, x.permitir.herramienta, x.permitir.entrada);
      const informe = `caso bloquear → ${b.permitir ? "PERMITIÓ" : `bloqueó (${b.motivo ?? ""})`}; caso permitir → ${p.permitir ? "permitió" : `BLOQUEÓ (${p.motivo ?? ""})`}`;
      if (b.permitir || !p.permitir) {
        await archivar(join(dirHooks(a), archivo), dirHooks(a), x.nombre);
        return `Error: el hook no dio lo esperado y NO se activó (quedó en hooks/archivados/): ${informe}`;
      }
      await guardarHooks(a, [...hooks, h]);
      return `Hook ${x.nombre} activo para ${a.nombre}. Pruebas: ${informe}`;
    })),
    tool("listar_hooks", "Lista los hooks de un agente.", { agente: z.string() }, async ({ agente: n }) => intentar(async () =>
      JSON.stringify(await leerHooks(await agente(n))))),
    tool("quitar_hook", "Desactiva un hook: sale del registro y su archivo va a hooks/archivados/ (no se borra).", { agente: z.string(), nombre: z.string() },
      async ({ agente: n, nombre }) => intentar(async () => {
        const a = await agente(n), hooks = await leerHooks(a), h = hooks.find((x) => x.nombre === nombre);
        if (!h) return `Error: ${a.nombre} no tiene el hook ${nombre}`;
        await guardarHooks(a, hooks.filter((x) => x !== h));
        if (await existe(join(dirHooks(a), h.archivo))) await archivar(join(dirHooks(a), h.archivo), dirHooks(a), nombre);
        return `Hook ${nombre} quitado.`;
      })),

    tool("crear_tool", `${REGLA} Crea una herramienta (subworkflow de código local) para un agente (agente) o para todo un squad (squad). ` +
      "codigo: index.mjs que lee JSON por stdin y escribe JSON por stdout (puede llamar a otros scripts). entrada: JSON Schema simple " +
      "({type:'object',properties:{...},required:[...]}). Los agentes Claude la ven como mcp__tools__<nombre>; los Codex, como una línea para correrla. " +
      "El usuario aprueba viendo el código; luego se corre con ejemplo y si falla no se activa. timeout en segundos (60 por defecto).",
    { ...donde, nombre: z.string(), descripcion: z.string(), entrada: z.record(z.string(), z.any()), codigo: z.string(), ejemplo: z.record(z.string(), z.any()), timeout: z.number().int().min(1).max(600).optional() },
    async (x) => intentar(async () => {
      if (!NOMBRE.test(x.nombre) || x.nombre === "archivados") return `Error: nombre no válido: ${x.nombre}`;
      if (!esquemaValido(x.entrada)) return "Error: entrada no es un JSON Schema simple válido (type string/number/integer/boolean/array/object; properties e items deben ser esquemas)";
      const { raiz } = await destino(x);
      if (await existe(join(raiz, x.nombre))) return `Error: ya existe la herramienta ${x.nombre}`;
      const json = JSON.stringify({ nombre: x.nombre, descripcion: x.descripcion, entrada: x.entrada, ...x.timeout ? { timeout: x.timeout } : {} }, null, 2);
      if (!await o.pedirPermiso(de, "crear_tool", `Herramienta ${x.nombre} para ${x.agente ?? `squad ${x.squad}`} · ${x.descripcion}\nEjemplo: ${JSON.stringify(x.ejemplo)}\n\ntool.json:\n${json}\n\nindex.mjs:\n${x.codigo}`, signal))
        return "El usuario lo denegó";
      await mkdir(join(raiz, x.nombre), { recursive: true });
      await writeFile(join(raiz, x.nombre, "tool.json"), json + "\n", "utf8");
      await writeFile(join(raiz, x.nombre, "index.mjs"), x.codigo, "utf8");
      try { return `Herramienta ${x.nombre} activa. Salida del ejemplo:\n${await ejemplo(raiz, x.nombre, x.ejemplo)}`; }
      catch (e) {
        await archivar(join(raiz, x.nombre), raiz, x.nombre);
        return `Error: el ejemplo falló y la herramienta NO se activó (quedó en tools/archivados/): ${(e as Error).message}`;
      }
    })),
    tool("editar_tool", "Cambia descripción, entrada o código de una herramienta. El usuario aprueba viendo el código nuevo; la versión anterior queda en historial/. " +
      "Se corre con ejemplo; si falla, se restaura la anterior.",
    { ...donde, nombre: z.string(), descripcion: z.string().optional(), entrada: z.record(z.string(), z.any()).optional(), codigo: z.string().optional(), ejemplo: z.record(z.string(), z.any()) },
    async (x) => intentar(async () => {
      if (x.entrada && !esquemaValido(x.entrada)) return "Error: entrada no es un JSON Schema simple válido (type string/number/integer/boolean/array/object; properties e items deben ser esquemas)";
      const { raiz, base } = await destino(x), dir = join(raiz, x.nombre);
      if (!NOMBRE.test(x.nombre) || !await existe(join(dir, "tool.json"))) return `Error: no existe la herramienta ${x.nombre}`;
      const viejo = JSON.parse(await readFile(join(dir, "tool.json"), "utf8"));
      const json = JSON.stringify({ ...viejo, nombre: x.nombre, ...x.descripcion ? { descripcion: x.descripcion } : {}, ...x.entrada ? { entrada: x.entrada } : {} }, null, 2);
      if (!await o.pedirPermiso(de, "editar_tool", `Editar herramienta ${x.nombre}\nEjemplo: ${JSON.stringify(x.ejemplo)}\n\ntool.json:\n${json}${x.codigo ? `\n\nindex.mjs:\n${x.codigo}` : ""}`, signal))
        return "El usuario lo denegó";
      const antes = { json: await readFile(join(dir, "tool.json"), "utf8"), codigo: await readFile(join(dir, "index.mjs"), "utf8") };
      await mkdir(join(base, "historial"), { recursive: true });
      for (const f of ["tool.json", "index.mjs"]) await copyFile(join(dir, f), join(base, "historial", `${marca()}-${Date.now() % 100000}-${x.nombre}-${f}`));
      await writeFile(join(dir, "tool.json"), json + "\n", "utf8");
      if (x.codigo) await writeFile(join(dir, "index.mjs"), x.codigo, "utf8");
      try { return `Herramienta ${x.nombre} editada. Salida del ejemplo:\n${await ejemplo(raiz, x.nombre, x.ejemplo)}`; }
      catch (e) {
        await writeFile(join(dir, "tool.json"), antes.json, "utf8"); await writeFile(join(dir, "index.mjs"), antes.codigo, "utf8");
        return `Error: el ejemplo falló y se restauró la versión anterior: ${(e as Error).message}`;
      }
    })),
    tool("listar_tools", "Lista las herramientas de un agente (con las de su squad) o de un squad.", donde, async (x) => intentar(async () => {
      const ts = x.agente ? await listarTools(cwd, await agente(x.agente)) : (await destino(x), await listarTools(cwd, { equipo: x.squad } as Agente));
      return JSON.stringify(ts.map(({ dir: _d, ...t }) => t));
    })),
    tool("quitar_tool", "Desactiva una herramienta: su carpeta va a tools/archivados/ (no se borra).", { ...donde, nombre: z.string() }, async (x) => intentar(async () => {
      const { raiz } = await destino(x);
      if (!NOMBRE.test(x.nombre) || !await existe(join(raiz, x.nombre))) return `Error: no existe la herramienta ${x.nombre}`;
      await archivar(join(raiz, x.nombre), raiz, x.nombre);
      return `Herramienta ${x.nombre} archivada.`;
    })),
  ] as HerramientaSdk[];
}
