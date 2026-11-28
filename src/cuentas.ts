// src/cuentas.ts — cómo se autentica cada motor: API key (por env, nunca a disco) o el login del CLI instalado
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, win32 } from "node:path";
import { buscador, esWindows, rutasClaudeUnix, shellCodex } from "./plataforma";
import { t } from "../media/i18n";

export type Modo = "apikey" | "suscripcion";
export type MotorId = "claude" | "codex";
// Codex: CODEX_API_KEY es la variable documentada para `codex exec` (developers.openai.com/codex/noninteractive).
const VAR_KEY: Record<MotorId, string[]> = { claude: ["ANTHROPIC_API_KEY"], codex: ["CODEX_API_KEY", "OPENAI_API_KEY"] };
export const INSTALAR = (motor: MotorId) => t(motor === "claude" ? "cuenta.instalar.claude" : "cuenta.instalar.codex");

/** Env del proceso del motor: con API key la pone; en suscripción quita las keys para que use el login del CLI. */
export function envMotor(motor: MotorId, modo: Modo, key: string | undefined, base: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && !VAR_KEY[motor].includes(k)) env[k] = v;
  if (modo === "apikey" && key) env[VAR_KEY[motor][0]] = key;
  return env;
}

/** Elige el ejecutable de Claude a partir de la salida de `where`/`which`. En Windows prefiere el claude.exe real al .cmd de npm. */
export function rutaClaude(salida: string, windows: boolean): string | undefined {
  const lineas = salida.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!windows) return lineas[0];
  const exe = lineas.find((l) => /\.exe$/i.test(l));
  if (exe) return exe;
  const cmd = lineas.find((l) => /\.cmd$/i.test(l));
  return cmd && win32.join(win32.dirname(cmd), "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
}

const correr = (cmd: string, args: string[], env?: NodeJS.ProcessEnv) => new Promise<{ ok: boolean; salida: string }>((r) =>
  execFile(cmd, args, { shell: cmd === "codex" && shellCodex(), env, timeout: 20000 }, (err, out, errOut) => r({ ok: !err, salida: `${out}${errOut}` })));

export async function enPath(nombre: MotorId): Promise<string | undefined> {
  const r = await correr(buscador(), [nombre]);
  return r.ok ? r.salida : undefined;
}

let claude: string | undefined;
export async function ejecutableClaude(): Promise<string> {
  if (claude && existsSync(claude)) return claude;
  const salida = await enPath("claude");
  const ruta = (salida && rutaClaude(salida, esWindows())) || (esWindows() ? undefined : rutasClaudeUnix(homedir(), process.env).find(existsSync));
  if (!ruta || !existsSync(ruta)) throw new Error(INSTALAR("claude"));
  return (claude = ruta);
}

/** Comprueba el login propio del CLI (sin keys en el env). */
export async function comprobarSuscripcion(motor: MotorId): Promise<{ ok: boolean; texto: string; cuenta?: string }> {
  const env = envMotor(motor, "suscripcion", undefined, process.env);
  if (motor === "codex") {
    const r = await correr("codex", ["login", "status"], env);
    return { ok: r.ok, texto: textoLoginCodex(r) };
  }
  const r = await correr(await ejecutableClaude(), ["auth", "status"], env);
  let ok = false, cuenta: string | undefined;
  try { const j = JSON.parse(r.salida); ok = r.ok && j.loggedIn === true; if (ok && typeof j.email === "string") cuenta = j.email; } catch { /* salida no JSON: sin sesión */ }
  return { ok, texto: t(ok ? "cuenta.sesion.claude" : "cuenta.nosesion.claude"), cuenta };
}

/** Texto de `codex login status`: si Codex no está instalado o no responde, lo dice claro. */
export function textoLoginCodex(r: { ok: boolean; salida: string }): string {
  const ultima = r.salida.trim().split(/\r?\n/).pop()?.trim();
  if (r.ok) return ultima || t("cuenta.sesion.codex");
  if (/not recognized|no se reconoce|not found|ENOENT/i.test(r.salida)) return INSTALAR("codex");
  return t("cuenta.nosesion.codex", { x: ultima ? ` (${ultima.slice(0, 120)})` : "" });
}

/** Modelos visibles que el Codex instalado conoce (su caché en CODEX_HOME o ~/.codex), con nombre y niveles; [] si no está o está dañada. */
export async function modelosCodex(env: NodeJS.ProcessEnv = process.env): Promise<{ slug: string; nombre: string; niveles: string[] }[]> {
  const t = await readFile(join(env.CODEX_HOME || join(homedir(), ".codex"), "models_cache.json"), "utf8").catch(() => "{}");
  let ms: unknown;
  try { ms = JSON.parse(t)?.models; } catch { return []; }
  if (!Array.isArray(ms)) return [];
  return ms.filter((m) => m && typeof m === "object" && typeof m.slug === "string" && m.visibility !== "hide" && /^[\w.-]+$/.test(m.slug))
    .map((m) => ({ slug: m.slug, nombre: typeof m.display_name === "string" ? m.display_name : m.slug,
      niveles: (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : []).map((n: { effort?: unknown }) => n?.effort).filter((n: unknown): n is string => typeof n === "string") }));
}
