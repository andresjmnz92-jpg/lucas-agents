// test/i18n-resto.test.ts — sesión, motor, agentes, codex, extras, CLI y descripciones de herramientas salen en el idioma del ajuste
import { it, expect, afterEach } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ponerIdioma } from "../media/i18n";
import { Motor } from "../src/motor";
import { parsearAgente, parsearFrecuencia, validarEquipo } from "../src/agentes";
import { argsCodex } from "../src/codex";
import { imagenesPermitidas, resolverModelo } from "../src/sesion";
import { NIVEL } from "../src/modelos";
import { lineasCodex, correrNode, runnerCodex } from "../src/extras";
import { pintar } from "../src/pintar";
import { SIN_HERRAMIENTA_PEGAR } from "../src/plataforma";
import { herramientasBeats } from "../src/claude";
import { herramientasLucas } from "../src/herramientas-lucas";
import { herramientasEquipos, herramientasManager } from "../src/equipos";
import { Remoto } from "../src/remoto";
import { rechazar } from "../src/cambios";
import type { Agente } from "../src/agentes";

afterEach(() => ponerIdioma("es"));
const a = (nombre: string, extra: Partial<Agente> = {}): Agente => ({ nombre, motor: "codex", permisos: "solo-lectura", orquestador: false, instrucciones: "x", ...extra });
const signal = new AbortController().signal;

it("el motor responde sus errores en el idioma elegido", async () => {
  const eventos: string[] = [];
  const motor = new Motor({ agentes: [a("gpt")], tope: 1, emitir: (e) => { if (e.t === "error") eventos.push(e.texto); },
    ejecutor: async (ag) => { if (ag.nombre === "gpt") throw new Error("boom"); return "ok"; } });
  ponerIdioma("en");
  expect(await motor.pedirA("nadie", "t", "claude", signal)).toBe('Error: the agent "nadie" does not exist. Available: gpt');
  expect(await motor.pedirA("gpt", "t", "claude", signal)).toBe("Error from gpt: boom");
  expect(await motor.pedirA("gpt", "t", "claude", signal)).toBe("Error: the limit of 1 rounds was reached. Stop and ask the user whether to continue.");
  motor.nuevoTurno();
  ponerIdioma("pt");
  expect(await motor.pedirA("gpt", "t", "claude", signal)).toBe("Erro de gpt: boom");
  expect(eventos).toEqual(["Error from gpt: boom", "Erro de gpt: boom"]);
});

it("agentes, codex y modelos: errores y niveles en inglés y portugués", () => {
  ponerIdioma("en");
  expect(() => parsearAgente("x", "sin cabecera")).toThrow("x: the --- ... --- header is missing");
  expect(() => parsearFrecuencia("x", "a veces")).toThrow(/^x: beat must be manual/);
  expect(() => validarEquipo([])).toThrow("There must be exactly one orchestrator (there are 0)");
  expect(() => argsCodex({ tarea: "t", sandbox: "read-only", modelo: "a b" })).toThrow("Invalid codex model: a b");
  expect(NIVEL("xhigh")).toBe("very high");
  expect(NIVEL("raro")).toBe("raro");
  ponerIdioma("pt");
  expect(() => argsCodex({ tarea: "t", sandbox: "read-only", esfuerzo: "x" })).toThrow("Raciocínio do codex inválido: x");
  expect(NIVEL("xhigh")).toBe("muito alto");
  ponerIdioma("es");
  expect(NIVEL("xhigh")).toBe("muy alto");
});

it("avisos de imágenes y 'el usuario no eligió modelo' por t()", async () => {
  ponerIdioma("en");
  expect(imagenesPermitidas([{ tipo: "image/bmp", datos: "" }, { tipo: "", datos: "" }]).avisos)
    .toEqual(["Image image/bmp not allowed (only png, jpg, gif or webp).", "Image no type not allowed (only png, jpg, gif or webp)."]);
  const r = resolverModelo({ prefs: () => ({ eleccion: "preguntar" }), modelos: async () => [{ value: "haiku", nombre: "Haiku" }], preguntarModelo: async () => undefined });
  expect(await r(a("gpt", { motor: "claude" }), "t", {}, "claude", signal)).toBe("The user did not pick a model: delegation canceled.");
  ponerIdioma("pt");
  expect(imagenesPermitidas([{ tipo: "image/bmp", datos: "" }]).avisos).toEqual(["Imagem image/bmp não permitida (só png, jpg, gif ou webp)."]);
});

it("extras: línea de herramientas para Codex y corredor de hooks en el idioma elegido", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "i18n-extras-"));
  const dir = join(cwd, ".lucas", "lucas", "gpt");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(dir, "tools", "contar"), { recursive: true });
  await writeFile(join(dir, "tools", "contar", "tool.json"), JSON.stringify({ descripcion: "Cuenta.", entrada: { type: "object" } }));
  const ag = a("gpt", { dir });
  expect(await lineasCodex(cwd, ag)).toMatch(/^\n\nTus herramientas \(código local;.*\n- contar: Cuenta\. Entrada: \{"type":"object"\}\. Correr: `/s);
  ponerIdioma("en");
  expect(await lineasCodex(cwd, ag)).toMatch(/^\n\nYour tools \(local code;.*\n- contar: Cuenta\. Input: \{"type":"object"\}\. Run: `/s);
  await writeFile(join(cwd, "r.mjs"), runnerCodex());
  const x = await correrNode(join(cwd, "r.mjs"), { tool_name: "Bash", tool_input: { command: "ls" } }, { cwd, timeoutMs: 15000, args: ["--roto"] });
  expect(x.salida).toContain("This agent's hooks.json is damaged: everything is blocked until it is fixed.");
  ponerIdioma("pt");
  await writeFile(join(cwd, "r.mjs"), runnerCodex());
  const y = await correrNode(join(cwd, "r.mjs"), { tool_name: "Bash", tool_input: { command: "ls" } }, { cwd, timeoutMs: 15000, args: ["--roto"] });
  expect(y.salida).toContain("O hooks.json deste agente está danificado");
  ponerIdioma("en");
  await writeFile(join(cwd, "h.mjs"), "process.exit(3)");
  const z = await correrNode(join(cwd, "r.mjs"), { tool_name: "Bash", tool_input: { command: "ls" } }, { cwd, timeoutMs: 15000, args: [join(cwd, "h.mjs")] });
  expect(z.salida).toMatch(/Erro|Hook failed|falhou/);
});

it("CLI y plataforma: mensajes por t()", async () => {
  ponerIdioma("en");
  expect(pintar({ t: "cambios", archivos: ["a.ts", "b.ts"], ts: 0 }, {})).toBe("Changed files: a.ts, b.ts  (/diff to see them, /rechazar <file> to undo)\n");
  expect(SIN_HERRAMIENTA_PEGAR("linux")).toMatch(/^I couldn't find a way to read the clipboard \(install wl-clipboard or xclip\)\./);
  ponerIdioma("pt");
  expect(pintar({ t: "cambios", archivos: ["a.ts"], ts: 0 }, {})).toBe("Arquivos alterados: a.ts  (/diff para vê-los, /rechazar <arquivo> para desfazer)\n");
  await expect(rechazar(tmpdir(), "nada.txt")).rejects.toThrow();
});

it("las descripciones de las herramientas que lee el modelo salen en el idioma elegido", () => {
  const pedir = async () => true;
  const desc = (ts: { name: string; description: string }[], n: string) => ts.find((x) => x.name === n)!.description;
  const beats = herramientasBeats({} as never, pedir, "claude", signal);
  const lucas = herramientasLucas({ cwd: tmpdir(), de: "claude", pedirPermiso: pedir, signal });
  const squad = herramientasEquipos({ cwd: tmpdir(), beats: {} as never, pedirPermiso: pedir, de: "claude", signal });
  const manager = herramientasManager({ cwd: tmpdir(), beats: {} as never, manager: a("m", { equipo: "e", motor: "claude" }), pedirPermiso: pedir, signal,
    asignar: async () => "", informar: () => {} });
  expect(desc(beats, "pausar_agente")).toBe("Pausa o reanuda los beats de un agente.");
  expect(desc(lucas, "crear_hook")).toMatch(/^Si un agente se equivoca.*Hook = código que bloquea/s);
  ponerIdioma("en");
  const beatsEn = herramientasBeats({} as never, pedir, "claude", signal);
  expect(desc(beatsEn, "pausar_agente")).toBe("Pauses or resumes the beats of an agent.");
  expect(desc(beatsEn, "crear_agente")).toMatch(/^Creates a loose agent with a beat/);
  expect(desc(herramientasLucas({ cwd: tmpdir(), de: "claude", pedirPermiso: pedir, signal }), "crear_hook"))
    .toMatch(/^If an agent gets it wrong.*Hook = code that blocks a harmful action.*new RegExp\(".*", "i"\)/s);
  expect(desc(herramientasEquipos({ cwd: tmpdir(), beats: {} as never, pedirPermiso: pedir, de: "claude", signal }), "crear_squad")).toMatch(/^Hires a Manager with a mission/);
  ponerIdioma("pt");
  expect(desc(herramientasLucas({ cwd: tmpdir(), de: "claude", pedirPermiso: pedir, signal }), "listar_hooks")).toBe("Lista os hooks de um agente.");
  expect(desc(herramientasManager({ cwd: tmpdir(), beats: {} as never, manager: a("m", { equipo: "e", motor: "claude" }), pedirPermiso: pedir, signal,
    asignar: async () => "", informar: () => {} }), "informar")).toBe("Deixa um relatório para o usuário no Inbox do squad.");
  expect(squad.length).toBeGreaterThan(0);
  expect(manager.length).toBeGreaterThan(0);
});

it("la página de login de remoto usa el idioma en texto y en lang", async () => {
  const r = new Remoto({ puerto: 0, raiz: process.cwd(), recibir: () => {}, alConectar: async () => [] });
  const puerto = await r.iniciar();
  try {
    const pagina = async () => (await fetch(`http://127.0.0.1:${puerto}/`)).text();
    expect(await pagina()).toMatch(/<html lang="es">.*PIN que muestra VS Code.*Entrar.*Demasiados intentos\. Espera 5 minutos\./s);
    ponerIdioma("en");
    expect(await pagina()).toMatch(/<html lang="en">.*PIN shown by VS Code.*Sign in.*Too many attempts\. Wait 5 minutes\./s);
    ponerIdioma("pt");
    expect(await pagina()).toMatch(/<html lang="pt">.*PIN que o VS Code mostra.*Entrar.*PIN incorreto\./s);
  } finally { r.cerrar(); }
});
