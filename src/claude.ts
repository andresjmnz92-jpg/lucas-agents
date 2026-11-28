// src/claude.ts
import { query, tool, createSdkMcpServer, type EffortLevel, type ModelInfo, type PermissionMode, type SDKUserMessage, type SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parsearFrecuencia, type Agente } from "./agentes";
import { corto } from "./lucas-dir";
import type { Beats, Frecuencia } from "./beats-tipos";
import type { Evento } from "./hilo";
import type { Motor } from "./motor";
import { ejecutableClaude } from "./cuentas";
import { aBarras } from "./plataforma";
import { hooksClaude, servidorTools } from "./extras";
import { t } from "../media/i18n";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HerramientaSdk = SdkMcpToolDefinition<any>;
export type PrefsClaude = { modelo?: string; esfuerzo?: EffortLevel; permisos?: PermissionMode };
/** La regla de modelo al crear un agente (crear_agente, contratar, crear_squad); string = el usuario no eligió. */
export type ModeloAlCrear = (motor: "claude" | "codex", nombre: string, tarea: string, pedido: string | undefined, de: string, signal: AbortSignal) => Promise<{ modelo?: string } | string>;
export type PedirPermiso = (de: string, herramienta: string, detalle: string, signal: AbortSignal) => Promise<boolean>;
/** Lo que se suma al system prompt de Claude Code: rol, idioma (ajuste `lucas.idioma`) y, si no edita, que no edite. */
export const anexoPrompt = (agente: Pick<Agente, "instrucciones" | "permisos">) => [agente.instrucciones, t("prompt.idioma"),
  ...agente.permisos === "editar" ? [] : [t("prompt.solo.lectura")]].join("\n\n");
const describir = (f: Frecuencia) => f.tipo === "manual" ? t("m.fr.manual") : f.tipo === "cada" ? t("fr.cada", { n: f.horas })
  : f.tipo === "diario" ? t("fr.diario", { h: f.hora }) : t("fr.despues", { n: f.de });
const respuesta = (text: string) => ({ content: [{ type: "text" as const, text }] });

/** Herramientas del orquestador para manejar agentes con beat. Crear y correr piden permiso SIEMPRE, en cualquier modo:
 * un agente autónomo gasta cuota sin que nadie mire. */
export function herramientasBeats(beats: Beats, pedirPermiso: PedirPermiso, de: string, signal: AbortSignal, modelos = "", alCrear?: ModeloAlCrear) {
  const intentar = async (f: () => Promise<string>) => { try { return respuesta(await f()); } catch (e) { return respuesta(`Error: ${(e as Error).message}`); } };
  return [
    tool("listar_agentes", t("d.listar_agentes"), {},
      async () => respuesta(JSON.stringify(beats.listar().map((a) => ({ nombre: a.nombre, motor: a.motor, modelo: a.modelo,
        frecuencia: describir(a.config.frecuencia), tarea: a.config.tarea, pausado: a.config.pausado, hoy: a.hoy,
        ultimo: a.ultimo && { estado: a.ultimo.estado, resumen: a.ultimo.resumen } }))))),
    tool("crear_agente", t("d.crear_agente") + t("d.frecuencia") + t("d.elegir") + modelos,
      { nombre: z.string(), motor: z.enum(["claude", "codex"]), modelo: z.string().optional(), rol: z.string(), heartbeat: z.string().describe(t("d.heartbeat")), alma: z.string().optional(),
        frecuencia: z.string(), maxPorDia: z.number().int().min(1) },
      async ({ heartbeat: tarea, ...x }) => intentar(async () => {
        let a = { ...x, tarea };
        corto("rol", a.rol); corto("heartbeat", a.tarea); if (a.alma) corto("alma", a.alma, 300);
        const frecuencia = parsearFrecuencia(a.nombre, a.frecuencia.trim());
        const e = alCrear ? await alCrear(a.motor, a.nombre, a.tarea, a.modelo, de, signal) : { modelo: a.modelo };
        if (typeof e === "string") return e;
        a = { ...a, modelo: e.modelo };
        const detalle = t("m.crear.detalle", { n: a.nombre, mo: `${a.motor === "claude" ? "Claude" : "Codex"}${a.modelo ? " " + a.modelo : ""}`, f: describir(frecuencia), x: a.maxPorDia, h: a.tarea });
        if (!await pedirPermiso(de, "crear_agente", detalle, signal)) return t("m.denegado");
        await beats.crear({ ...a, frecuencia });
        return t("m.agente.creado", { n: a.nombre });
      })),
    tool("pausar_agente", t("d.pausar_agente"), { nombre: z.string(), pausado: z.boolean() },
      async ({ nombre, pausado }) => intentar(async () => { await beats.pausar(nombre, pausado); return t(pausado ? "m.agente.pausado" : "m.agente.reanudado", { n: nombre }); })),
    tool("correr_agente", t("d.correr_agente"), { nombre: z.string(), nota: z.string().optional() },
      async ({ nombre, nota }) => intentar(async () => {
        if (!await pedirPermiso(de, "correr_agente", t("m.correr.detalle", { n: nombre }) + (nota ? t("m.correr.nota", { x: nota }) : ""), signal)) return t("m.denegado");
        await beats.correrYa(nombre, nota);
        const r = beats.listar().find((x) => x.nombre === nombre)?.ultimo;
        return r ? `${r.estado}: ${r.resumen}` : t("m.correr.sinresultado");
      })),
  ];
}

const SOLO_LECTURA = ["Read", "Grep", "Glob", "Bash(git diff:*)", "Bash(git status:*)", "Bash(git log:*)"];

export class SesionClaude {
  private sessionId?: string;
  constructor(private o: { agente: Agente; cwd: string; emitir: (e: Evento) => void;
    pedirPermiso: PedirPermiso; motor?: Motor; env?: () => Promise<Record<string, string>>;
    prefs?: () => PrefsClaude; beats?: Beats; modelos?: () => Promise<string>; despertar?: (agente: string, nota: string) => Promise<string>; alCrear?: ModeloAlCrear;
    extras?: (signal: AbortSignal) => HerramientaSdk[] }) {}

  async enviar(texto: string, signal: AbortSignal, imagenes: string[] = [], modelo?: string): Promise<string> {
    const { agente, motor, beats, despertar } = this.o;
    const abort = new AbortController();
    if (signal.aborted) throw new Error(t("s.parado"));
    signal.addEventListener("abort", () => abort.abort(), { once: true, signal: abort.signal });
    const modelos = await this.o.modelos?.() ?? "";
    const herramientas = [
      ...motor ? [tool("pedir_a", t("d.pedir_a") + t("d.elegir") + t("d.razonamiento") + modelos,
        { agente: z.string(), tarea: z.string(), modelo: z.string().optional(), razonamiento: z.string().optional() },
        async ({ agente: nombre, tarea, modelo, razonamiento }) => ({ content: [{ type: "text" as const,
          text: await motor.pedirA(nombre, tarea, agente.nombre, abort.signal, { modelo, razonamiento }) }] }))] : [],
      ...beats ? herramientasBeats(beats, this.o.pedirPermiso, agente.nombre, abort.signal, modelos, this.o.alCrear) : [],
      ...despertar ? [tool("despertar", t("d.despertar"),
        { agente: z.string(), nota: z.string() }, async ({ agente: a, nota }) => respuesta(await despertar(a, nota)))] : [],
      ...this.o.extras?.(abort.signal) ?? [],
    ];
    const tools = agente.dir ? await servidorTools(this.o.cwd, agente) : undefined;
    const mcpServers = herramientas.length || tools ? { ...herramientas.length ? { equipo: createSdkMcpServer({ name: "equipo", version: "1.0.0", tools: herramientas }) } : {},
      ...tools ? { tools: tools.servidor } : {} } : undefined;
    const hooks = agente.dir ? await hooksClaude(this.o.cwd, agente) : undefined;

    const bloques = await Promise.all(imagenes.map(async (r) => ({ type: "image" as const, source: { type: "base64" as const,
      media_type: `image/${r.split(".").pop()!.toLowerCase().replace("jpg", "jpeg")}` as "image/png", data: (await readFile(r)).toString("base64") } })));
    const prompt = imagenes.length ? (async function* () {
      yield { type: "user" as const, parent_tool_use_id: null, message: { role: "user" as const, content: [...bloques, { type: "text" as const, text: texto }] } };
    })() : texto;

    // Usa el Claude Code ya instalado (npm i -g @anthropic-ai/claude-code): el .vsix no lleva el binario del SDK (385 MB).
    const ejecutable = await ejecutableClaude();
    const env = await this.o.env?.();
    const p = this.o.prefs?.() ?? {};
    let final = "", hayTexto = false;
    const textos: string[] = [];  // el result del SDK trae solo el último bloque de texto
    const q = query({ prompt, options: {
      // Igual que la extensión oficial: settings, MCP, skills y CLAUDE.md del usuario y del proyecto.
      cwd: this.o.cwd, settingSources: ["user", "project", "local"], pathToClaudeCodeExecutable: ejecutable, env,
      resume: this.sessionId, abortController: abort, includePartialMessages: true,
      model: modelo || p.modelo || agente.modelo, effort: p.esfuerzo, mcpServers, hooks,
      // Los demás agentes van en frío: sin hooks del usuario ni su CLAUDE.md personal; conservan MCP, skills y el CLAUDE.md del proyecto.
      ...agente.orquestador ? {} : { settings: { disableAllHooks: true, claudeMdExcludes: [aBarras(join(homedir(), ".claude", "CLAUDE.md"))] } },
      systemPrompt: { type: "preset", preset: "claude_code", append: anexoPrompt(agente) },
      permissionMode: p.permisos ?? "default", allowDangerouslySkipPermissions: p.permisos === "bypassPermissions",
      allowedTools: [...SOLO_LECTURA, ...herramientas.map((h) => `mcp__equipo__${h.name}`), ...tools?.nombres ?? []],
      canUseTool: async (herramienta, input, { signal }) =>
        (await this.o.pedirPermiso(agente.nombre, herramienta, JSON.stringify(input).slice(0, 400), signal))
          ? { behavior: "allow", updatedInput: input }
          : { behavior: "deny", message: t("m.denegado") },
    } });
    for await (const m of q) {
      if (m.type === "system" && m.subtype === "init") this.sessionId = m.session_id;
      // Varios bloques de texto en un turno (entre herramientas) van como párrafos aparte, no pegados.
      if (m.type === "stream_event" && m.event.type === "content_block_start" && m.event.content_block.type === "text" && hayTexto)
        this.o.emitir({ t: "delta", de: agente.nombre, texto: "\n\n", ts: Date.now() });
      if (m.type === "stream_event" && m.event.type === "content_block_delta" && m.event.delta.type === "text_delta") {
        hayTexto = true;
        this.o.emitir({ t: "delta", de: agente.nombre, texto: m.event.delta.text, ts: Date.now() });
      }
      if (m.type === "assistant") for (const b of m.message.content) {
        if (b.type === "text" && !m.parent_tool_use_id) textos.push(b.text);
        if (b.type === "tool_use" && b.name !== "mcp__equipo__pedir_a" && b.name !== "ToolSearch")
          this.o.emitir({ t: "herramienta", de: agente.nombre, nombre: b.name, detalle: JSON.stringify(b.input).slice(0, 200), ts: Date.now() });
      }
      if (m.type === "result") final = m.subtype === "success" ? textos.join("\n\n") || m.result : `Error: ${m.subtype}`;
    }
    abort.abort();  // suelta el listener de signal
    return final;
  }
}

/** Título corto para un hilo: una sola vuelta con haiku, sin herramientas ni sesión guardada. */
export async function tituloClaude(texto: string, env?: Record<string, string>): Promise<string> {
  let r = "";
  for await (const m of query({ prompt: `<mensaje>
${texto.slice(0, 2000)}
</mensaje>`,
    options: { model: "haiku", maxTurns: 1, tools: [], settingSources: [], persistSession: false, pathToClaudeCodeExecutable: await ejecutableClaude(), env,
      systemPrompt: t("prompt.titulo") } }))
    if (m.type === "result" && m.subtype === "success") r = m.result;
  r = r.trim().replace(/^["'#*\s]+|["'.*\s]+$/g, "");
  return r.split(/\s+/).length <= 8 ? r : "";  // si contestó en vez de titular, Sesion usa las primeras palabras
}

/** Resume un rol o un heartbeat largo: una sola vuelta con haiku, como el título. */
export async function resumirClaude(texto: string, tipo: "rol" | "heartbeat", env?: Record<string, string>): Promise<string> {
  let r = "";
  for await (const m of query({ prompt: `<texto>
${texto}
</texto>`,
    options: { model: "haiku", maxTurns: 1, tools: [], settingSources: [], persistSession: false, pathToClaudeCodeExecutable: await ejecutableClaude(), env,
      systemPrompt: tipo === "rol"
        ? t("prompt.resumen.rol")
        : t("prompt.resumen.hb") } }))
    if (m.type === "result" && m.subtype === "success") r = m.result;
  return r;
}

/** Modelos y comandos reales sin gastar un turno: abre la sesión con un prompt que no emite nada, lee la inicialización y cierra. */
export async function catalogoClaude(cwd: string, env?: Record<string, string>): Promise<{ modelos: ModelInfo[]; comandos: { nombre: string; descripcion: string }[] }> {
  const abort = new AbortController();
  const q = query({ prompt: (async function* (): AsyncGenerator<SDKUserMessage> { await new Promise((r) => abort.signal.addEventListener("abort", r)); })(),
    options: { cwd, settingSources: ["user", "project", "local"], pathToClaudeCodeExecutable: await ejecutableClaude(), env, abortController: abort } });
  try {
    const i = await q.initializationResult();
    return { modelos: i.models, comandos: i.commands.map((c) => ({ nombre: c.name, descripcion: c.description })) };
  } finally { abort.abort(); q.close(); }
}
