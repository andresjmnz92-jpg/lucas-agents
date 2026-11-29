// test/cambios.test.ts
import { it, expect, beforeEach } from "vitest";
import { mkdtemp, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { archivosCambiados, verDiff, rechazar } from "../src/cambios";
import { expandirAdjuntos } from "../src/adjuntos";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "cambios-"));
  const g = (...a: string[]) => execFileSync("git", a, { cwd: dir });
  g("init", "-q"); g("config", "user.email", "t@t"); g("config", "user.name", "t"); g("config", "core.autocrlf", "false");
  await writeFile(join(dir, "a.txt"), "uno\n"); g("add", "."); g("commit", "-qm", "init");
});

it("lista, muestra y rechaza cambios", async () => {
  await writeFile(join(dir, "a.txt"), "dos\n");
  await writeFile(join(dir, "nuevo.txt"), "hola\n");
  await writeFile(join(dir, ".multiagente-no"), "");
  expect((await archivosCambiados(dir)).sort()).toEqual([".multiagente-no", "a.txt", "nuevo.txt"]);
  expect(await verDiff(dir, "a.txt")).toMatch(/-uno[\s\S]*\+dos/);
  expect(await verDiff(dir, "nuevo.txt")).toMatch(/\+hola/);
  await rechazar(dir, "a.txt"); await rechazar(dir, "nuevo.txt");
  expect(await readFile(join(dir, "a.txt"), "utf8")).toBe("uno\n");
  expect(existsSync(join(dir, "nuevo.txt"))).toBe(false);
}, 15_000);  // varios procesos git reales: ~2,4 s en reposo, más de 5 s con la suite en paralelo

it("expande adjuntos con y sin rango", async () => {
  await writeFile(join(dir, "b.txt"), "l1\nl2\nl3\n");
  const t = await expandirAdjuntos("mira #b.txt:2-3 y #a.txt", dir);
  expect(t).toContain("b.txt:2-3\n```\nl2\nl3\n```");
  expect(t).toContain("a.txt\n```\nuno\n```");
  expect(await expandirAdjuntos("sin nada", dir)).toBe("sin nada");
  expect(await expandirAdjuntos("mira #../fuera.txt", dir)).toBe("mira #../fuera.txt");
  expect(await expandirAdjuntos("mira #noexiste.txt", dir)).toBe("mira #noexiste.txt");
});

it("rutas con espacios y renombres", async () => {
  await writeFile(join(dir, "con espacio.txt"), "x\n");
  execFileSync("git", ["mv", "a.txt", "b c.txt"], { cwd: dir });
  expect((await archivosCambiados(dir)).sort()).toEqual(["b c.txt", "con espacio.txt"]);
});

it("#20 rechazar solo toca archivos de archivosCambiados y nunca .lucas/", async () => {
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(dir, ".lucas", "squads"), { recursive: true });
  await writeFile(join(dir, ".lucas", "squads", "x.md"), "memoria\n");
  await expect(rechazar(dir, ".lucas/squads/x.md")).rejects.toThrow(/no está entre los cambiados/);
  await expect(rechazar(dir, "../fuera.txt")).rejects.toThrow(/no está entre los cambiados/);
  await expect(rechazar(dir, "a.txt")).rejects.toThrow(/no está entre los cambiados/);  // sin cambios: nada que deshacer
  expect(existsSync(join(dir, ".lucas", "squads", "x.md"))).toBe(true);
});

it("fotoCambios/cambiadosDesde: solo lo cambiado después de la foto", async () => {
  const { fotoCambios, cambiadosDesde } = await import("../src/cambios");
  await writeFile(join(dir, "sucio.txt"), "ya estaba\n");
  await writeFile(join(dir, "a.txt"), "dos\n");
  const antes = await fotoCambios(dir);
  expect(await cambiadosDesde(dir, antes)).toEqual([]);  // turno sin tocar nada: sin tarjeta
  await writeFile(join(dir, "a.txt"), "tres, más largo\n");  // ya sucio, modificado en el turno
  expect(await cambiadosDesde(dir, antes)).toEqual(["a.txt"]);
  await writeFile(join(dir, "nuevo.txt"), "hola\n");
  expect((await cambiadosDesde(dir, antes)).sort()).toEqual(["a.txt", "nuevo.txt"]);
}, 15_000);
