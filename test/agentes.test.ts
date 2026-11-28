// test/agentes.test.ts
import { describe, it, expect } from "vitest";
import { parsearAgente, validarEquipo } from "../src/agentes";

const codex = `---
motor: codex
permisos: editar
---
Eres el ejecutor.`;

describe("agentes", () => {
  it("lee cabecera e instrucciones", () => {
    const a = parsearAgente("codex", codex);
    expect(a).toEqual({ nombre: "codex", motor: "codex", modelo: undefined,
      permisos: "editar", orquestador: false, instrucciones: "Eres el ejecutor." });
  });
  it("rechaza motor desconocido", () => {
    expect(() => parsearAgente("x", "---\nmotor: gemini\n---\nhola")).toThrow(/motor/);
  });
  it("exige exactamente un orquestador claude, que puede editar", () => {
    const orq = parsearAgente("claude", "---\nmotor: claude\norquestador: true\npermisos: solo-lectura\n---\nPlaneas.");
    expect(validarEquipo([orq, parsearAgente("codex", codex)]).nombre).toBe("claude");
    const orqEditor = parsearAgente("claude", "---\nmotor: claude\norquestador: true\npermisos: editar\n---\nPlaneas.");
    expect(validarEquipo([orqEditor, parsearAgente("codex", codex)]).permisos).toBe("editar");
    expect(() => validarEquipo([parsearAgente("codex", codex)])).toThrow(/orquestador/);
  });
});

describe("beat en la cabecera", () => {
  it("sin beat no hay config", () => {
    expect(parsearAgente("codex", codex).beat).toBeUndefined();
  });
  it("lee frecuencias, tope, pausa y la tarea de la sección del cuerpo", () => {
    const a = parsearAgente("seo", "---\nmotor: claude\nbeat: diario 9:05\nmax-por-dia: 2\npausado: true\n---\nRevisas SEO.\n\n## Tarea del beat\nRevisa el sitio.\n");
    expect(a.beat).toEqual({ frecuencia: { tipo: "diario", hora: "09:05" }, tarea: "Revisa el sitio.", maxPorDia: 2, pausado: true });
    expect(a.instrucciones).toBe("Revisas SEO.");
    expect(parsearAgente("x", "---\nmotor: codex\nbeat: cada 4h\ntarea: t\n---\n").beat).toEqual({ frecuencia: { tipo: "cada", horas: 4 }, tarea: "t", maxPorDia: 6, pausado: false });
    expect(parsearAgente("x", "---\nmotor: codex\nbeat: despues de seo\ntarea: t\n---\n").beat!.frecuencia).toEqual({ tipo: "despues", de: "seo" });
    expect(parsearAgente("x", "---\nmotor: codex\nbeat: manual\ntarea: t\n---\n").beat!.frecuencia).toEqual({ tipo: "manual" });
  });
  it("rechaza beat inválido o sin tarea", () => {
    expect(() => parsearAgente("x", "---\nmotor: codex\nbeat: cada rato\ntarea: t\n---\n")).toThrow(/beat/);
    expect(() => parsearAgente("x", "---\nmotor: codex\nbeat: cada 0h\ntarea: t\n---\n")).toThrow(/beat/);
    expect(() => parsearAgente("x", "---\nmotor: codex\nbeat: manual\n---\nhola")).toThrow(/tarea/);
  });
});
