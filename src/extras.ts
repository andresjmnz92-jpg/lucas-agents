// src/extras.ts — lo que Lucas le agrega a un agente sin tocar su prompt: herramientas (subworkflows de código local) y hooks
// (código que bloquea). <agente>/tools/<nombre>/{tool.json,index.mjs} · .lucas/squads/<squad>/tools/<nombre>/ (compartidas)
// <agente>/hooks/<nombre>.mjs + <agente>/hooks.json · lo quitado va a .../archivados/, los respaldos a historial/ (nunca se borra).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { aBarras, citar, lineaTool, varTemp } from "./plataforma";
import { tool, createSdkMcpServer, type HookCallbackMatcher, type HookEvent } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Agente } from "./agentes";
import { dirSquad } from "./lucas-dir";

export const REGLA = "Si un agente se equivoca y solo luce mal → se corrige en su prompt (editar_agente). Si se equivoca y hace daño (borra, envía, publica, gasta, toca datos de otros) → " +
  "se bloquea en código con un hook. Si necesita hacer algo nuevo y repetible → se le crea una herramienta (subworkflow de código en la carpeta del proyecto).";
export const NOMBRE = /^[\w-]+$/;
const MAX_SALIDA = 20_000, TIMEOUT_HOOK = 10_000;
/** Para hooks "no borrar/pisar": úsese con new RegExp(PATRON_BORRADO, "i") sobre JSON.stringify(entrada). Cubre bash, PowerShell
 * (y sus alias), cmd, node -e con fs.*, git clean/checkout/reset/restore, redirecciones y [IO.File]. Es una red, no un muro. */
export const PATRON_BORRADO = String.raw`\b(?:rm|rmdir|rd|del|erase|ri|mv|move|mi|ren|rename|rni|remove-item|move-item|rename-item|set-content|sc|clear-content|clc|out-file|truncate|shred|unlink)\b` +
  String.raw`|\bgit\s+(?:clean|checkout|reset|restore|rm|stash)\b|\b(?:unlink|rm|rmdir|rename|writeFile|appendFile|truncate|copyFile)(?:Sync)?\s*\(|\[(?:System\.)?IO\.(?:File|Directory)\]|(?<![-=<>])>>?(?!&)`;

export interface Tool { nombre: string; descripcion: string; entrada: Esquema; timeout?: number; dir: string }
export interface Hook { nombre: string; evento: "PreToolUse"; herramientas: string; archivo: string; descripcion?: string; formato?: "codex" }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Esquema = { type?: string; properties?: Record<string, Esquema>; required?: string[]; items?: Esquema; enum?: any[]; description?: string };

const dentro = (raiz: string, ruta: string) => { const r = relative(resolve(raiz), resolve(ruta)); return !!r && !r.startsWith("..") && !r.includes(":"); };
export const marca = (ms = Date.now()) => { const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };

/** Corre `node <script>` sin shell: JSON por stdin, stdout recortado. Nunca lanza. */
export function correrNode(script: string, entrada: unknown, o: { cwd: string; timeoutMs: number; args?: string[] }): Promise<{ codigo: number | null; salida: string; error: string; tiempo?: boolean }> {
  return new Promise((listo) => {
    const p = spawn("node", [script, ...o.args ?? []], { cwd: o.cwd, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let salida = "", error = "", tiempo = false;
    const t = setTimeout(() => { tiempo = true; p.kill(); }, o.timeoutMs);
    p.stdout.setEncoding("utf8").on("data", (d) => { if (salida.length < MAX_SALIDA) salida += d; });
    p.stderr.setEncoding("utf8").on("data", (d) => { if (error.length < 4000) error += d; });
    p.on("error", (e) => { clearTimeout(t); listo({ codigo: -1, salida, error: e.message }); });
    p.on("close", (codigo) => { clearTimeout(t); listo({ codigo, salida: salida.slice(0, MAX_SALIDA), error, tiempo }); });
    p.stdin.on("error", () => {});
    p.stdin.end(JSON.stringify(entrada));
  });
}

// ---------- herramientas ----------
export const dirToolsAgente = (a: Agente) => join(a.dir!, "tools");
export const dirToolsSquad = (cwd: string, squad: string) => join(dirSquad(cwd, squad), "tools");

async function toolsEn(raiz: string): Promise<Tool[]> {
  const ds = (await readdir(raiz, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && NOMBRE.test(d.name) && d.name !== "archivados");
  const r = await Promise.all(ds.map(async (d) => {
    try { const j = JSON.parse(await readFile(join(raiz, d.name, "tool.json"), "utf8"));  // tool rota (esquema raro) = se ignora, no tumba al agente
      return typeof j?.descripcion === "string" && (j.entrada === undefined || esquemaValido(j.entrada)) ? { ...j, nombre: d.name, dir: join(raiz, d.name) } as Tool : undefined; }
    catch { return undefined; }
  }));
  return r.filter((t): t is Tool => !!t);
}
/** Las del agente y, si es de un squad, las compartidas del squad (las del agente mandan si se llaman igual). */
export async function listarTools(cwd: string, a: Agente): Promise<Tool[]> {
  const propias = a.dir ? await toolsEn(dirToolsAgente(a)) : [];
  const squad = a.equipo ? await toolsEn(dirToolsSquad(cwd, a.equipo)) : [];
  return [...propias, ...squad.filter((t) => !propias.some((p) => p.nombre === t.nombre))];
}

/** Ejecuta index.mjs de la herramienta: cwd = carpeta del proyecto, timeout de tool.json (60 s por defecto), salida ≤ 20 KB. */
export async function correrTool(cwd: string, t: Pick<Tool, "dir" | "timeout">, raiz: string, entrada: unknown): Promise<string> {
  const script = join(t.dir, "index.mjs");
  if (!dentro(raiz, script)) throw new Error(`Ruta fuera de la carpeta permitida: ${script}`);
  const s = typeof t.timeout === "number" && t.timeout >= 1 && t.timeout <= 600 ? t.timeout : 60;
  const r = await correrNode(script, entrada ?? {}, { cwd, timeoutMs: s * 1000 });
  if (r.tiempo) throw new Error(`La herramienta no terminó en ${s} s`);
  if (r.codigo !== 0) throw new Error(`La herramienta salió con ${r.codigo}: ${(r.error || r.salida).slice(-1000)}`);
  return r.salida;
}

const TIPOS = ["string", "number", "integer", "boolean", "array", "object"];
/** JSON Schema simple que zodDe sabe convertir sin reventar. */
export function esquemaValido(s: unknown): boolean {
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  const e = s as Esquema;
  return (e.type === undefined || TIPOS.includes(e.type)) && (e.enum === undefined || (Array.isArray(e.enum) && e.enum.length > 0))
    && (e.properties === undefined || (!!e.properties && typeof e.properties === "object" && Object.values(e.properties).every(esquemaValido)))
    && (e.items === undefined || esquemaValido(e.items)) && (e.required === undefined || (Array.isArray(e.required) && e.required.every((r) => typeof r === "string")))
    && (e.description === undefined || typeof e.description === "string");
}

function zodDe(s: Esquema = {}): z.ZodType {
  const base = s.enum ? z.enum(s.enum.map(String) as [string, ...string[]]) : s.type === "string" ? z.string() : s.type === "number" ? z.number()
    : s.type === "integer" ? z.number().int() : s.type === "boolean" ? z.boolean() : s.type === "array" ? z.array(zodDe(s.items))
    : s.type === "object" ? z.object(forma(s)) : z.any();
  return s.description ? base.describe(s.description) : base;
}
const forma = (s: Esquema) => Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, s.required?.includes(k) ? zodDe(v) : zodDe(v).optional()]));

/** Servidor MCP en proceso: mcp__tools__<nombre>. undefined si el agente no tiene herramientas. */
export async function servidorTools(cwd: string, a: Agente) {
  const ts = await listarTools(cwd, a);
  if (!ts.length) return undefined;
  return { nombres: ts.map((t) => `mcp__tools__${t.nombre}`), servidor: createSdkMcpServer({ name: "tools", version: "1.0.0", tools: ts.map((t) =>
    tool(t.nombre, t.descripcion, forma(t.entrada ?? {}), async (args) => {
      try { return { content: [{ type: "text" as const, text: await correrTool(cwd, t, join(t.dir, ".."), args) }] }; }
      catch (e) { return { content: [{ type: "text" as const, text: `Error: ${(e as Error).message}` }], isError: true }; }
    })) }) };
}

/** Para Codex: la línea exacta para correr cada herramienta en su shell. */
export async function lineasCodex(cwd: string, a: Agente): Promise<string> {
  const ts = await listarTools(cwd, a);
  if (!ts.length) return "";
  const linea = (t: Tool) => lineaTool(aBarras(relative(cwd, join(t.dir, "index.mjs"))));
  return "\n\nTus herramientas (código local; entrada JSON por stdin, salida JSON por stdout; escribe la entrada en entrada.json):\n" +
    ts.map((t) => `- ${t.nombre}: ${t.descripcion.replace(/`/g, "'").replace(/\s+/g, " ").trim()} Entrada: ${JSON.stringify(t.entrada ?? {})}. Correr: \`${linea(t)}\``).join("\n");
}

// ---------- hooks ----------
export const dirHooks = (a: Agente) => join(a.dir!, "hooks");
export const registroHooks = (a: Agente) => join(a.dir!, "hooks.json");
const hookValido = (h: Hook) => !!h && typeof h === "object" && typeof h.nombre === "string" && h.evento === "PreToolUse" && typeof h.herramientas === "string"
  && typeof h.archivo === "string" && /^[\w-]+\.mjs$/.test(h.archivo) && (h.formato === undefined || h.formato === "codex");
/** hooks.json leído; `error` si existe pero está dañado (JSON inválido, no array, entrada rara): entonces se bloquea todo. */
async function registro(a: Agente): Promise<{ hooks: Hook[]; error?: string }> {
  if (!a.dir) return { hooks: [] };
  const roto = { hooks: [], error: `hooks.json de ${a.nombre} está dañado: todo bloqueado hasta arreglarlo (${registroHooks(a)}).` };
  let texto: string;
  try { texto = await readFile(registroHooks(a), "utf8"); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? { hooks: [] } : roto; }
  try { const h = JSON.parse(texto); if (Array.isArray(h) && h.every(hookValido)) return { hooks: h }; } catch { /* dañado */ }
  return roto;
}
export const leerHooks = async (a: Agente): Promise<Hook[]> => (await registro(a)).hooks;
export const guardarHooks = (a: Agente, hs: Hook[]) => writeFile(registroHooks(a), JSON.stringify(hs, null, 2) + "\n", "utf8");

/** Rutas que ningún agente puede tocar con sus herramientas: hooks, hooks.json, tools/, el corredor, la copia en tmp y .lucas
 * entero o sus carpetas de arriba (borrarlas borra los hooks). Solo Lucas las escribe, desde el host. Es una red: `cd` + ruta
 * relativa la esquiva; por eso además los hooks corren desde una copia tomada al arrancar. */
const PROTEGIDO = /\.lucas(?:\/[^\s"'`/;|&<>]*){0,3}\/?(?=$|[\s"'`;|&<>)])|\.lucas\/[^\s"'`]*?\b(?:hooks|tools)\b|hooks\.json|_codex(?:-\w+)?\.mjs|lucas-hooks/i;
const ESCRIBEN = /^(?:Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell)$/;
const tocaProtegido = (entrada: unknown) => PROTEGIDO.test((JSON.stringify(entrada ?? "") ?? "").replace(/\\+/g, "/"));
const NO_TOCAR = "Los hooks, hooks.json y tools/ de los agentes solo los cambia Lucas (crear_hook, crear_tool, editar_tool): bloqueado.";

/** Corredor de hooks de Codex: Codex deja pasar la herramienta si el hook falla o tarda; este falla CERRADO. */
export const RUNNER_CODEX = `// Lo escribe Lucas. Corre un hook de Codex (formato nativo) y falla CERRADO: si el hook falla, tarda más de 10 s o responde mal, niega.
import { spawn } from "node:child_process";
const negar = (m) => { process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: m } })); process.exit(0); };
process.on("uncaughtException", (e) => negar("Corredor de hooks roto: " + (e && e.message) + ". Bloqueado."));
let entrada = "";
process.stdin.setEncoding("utf8").on("data", (d) => (entrada += d)).on("end", () => {
  if (process.argv[2] === "--roto") return negar("hooks.json de este agente está dañado: todo bloqueado hasta arreglarlo.");
  let x; try { x = JSON.parse(entrada); } catch { return negar("Entrada del hook ilegible: bloqueado."); }
  if (${PROTEGIDO}.test((JSON.stringify(x?.tool_input ?? "") ?? "").replace(/\\\\+/g, "/"))) return negar(${JSON.stringify(NO_TOCAR)});
  if (!process.argv[2]) process.exit(0);
  const p = spawn(process.execPath, [process.argv[2]], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let out = "", err = "";
  const t = setTimeout(() => { p.kill(); negar("Hook sin respuesta en 10 s: bloqueado."); }, ${TIMEOUT_HOOK});
  p.stdout.setEncoding("utf8").on("data", (d) => (out += d)); p.stderr.setEncoding("utf8").on("data", (d) => (err += d));
  p.on("error", (e) => negar("Hook roto: " + e.message));
  p.on("close", (code) => {
    clearTimeout(t);
    if (code === 2) return negar(err.trim() || "Bloqueado por hook.");
    if (code !== 0) return negar("Hook falló (" + code + "): " + err.slice(-300));
    if (!out.trim()) process.exit(0);  // nada = permitir (formato nativo)
    let j; try { j = JSON.parse(out); } catch { return negar("Hook respondió algo que no es JSON: bloqueado."); }
    const h = j && typeof j === "object" ? j.hookSpecificOutput : undefined;
    if (h && typeof h === "object" && h.permissionDecision === "allow") process.exit(0);
    negar((h && typeof h.permissionDecisionReason === "string" && h.permissionDecisionReason) || (j && typeof j.reason === "string" && j.reason) || "Bloqueado por hook.");
  });
  p.stdin.on("error", () => {}); p.stdin.end(entrada);
});
`;

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const TMP = () => join(tmpdir(), "lucas-hooks");
async function escribirSiCambia(ruta: string, texto: string) { if ((await readFile(ruta, "utf8").catch(() => undefined)) !== texto) await writeFile(ruta, texto, "utf8"); }
/** El corredor vive fuera del proyecto: <tmp>/lucas-hooks/_codex-<hash>.mjs. */
async function escribirRunner() {
  await mkdir(TMP(), { recursive: true });
  const r = join(TMP(), `_codex-${hash(RUNNER_CODEX)}.mjs`);
  await escribirSiCambia(r, RUNNER_CODEX);
  return r;
}

export interface FotoHooks { hooks: Hook[]; dir: string; error?: string }
/** Copia hooks.json y los scripts a <tmp>/lucas-hooks/<hash>/ al arrancar la corrida: lo que el agente edite después no cuenta. */
export async function fotoHooks(a: Agente): Promise<FotoHooks> {
  const reg = await registro(a);
  const codigos = await Promise.all(reg.hooks.map((h) => readFile(join(dirHooks(a), h.archivo), "utf8").catch(() => undefined)));
  const dir = join(TMP(), hash(JSON.stringify([a.dir, reg, codigos])));
  await mkdir(dir, { recursive: true });
  await Promise.all(reg.hooks.map((h, i) => codigos[i] === undefined ? undefined : escribirSiCambia(join(dir, h.archivo), codigos[i]!)));
  return { ...reg, dir };
}

/** Decide con un hook. Formato Lucas: stdin {herramienta, entrada, agente, cwd} → {permitir, motivo}. Formato codex: el nativo,
 * pasando por RUNNER_CODEX. Falla CERRADO: error, timeout o respuesta rara = no se permite. `dir`: de dónde se corre (la foto). */
export async function ejecutarHook(cwd: string, a: Agente, h: Hook, herramienta: string, entrada: unknown, timeoutMs = TIMEOUT_HOOK, dir = dirHooks(a)): Promise<{ permitir: boolean; motivo?: string }> {
  const script = join(dir, h.archivo);
  if (!dentro(dir, script)) return { permitir: false, motivo: `Hook ${h.nombre}: ruta fuera de la carpeta del agente.` };
  if (h.formato === "codex") {
    const runner = await escribirRunner();
    const r = await correrNode(runner, { hook_event_name: "PreToolUse", tool_name: herramienta, tool_input: entrada, cwd }, { cwd, timeoutMs: timeoutMs + 5000, args: [script] });
    if (r.codigo !== 0 || r.tiempo) return { permitir: false, motivo: `Hook ${h.nombre} falló: bloqueado.` };
    if (!r.salida.trim()) return { permitir: true };
    try { const j = JSON.parse(r.salida); return { permitir: false, motivo: j.hookSpecificOutput?.permissionDecisionReason }; }
    catch { return { permitir: false, motivo: `Hook ${h.nombre} respondió algo raro: bloqueado.` }; }
  }
  const r = await correrNode(script, { herramienta, entrada, agente: a.nombre, cwd }, { cwd, timeoutMs });
  if (r.tiempo) return { permitir: false, motivo: `Hook ${h.nombre} no respondió en ${timeoutMs / 1000} s: bloqueado.` };
  if (r.codigo !== 0) return { permitir: false, motivo: `Hook ${h.nombre} falló (${r.codigo}): bloqueado. ${r.error.slice(-300)}` };
  try {
    const j = JSON.parse(r.salida);
    if (j.permitir === true) return { permitir: true };
    return { permitir: false, motivo: typeof j.motivo === "string" ? j.motivo : `Bloqueado por el hook ${h.nombre}.` };
  } catch { return { permitir: false, motivo: `Hook ${h.nombre} respondió algo que no es JSON: bloqueado.` }; }
}

/** Los hooks que aplican a una herramienta; un regex roto aplica siempre (mejor bloquear de más). */
const aplica = (h: Hook, herramienta: string) => { try { return new RegExp(`^(?:${h.herramientas})$`).test(herramienta); } catch { return true; } };

/** Revisa la protección implícita y todos los hooks que aplican; el primero que niega manda. Sin `foto`, toma una ahora. */
export async function revisarHooks(cwd: string, a: Agente, herramienta: string, entrada: unknown, foto?: FotoHooks) {
  if (ESCRIBEN.test(herramienta) && tocaProtegido(entrada)) return { permitir: false, motivo: NO_TOCAR };
  const f = foto ?? await fotoHooks(a);
  if (f.error) return { permitir: false, motivo: f.error };
  const rs = await Promise.all(f.hooks.filter((h) => aplica(h, herramienta))
    .map(async (h) => ({ h, r: await ejecutarHook(cwd, a, h, herramienta, entrada, TIMEOUT_HOOK, f.dir).catch(() => ({ permitir: false, motivo: `Hook ${h.nombre} falló: bloqueado.` })) })));
  const no = rs.find((x) => !x.r.permitir);
  return no ? { permitir: false, motivo: `Bloqueado por el hook ${no.h.nombre}: ${no.r.motivo ?? ""}`.trim() } : { permitir: true };
}

/** hooks.PreToolUse del SDK para un agente Claude: un callback en el host con la protección implícita y sus scripts (desde la foto). */
export async function hooksClaude(cwd: string, a: Agente): Promise<Partial<Record<HookEvent, HookCallbackMatcher[]>> | undefined> {
  if (!a.dir) return undefined;
  const foto = await fotoHooks(a);
  return { PreToolUse: [{ timeout: 30, onFailure: "block", hooks: [async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const r = await revisarHooks(cwd, a, input.tool_name, input.tool_input, foto);
    return r.permitir ? {} : { hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision: "deny" as const, permissionDecisionReason: r.motivo } };
  }] }] };
}

const SEGURO = /^[\w./|*^$()[\]:-]+$/;  // va dentro de '...' TOML y de "..." de cmd.exe: sin espacios, comillas ni %

/** Para Codex: sus hooks nativos van por -c (sin tocar ~/.codex) y con --dangerously-bypass-hook-trust, porque el código ya lo
 * aprobó el usuario en la tarjeta y no hay forma de confiarlo por agente sin escribir en el config.toml global. Siempre lleva el
 * corredor solo (protección implícita) y corre los scripts desde la foto en tmp. [] solo si el agente no tiene carpeta. */
export async function argsHooksCodex(_cwd: string, a: Agente): Promise<string[]> {
  if (!a.dir) return [];
  const f = await fotoHooks(a), barra = (r: string) => aBarras(r), runner = barra(await escribirRunner());
  const cmd = (...x: string[]) => {
    if (!x.every((s) => SEGURO.test(s))) throw new Error(`La carpeta temporal (${tmpdir()}) tiene espacios, comillas o %: Codex no puede correr los hooks desde ahí. Pon ${varTemp()} en una ruta sin espacios.`);
    return `node ${x.join(" ")}`;
  };
  const grupo = (matcher: string, c: string) => `{matcher='^(?:${matcher})$',hooks=[{type='command',command='${c}',timeout=30}]}`;
  const grupos = f.error ? [grupo(".*", cmd(runner, "--roto"))] : [grupo(".*", cmd(runner)), ...f.hooks.filter((h) => h.formato === "codex").map((h) => {
    if (!SEGURO.test(h.herramientas)) throw new Error(`Hook ${h.nombre}: herramientas con caracteres no permitidos para Codex`);
    return grupo(h.herramientas, cmd(runner, barra(join(f.dir, h.archivo))));
  })];
  return ["--dangerously-bypass-hook-trust", "-c", citar(`hooks.PreToolUse=[${grupos.join(",")}]`)];
}

/** Mueve a <raiz>/archivados/<nombre>-<marca> (nunca borra). */
export async function archivar(ruta: string, raiz: string, nombre: string) {
  await mkdir(join(raiz, "archivados"), { recursive: true });
  const destino = join(raiz, "archivados", `${nombre}-${marca()}-${Date.now() % 100000}`);
  await rename(ruta, destino);
  return destino;
}
