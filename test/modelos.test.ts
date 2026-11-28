// test/modelos.test.ts
import { it, expect, vi, beforeEach } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { modeloPara, buscarModelo, categoria, type Modelo } from "../src/modelos";
import { argsCodex } from "../src/codex";
import type { Prefs } from "../src/sesion";

const llamadas = vi.hoisted(() => ({ codex: [] as any[], claude: [] as any[] }));
vi.mock("../src/codex", async (orig) => ({ ...await orig<typeof import("../src/codex")>(),
  correrCodex: async (o: any) => { llamadas.codex.push(o); return { threadId: "t", texto: "ok" }; } }));
vi.mock("../src/claude", async (orig) => ({ ...await orig<typeof import("../src/claude")>(),
  SesionClaude: class { enviar(_t: string, _s: AbortSignal, _i: string[], modelo?: string) { llamadas.claude.push(modelo); return Promise.resolve("ok"); } } }));
const { Sesion } = await import("../src/sesion");

const CLAUDE: Modelo[] = [{ value: "opus", nombre: "Opus 5.5" }, { value: "claude-fable-5-2[1m]", nombre: "Fable 5.2" },
  { value: "sonnet", nombre: "Sonnet 5.5" }, { value: "haiku", nombre: "Haiku 5.5" }];
const CODEX: Modelo[] = [{ value: "gpt-6.2-astra", nombre: "GPT-6.2-Astra", niveles: ["low", "high"] },
  { value: "gpt-6-luna", nombre: "GPT-6-Luna", niveles: ["low", "medium"] }];
beforeEach(() => { llamadas.codex = []; llamadas.claude = []; });

it("mapea la categoría al modelo de cada motor", () => {
  expect(["rapido", "normal", "profundo"].map((c) => modeloPara(c as never, "claude", CLAUDE)?.nombre)).toEqual(["Haiku 5.5", "Sonnet 5.5", "Opus 5.5"]);
  expect(["rapido", "normal", "profundo"].map((c) => modeloPara(c as never, "codex", CODEX)?.value)).toEqual(["gpt-6-luna", undefined, "gpt-6.2-astra"]);
  expect([categoria("Rápido."), categoria("profundo"), categoria("no sé")]).toEqual(["rapido", "profundo", "normal"]);
});

it("valida que el modelo exista", () => {
  expect(buscarModelo("Opus 5.5", CLAUDE)?.value).toBe("opus");
  expect(buscarModelo("gpt-6-luna", CODEX)?.nombre).toBe("GPT-6-Luna");
  expect(buscarModelo("gpt-9-inventado", CODEX)).toBeUndefined();
});

async function sesion(prefs: Prefs, preguntar?: (...a: any[]) => Promise<string | undefined>) {
  const cwd = await mkdtemp(join(tmpdir(), "modelos-"));
  const eventos: any[] = [];
  const s = await Sesion.crear({ cwd, plantillas: join(__dirname, "..", "plantillas"), tope: 5, emitir: (e) => eventos.push(e),
    pedirPermiso: async () => true, orquestar: async () => "", prefs: () => prefs, preguntarModelo: preguntar,
    modelos: async (m) => m === "claude" ? CLAUDE : CODEX });
  const pedir = (agente: string, pedido: object) => (s as any).motor.pedirA(agente, "renombra x", "claude", new AbortController().signal, pedido);
  return { pedir, eventos };
}

it("Lucas decide: modelo y razonamiento llegan de pedir_a a argsCodex y a SesionClaude, y la tarjeta lo muestra", async () => {
  const { pedir, eventos } = await sesion({ eleccion: "lucas", codexModelo: "gpt-6.2-astra" });
  await pedir("codex", { modelo: "gpt-6-luna", razonamiento: "low" });
  expect(argsCodex(llamadas.codex[0])).toEqual(expect.arrayContaining(["-m", "gpt-6-luna", "-c", "model_reasoning_effort=low"]));
  expect(eventos.find((e) => e.para === "codex").modelo).toBe("GPT-6-Luna · razonamiento bajo");
  await pedir("revisor", { modelo: "haiku" });
  expect(llamadas.claude).toEqual(["haiku"]);
});

it("modelo inexistente o razonamiento no soportado: usa el del agente", async () => {
  const { pedir } = await sesion({ codexModelo: "gpt-6.2-astra" });
  await pedir("codex", { modelo: "gpt-9-inventado", razonamiento: "high" });
  expect(llamadas.codex[0]).toMatchObject({ modelo: "gpt-6.2-astra", esfuerzo: undefined });
  await pedir("codex", { modelo: "gpt-6-luna", razonamiento: "ultra" });
  expect(llamadas.codex[1]).toMatchObject({ modelo: "gpt-6-luna", esfuerzo: undefined });
});

it("Fijo ignora la elección de Lucas", async () => {
  const { pedir, eventos } = await sesion({ eleccion: "fijo", codexModelo: "gpt-6.2-astra", codexEsfuerzo: "high" });
  await pedir("codex", { modelo: "gpt-6-luna", razonamiento: "low" });
  expect(llamadas.codex[0]).toMatchObject({ modelo: "gpt-6.2-astra", esfuerzo: "high" });
  expect(eventos.find((e) => e.para === "codex").modelo).toBeUndefined();
});

it("Preguntarme: usa lo que elige el usuario; sin respuesta se cancela", async () => {
  const preguntar = vi.fn(async () => "gpt-6.2-astra");
  const { pedir } = await sesion({ eleccion: "preguntar" }, preguntar);
  await pedir("codex", { modelo: "gpt-6-luna" });
  expect(preguntar).toHaveBeenCalledWith("claude", "codex", "renombra x", "gpt-6-luna", CODEX, expect.anything());
  expect(llamadas.codex[0].modelo).toBe("gpt-6.2-astra");
  preguntar.mockResolvedValueOnce(undefined as never);
  expect(await pedir("codex", {})).toMatch(/cancelada/);
  expect(llamadas.codex).toHaveLength(1);
});

it("Lucas decide el modelo del orquestador por turno, salvo que el chip lo fije", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "modelos-"));
  let prefs: Prefs = {}; const usados: (string | undefined)[] = [], eventos: any[] = [];
  const s = await Sesion.crear({ cwd, plantillas: join(__dirname, "..", "plantillas"), tope: 5, emitir: (e) => eventos.push(e), pedirPermiso: async () => true,
    titular: async () => "t", orquestar: async (_t, _s, _i, modelo) => { usados.push(modelo); return ""; }, prefs: () => prefs,
    clasificar: async () => "rapido", modelos: async () => CLAUDE });
  await s.turno("formatea esto", []);
  prefs = { modelo: "opus" }; await s.turno("otra", []);
  prefs = { eleccion: "preguntar" }; await s.turno("otra", []);
  expect(usados).toEqual(["haiku", undefined, undefined]);
  expect(eventos.filter((e) => e.t === "modelo")).toEqual([expect.objectContaining({ modelo: "Haiku 5.5", categoria: "rapido" })]);
});
