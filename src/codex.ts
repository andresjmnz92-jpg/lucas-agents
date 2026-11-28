// src/codex.ts
import { spawn } from "node:child_process";
import { enPath, INSTALAR } from "./cuentas";
import { citar, grupoPropio, matarArbol, shellCodex } from "./plataforma";

export interface ResultadoCodex { threadId: string; texto: string }
export type Sandbox = "read-only" | "workspace-write" | "danger-full-access";
export const ESFUERZOS_CODEX = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
type OnEvento = (tipo: "mensaje" | "comando", texto: string) => void;

/** `extra`: args ya armados (hooks del agente, ver extras.ts). */
export function argsCodex(o: { tarea: string; sandbox: Sandbox; threadId?: string; imagenes?: string[]; modelo?: string; esfuerzo?: string; extra?: string[] }): string[] {
  if (o.modelo && !/^[\w.-]+$/.test(o.modelo)) throw new Error(`Modelo de codex no válido: ${o.modelo}`);
  if (o.esfuerzo && !ESFUERZOS_CODEX.includes(o.esfuerzo)) throw new Error(`Razonamiento de codex no válido: ${o.esfuerzo}`);
  if (o.threadId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(o.threadId)) throw new Error(`Hilo de codex no válido: ${o.threadId}`);
  const imagenes = (o.imagenes ?? []).flatMap((r) => {
    if (/["%]/.test(r)) throw new Error(`Ruta de imagen con comillas o %, no se puede pasar a codex: ${r}`);
    return ["-i", citar(r)];
  });
  if (imagenes.length) imagenes.push("--");  // -i acepta varios valores: sin "--" se tragaría el "-" de stdin
  const base = ["exec", "--json", "--skip-git-repo-check", "-s", o.sandbox, ...(o.modelo ? ["-m", o.modelo] : []),
    ...(o.esfuerzo ? ["-c", `model_reasoning_effort=${o.esfuerzo}`] : []), ...o.extra ?? []];
  // La tarea va por stdin ("-"), nunca en la línea de comandos: en Windows (shell:true) se podría inyectar comandos.
  return o.threadId ? [...base, "resume", o.threadId, ...imagenes, "-"] : [...base, ...imagenes, "-"];
}

export function procesarLinea(linea: string, estado: { threadId?: string; texto: string }, onEvento: OnEvento) {
  if (!linea.startsWith("{")) return;
  let e;
  try { e = JSON.parse(linea); } catch { return; }
  if (e.type === "thread.started") estado.threadId = e.thread_id;
  if (e.type === "item.completed" && e.item?.type === "agent_message") {
    estado.texto = e.item.text; onEvento("mensaje", e.item.text);
  }
  if (e.type === "item.completed" && e.item?.type === "command_execution") onEvento("comando", e.item.command);
}

export function correrCodex(o: { cwd: string; tarea: string; sandbox: Sandbox; threadId?: string; imagenes?: string[]; modelo?: string; esfuerzo?: string; extra?: string[];
  signal: AbortSignal; onEvento: OnEvento; env?: Record<string, string> }): Promise<ResultadoCodex> {
  return new Promise((resolve, reject) => {
    if (o.signal.aborted) return reject(new Error("parado"));
    const p = spawn("codex", argsCodex(o), { cwd: o.cwd, env: o.env, shell: shellCodex(), detached: grupoPropio(), stdio: ["pipe", "pipe", "pipe"] });
    // Matar solo el hijo dejaría vivo a codex (bajo cmd.exe en Windows, o sus subprocesos en unix): se baja el árbol entero.
    const matar = () => matarArbol(p);
    o.signal.addEventListener("abort", matar, { once: true });
    p.stdin.on("error", () => {});  // si codex sale sin leer la tarea, el close ya informa
    p.stdin.end(o.tarea);
    p.stdout.setEncoding("utf8");
    const estado: { threadId?: string; texto: string } = { texto: "" };
    let resto = "", err = "";
    p.stdout.on("data", (d) => {
      const lineas = (resto + d).split("\n"); resto = lineas.pop() ?? "";
      for (const l of lineas) procesarLinea(l.trim(), estado, o.onEvento);
    });
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", async (code) => {
      o.signal.removeEventListener("abort", matar);
      if (o.signal.aborted) return reject(new Error("parado"));
      if (resto) procesarLinea(resto.trim(), estado, o.onEvento);
      if (code !== 0 && !(await enPath("codex"))) reject(new Error(INSTALAR.codex));
      else if (code !== 0 || !estado.threadId) reject(new Error(`codex salió con ${code}: ${err.slice(-500)}`));
      else resolve({ threadId: estado.threadId, texto: estado.texto });
    });
  });
}
