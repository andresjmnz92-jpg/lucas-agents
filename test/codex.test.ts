// test/codex.test.ts
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { argsCodex, correrCodex, procesarLinea } from "../src/codex";
import { citar } from "../src/plataforma";

const T = "01a21489-a8ec-7261-b6f0-7db1d63f775d";

it("arma args nuevos y de resume", () => {
  expect(argsCodex({ tarea: "x", sandbox: "read-only" }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "-"]);
  expect(argsCodex({ tarea: "x", sandbox: "workspace-write", threadId: T }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "workspace-write", "resume", T, "-"]);
  expect(argsCodex({ tarea: "x", sandbox: "read-only", modelo: "gpt-6-sol" }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "-m", "gpt-6-sol", "-"]);
  expect(() => argsCodex({ tarea: "x", sandbox: "read-only", modelo: "a&b" })).toThrow(/no válido/);
  expect(argsCodex({ tarea: "x", sandbox: "read-only", esfuerzo: "high" }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "-c", "model_reasoning_effort=high", "-"]);
  expect(() => argsCodex({ tarea: "x", sandbox: "read-only", esfuerzo: "high & calc" })).toThrow(/no válido/);
});

it("saca thread, comandos y mensaje final", () => {
  const estado = { texto: "" } as { threadId?: string; texto: string };
  const vistos: string[] = [];
  for (const l of readFileSync("test/fixtures/codex-exec.jsonl", "utf8").split("\n"))
    procesarLinea(l, estado, (tipo, t) => vistos.push(`${tipo}:${t.slice(0, 14)}`));
  expect(estado).toEqual({ threadId: "01a21489-a8ec-7261-b6f0-7db1d63f775d", texto: "OK." });
  expect(vistos).toEqual(["comando:powershell.exe", "mensaje:OK."]);
});

it("agrega imágenes con -i (entre comillas solo en Windows) y rechaza rutas con comillas", () => {
  expect(argsCodex({ tarea: "x", sandbox: "read-only", imagenes: ["C:/a b/x.png"] }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "-i", citar("C:/a b/x.png"), "--", "-"]);
  expect(argsCodex({ tarea: "x", sandbox: "read-only", threadId: T, imagenes: ["a.png", "b.jpg"] }))
    .toEqual(["exec", "--json", "--skip-git-repo-check", "-s", "read-only", "resume", T, "-i", citar("a.png"), "-i", citar("b.jpg"), "--", "-"]);
  expect(() => argsCodex({ tarea: "x", sandbox: "read-only", imagenes: ['a".png'] })).toThrow(/comillas/);
  expect(() => argsCodex({ tarea: "x", sandbox: "read-only", imagenes: ["%TEMP%.png"] })).toThrow(/%/);
});

it("#23 threadId que no es UUID se rechaza (va a un shell)", () => {
  expect(() => argsCodex({ tarea: "x", sandbox: "read-only", threadId: "abc & calc" })).toThrow(/no válido/);
  expect(argsCodex({ tarea: "x", sandbox: "read-only", threadId: "01a21489-a8ec-7261-b6f0-7db1d63f775d" })).toContain("01a21489-a8ec-7261-b6f0-7db1d63f775d");
});

it("C8 si codex sale sin leer stdin, el error de escritura no revienta el proceso", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const d = await mkdtemp(join(tmpdir(), "codex-falso-"));
  await writeFile(join(d, "codex.cmd"), "@exit /b 0\r\n");
  await writeFile(join(d, "codex"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const env = { ...process.env, PATH: `${d}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}` } as Record<string, string>;
  await expect(correrCodex({ cwd: d, env, tarea: "x".repeat(20 * 1024 * 1024), sandbox: "read-only", signal: new AbortController().signal, onEvento: () => {} })).rejects.toThrow();
});
