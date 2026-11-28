// test/beats-ui.test.ts — textos del panel de agentes
import { it, expect } from "vitest";
import { frecuencia, enCuanto, validarNombre, medirCorto } from "../media/beats";

it("frecuencia legible", () => {
  expect(frecuencia({ tipo: "manual" })).toBe("a mano");
  expect(frecuencia({ tipo: "cada", horas: 4 })).toBe("cada 4 h");
  expect(frecuencia({ tipo: "diario", hora: "09:00" })).toBe("todos los días 09:00");
  expect(frecuencia({ tipo: "despues", de: "seo" })).toBe("después de seo");
});

it("próximo beat en relativo", () => {
  const t = 1_000_000_000;
  expect(enCuanto(t + 130 * 60000, t)).toBe("en 2 h 10 min");
  expect(enCuanto(t + 120 * 60000, t)).toBe("en 2 h");
  expect(enCuanto(t + 5 * 60000, t)).toBe("en 5 min");
  expect(enCuanto(t + 3 * 1440 * 60000, t)).toBe("en 3 d");
  expect(enCuanto(t - 1000, t)).toBe("ahora");
});

it("nombre: formato y no repetido", () => {
  expect(validarNombre("seo-2", ["seo"])).toBeUndefined();
  expect(validarNombre("", [])).toBe("Ponle un nombre.");
  expect(validarNombre("mi agente", [])).toBe("Solo letras, números, - y _");
  expect(validarNombre("seo", ["seo"])).toBe("Ya existe un agente llamado seo.");
});

it("medirCorto: el contador del formulario usa el mismo límite que el host", () => {
  expect(medirCorto("hola\nchao", 500)).toEqual({ ok: true, texto: "9/500 · 2/5 líneas" });
  expect(medirCorto("x".repeat(501), 500).ok).toBe(false);
  expect(medirCorto("a\nb\nc\nd\ne\nf", 500)).toEqual({ ok: false, texto: "11/500 · 6/5 líneas" });
});
