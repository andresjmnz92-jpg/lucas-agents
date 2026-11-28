// test/hilo.test.ts
import { it, expect } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hilo } from "../src/hilo";

it("guarda mensajes y no guarda deltas ni permisos", async () => {
  const f = join(await mkdtemp(join(tmpdir(), "hilo-")), "h.jsonl");
  const h = new Hilo(f);
  await h.agregar({ t: "mensaje", de: "usuario", para: "claude", texto: "hola", ts: 1 });
  await h.agregar({ t: "delta", de: "claude", texto: "ho", ts: 2 });
  await h.agregar({ t: "permiso", id: "p1", de: "claude", herramienta: "Bash", detalle: "ls", ts: 3 });
  expect(await Hilo.leer(f)).toEqual([{ t: "mensaje", de: "usuario", para: "claude", texto: "hola", ts: 1 }]);
});

it("leer: archivo inexistente da [] y salta líneas rotas", async () => {
  const dir = await mkdtemp(join(tmpdir(), "hilo-"));
  expect(await Hilo.leer(join(dir, "no.jsonl"))).toEqual([]);
  const f = join(dir, "h.jsonl");
  await writeFile(f, '{"t":"error","de":"x","texto":"a","ts":1}\n{roto\n');
  expect(await Hilo.leer(f)).toEqual([{ t: "error", de: "x", texto: "a", ts: 1 }]);
});

it("tituloDe: el último título gana; sin título da undefined", async () => {
  const { tituloDe } = await import("../src/hilo");
  expect(tituloDe([{ t: "mensaje", de: "usuario", para: "claude", texto: "hola", ts: 1 }])).toBeUndefined();
  expect(tituloDe([{ t: "titulo", texto: "Uno", ts: 1 }, { t: "mensaje", de: "usuario", para: "claude", texto: "x", ts: 2 },
    { t: "titulo", texto: "Dos", ts: 3 }])).toBe("Dos");
});

it("leer: hilos viejos con \"andres\" se leen como \"usuario\"", async () => {
  const f = join(await mkdtemp(join(tmpdir(), "hilo-")), "h.jsonl");
  await writeFile(f, JSON.stringify({ t: "mensaje", de: "andres", para: "claude", texto: "a", ts: 1 }) + "\n" +
    JSON.stringify({ t: "mensaje", de: "claude", para: "andres", texto: "b", ts: 2 }) + "\n");
  expect((await Hilo.leer(f)).map((e: any) => `${e.de}>${e.para}`)).toEqual(["usuario>claude", "claude>usuario"]);
});
