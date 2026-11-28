// test/etiqueta.test.ts
import { it, expect } from "vitest";
import { etiqueta } from "../media/etiqueta";

it("etiquetas legibles por herramienta, sin JSON", () => {
  expect(etiqueta("Read", '{"file_path":"C:\\\\p\\\\src\\\\contacto.ts"}')).toEqual(["Leyó contacto.ts", "Leyendo contacto.ts"]);
  expect(etiqueta("Grep", '{"pattern":"email","path":"src"}')[0]).toBe('Buscó "email"');
  expect(etiqueta("Glob", '{"pattern":"**/*.ts"}')[0]).toBe("Buscó archivos **/*.ts");
  expect(etiqueta("Bash", '{"command":"npm test"}')[0]).toBe("Corrió npm test");
  expect(etiqueta("shell", "rg -n email src/")[0]).toBe("Corrió rg -n email src/");
  expect(etiqueta("Agent", '{"description":"Revisar pruebas","prompt":"x"}')[0]).toBe("Lanzó un subagente: Revisar pruebas");
  expect(etiqueta("Write", '{"file_path":"a/b.md","content":"x"}')[0]).toBe("Editó b.md");
  expect(etiqueta("mcp__x__y", "{}")).toEqual(["mcp__x__y", "mcp__x__y"]);
});

it("aguanta JSON recortado y comandos largos", () => {
  expect(etiqueta("Read", '{"file_path":"src/a.ts","offs')[0]).toBe("Leyó a.ts");
  expect(etiqueta("Bash", '{"command":"echo \\"hola\\"')[0]).toBe('Corrió echo "hola"');
  expect(etiqueta("Bash", `{"command":"${"x".repeat(100)}"}`)[0]).toHaveLength("Corrió ".length + 60);
  expect(etiqueta("Read", "{roto")).toEqual(["Read", "Read"]);
});
