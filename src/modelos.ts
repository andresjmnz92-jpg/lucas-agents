// src/modelos.ts — qué modelo usa cada agente según la tarea ("Lucas decide", "Preguntarme" o "Fijo")
import { query } from "@anthropic-ai/claude-agent-sdk";
import { ejecutableClaude } from "./cuentas";

export type Eleccion = "lucas" | "preguntar" | "fijo";
export type Categoria = "rapido" | "normal" | "profundo";
/** Un modelo real: del catálogo de Claude (value = "haiku", "opus"…) o de models_cache de Codex (value = slug). */
export interface Modelo { value: string; nombre: string; niveles?: string[] }

/** Si el catálogo de Claude aún no llegó: sus alias, que el CLI siempre acepta. */
export const ALIAS_CLAUDE: Modelo[] = [{ value: "haiku", nombre: "Haiku" }, { value: "sonnet", nombre: "Sonnet" }, { value: "opus", nombre: "Opus" }];
export const NIVEL: Record<string, string> = { minimal: "mínimo", low: "bajo", medium: "medio", high: "alto", xhigh: "muy alto", max: "máximo", ultra: "ultra" };

/** rapido → Haiku / GPT Luna, normal → Sonnet / GPT por defecto (undefined), profundo → Opus / GPT Astra. */
export function modeloPara(cat: Categoria, motor: "claude" | "codex", lista: Modelo[]): Modelo | undefined {
  const clave = motor === "claude" ? { rapido: "haiku", normal: "sonnet", profundo: "opus" }[cat] : { rapido: "luna", normal: "", profundo: "astra" }[cat];
  return clave ? lista.find((m) => m.value.toLowerCase().includes(clave)) : undefined;
}

/** El modelo pedido si existe en la lista (por id o por nombre); si no, undefined y se usa el del agente. */
export function buscarModelo(pedido: string | undefined, lista: Modelo[]): Modelo | undefined {
  const p = pedido?.trim().toLowerCase();
  return p ? lista.find((m) => m.value.toLowerCase() === p || m.nombre.toLowerCase() === p) : undefined;
}

export const categoria = (r: string): Categoria =>
  (r.toLowerCase().replace("á", "a").match(/rapido|normal|profundo/)?.[0] as Categoria | undefined) ?? "normal";

/** Una vuelta con haiku, sin herramientas ni sesión, como el título automático. */
export async function clasificarClaude(texto: string, env?: Record<string, string>): Promise<Categoria> {
  let r = "";
  for await (const m of query({ prompt: `<tarea>
${texto.slice(0, 2000)}
</tarea>`,
    options: { model: "haiku", maxTurns: 1, tools: [], settingSources: [], persistSession: false, pathToClaudeCodeExecutable: await ejecutableClaude(), env,
      systemPrompt: "Clasificas tareas, no las cumples. Te dan una tarea entre <tarea>. Responde una sola palabra: rapido (rutina: saludar, formatear, renombrar, resumir corto, buscar, preguntas simples), normal (implementar o cambiar código de forma corriente) o profundo (arquitectura, depuración difícil, revisión crítica, seguridad)." } }))
    if (m.type === "result" && m.subtype === "success") r = m.result;
  return categoria(r);
}
