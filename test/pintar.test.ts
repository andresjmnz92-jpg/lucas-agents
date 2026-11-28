// test/pintar.test.ts
import { it, expect } from "vitest";
import { pintar } from "../src/pintar";

const sinColor = (_a: string, t: string) => t;

it("streaming sin duplicar el mensaje final", () => {
  const est = {};
  const out = [
    pintar({ t: "delta", de: "claude", texto: "Ho", ts: 0 }, est, sinColor),
    pintar({ t: "delta", de: "claude", texto: "la", ts: 0 }, est, sinColor),
    pintar({ t: "mensaje", de: "claude", para: "usuario", texto: "Hola", ts: 0 }, est, sinColor),
  ].join("");
  expect(out).toBe("\nclaude\nHola\n");
});

it("mensajes entre agentes se recortan a 300 caracteres", () => {
  const out = pintar({ t: "mensaje", de: "claude", para: "codex", texto: "x".repeat(500), ts: 0 }, {}, sinColor);
  expect(out).toBe(`\nclaude → codex\n${"x".repeat(300)}…\n`);
});

it("mensajes con el usuario van completos", () => {
  const out = pintar({ t: "mensaje", de: "usuario", para: "claude", texto: "y".repeat(500), ts: 0 }, {}, sinColor);
  expect(out).toBe(`\nusuario → claude\n${"y".repeat(500)}\n`);
});

it("herramientas, errores y cambios", () => {
  expect(pintar({ t: "herramienta", de: "codex", nombre: "shell", detalle: "ls", ts: 0 }, {}, sinColor)).toBe("  · codex shell: ls\n");
  expect(pintar({ t: "error", de: "codex", texto: "falló", ts: 0 }, {}, sinColor)).toBe("✗ codex: falló\n");
  expect(pintar({ t: "cambios", archivos: ["a.js", "b.js"], ts: 0 }, {}, sinColor))
    .toBe("Archivos cambiados: a.js, b.js  (/diff para verlos, /rechazar <archivo> para deshacer)\n");
});
