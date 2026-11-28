// test/i18n-motor.test.ts — lo que el motor le muestra a la persona (o al modelo) sale en el idioma del ajuste
import { it, expect, vi, afterEach } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ponerIdioma } from "../media/i18n";
import { INSTALAR, textoLoginCodex } from "../src/cuentas";
import { corto, leerAgente } from "../src/lucas-dir";
import { crearBeats } from "../src/beats";
import { crearEquipo } from "../src/equipos";
import { PuenteEquipos } from "../src/equipos-vista";
import { Directos } from "../src/directo";

const tareas: string[] = [];
vi.mock("../src/codex", async (orig) => ({ ...(await orig<typeof import("../src/codex")>()),
  correrCodex: vi.fn(async (o: { tarea: string }) => { tareas.push(o.tarea); return { threadId: "t1", texto: "ok" }; }) }));

afterEach(() => ponerIdioma("es"));

it("cuentas, límites y errores de beats salen en inglés y en portugués", async () => {
  ponerIdioma("en");
  expect(INSTALAR("codex")).toBe("Install Codex CLI: npm i -g @openai/codex");
  expect(textoLoginCodex({ ok: false, salida: "Not logged in\n" })).toBe("Not signed in: run `codex login` (Not logged in)");
  expect(() => corto("rol", "x".repeat(600))).toThrow(/too long/);
  const cwd = await mkdtemp(join(tmpdir(), "i18n-motor-"));
  const beats = crearBeats({ cwd, programar: () => () => {}, correr: async () => "ok" });
  await expect(beats.crear({ nombre: "a b", motor: "claude", rol: "r", tarea: "t", frecuencia: { tipo: "manual" }, maxPorDia: 1 })).rejects.toThrow("Invalid name: a b (only letters, numbers, - and _)");
  await expect(beats.correrYa("nadie")).rejects.toThrow('There is no agent with a beat named "nadie"');
  await expect(leerAgente(cwd, "x")).rejects.toThrow("x: AGENTS.md is missing");
  ponerIdioma("pt");
  expect(INSTALAR("claude")).toBe("Instale o Claude Code: npm i -g @anthropic-ai/claude-code");
  await expect(beats.correrYa("nadie")).rejects.toThrow('Não há agente com beat "nadie"');
});

it("las confirmaciones y el tope de squad de equipos-vista salen en el idioma elegido", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "i18n-vista-"));
  const beats = crearBeats({ cwd, programar: () => () => {}, correr: async () => "ok" });
  await crearEquipo(cwd, beats, { equipo: "blog", mision: "Posts", frecuencia: { tipo: "manual" } });
  const textos: string[] = [];
  const puente = new PuenteEquipos({ cwd, beats, enviar: () => {}, pedirPermiso: async () => true, permisoCon: () => async () => true, abrir: async () => {},
    confirmar: async (texto, boton) => { textos.push(`${texto}|${boton ?? ""}`); return false; }, notificar: () => {} });
  ponerIdioma("en");
  await puente.recibir({ t: "archivarSquad", equipo: "blog" } as never);
  ponerIdioma("pt");
  await puente.recibir({ t: "despedir", nombre: "manager-blog" } as never);
  expect(textos).toEqual(["Archive the squad blog? Its whole folder moves to .lucas/archivados/ (it is not deleted).|Archive",
    "Demitir manager-blog? A pasta dele vai para .lucas/archivados/ (não é apagada).|"]);
});

it("Codex recibe la línea de idioma en su prompt", async () => {
  tareas.length = 0;
  const cwd = await mkdtemp(join(tmpdir(), "i18n-codex-"));
  const d = new Directos({ cwd, emitir: () => {}, pedirPermiso: () => async () => true });
  const a = { nombre: "gpt", motor: "codex" as const, permisos: "solo-lectura" as const, orquestador: false, instrucciones: "Implementa." };
  await d.enviar(a, "hola");
  ponerIdioma("en");
  await new Directos({ cwd, emitir: () => {}, pedirPermiso: () => async () => true }).enviar(a, "hello");
  ponerIdioma("pt");
  await new Directos({ cwd, emitir: () => {}, pedirPermiso: () => async () => true }).enviar(a, "oi");
  expect(tareas.map((x) => x.split("\n\n")[1])).toEqual(["Responde siempre en español.", "Always respond in English.", "Responda sempre em português."]);
});
