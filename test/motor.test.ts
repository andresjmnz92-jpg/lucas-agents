// test/motor.test.ts
import { it, expect } from "vitest";
import { Motor } from "../src/motor";
import type { Agente } from "../src/agentes";

const ag = (nombre: string, permisos: Agente["permisos"]): Agente =>
  ({ nombre, motor: "codex", permisos, orquestador: false, instrucciones: "" });
const s = new AbortController().signal;

it("despacha, registra y respeta el tope", async () => {
  const eventos: any[] = [];
  const m = new Motor({ agentes: [ag("codex", "editar")], tope: 2,
    ejecutor: async (_a, t) => `hecho: ${t}`, emitir: (e) => eventos.push(e) });
  m.nuevoTurno();
  expect(await m.pedirA("codex", "a", "claude", s)).toBe("hecho: a");
  await m.pedirA("codex", "b", "claude", s);
  expect(await m.pedirA("codex", "c", "claude", s)).toMatch(/tope/);
  expect(eventos.filter((e) => e.t === "mensaje").map((e) => `${e.de}>${e.para}`))
    .toEqual(["claude>codex", "codex>claude", "claude>codex", "codex>claude"]);
});

it("agente desconocido devuelve error al orquestador", async () => {
  const m = new Motor({ agentes: [], tope: 5, ejecutor: async () => "", emitir: () => {} });
  expect(await m.pedirA("nadie", "x", "claude", s)).toMatch(/no existe/);
});

it("un solo editor a la vez", async () => {
  let activos = 0, maximo = 0;
  const m = new Motor({ agentes: [ag("a", "editar"), ag("b", "editar")], tope: 5, emitir: () => {},
    ejecutor: async () => { activos++; maximo = Math.max(maximo, activos);
      await new Promise((r) => setTimeout(r, 20)); activos--; return "ok"; } });
  m.nuevoTurno();
  await Promise.all([m.pedirA("a", "x", "claude", s), m.pedirA("b", "y", "claude", s)]);
  expect(maximo).toBe(1);
});

it("si el ejecutor lanza: error al orquestador y el candado queda libre", async () => {
  const eventos: any[] = [];
  let falla = true;
  const m = new Motor({ agentes: [ag("a", "editar")], tope: 5, emitir: (e) => eventos.push(e),
    ejecutor: async () => { if (falla) { falla = false; throw new Error("boom"); } return "ok"; } });
  m.nuevoTurno();
  expect(await m.pedirA("a", "x", "claude", s)).toBe("Error de a: boom");
  expect(eventos.at(-1)).toMatchObject({ t: "error", de: "a" });
  expect(await m.pedirA("a", "y", "claude", s)).toBe("ok");
});
