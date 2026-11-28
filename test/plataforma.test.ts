// test/plataforma.test.ts — cada función con process.platform simulado
import { it, expect, vi, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { aBarras, buscador, citar, comandosPegar, esWindows, grupoPropio, lineaTool, matarArbol, rutasClaudeUnix, shellCodex, SIN_HERRAMIENTA_PEGAR, varTemp } from "../src/plataforma";

const real = process.platform;
const simular = (p: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: p });
afterEach(() => simular(real));

it("sin argumento usa process.platform", () => {
  simular("linux"); expect([esWindows(), buscador(), shellCodex(), citar("a b"), varTemp(), grupoPropio()]).toEqual([false, "which", false, "a b", "TMPDIR", true]);
  simular("win32"); expect([esWindows(), buscador(), shellCodex(), citar("a b"), varTemp(), grupoPropio()]).toEqual([true, "where", true, '"a b"', "TEMP", false]);
  simular("darwin"); expect([buscador(), shellCodex(), citar("a b")]).toEqual(["which", false, "a b"]);
});

it("aBarras cambia \\ solo en Windows", () => {
  expect(aBarras("a\\b\\c.ts", "win32")).toBe("a/b/c.ts");
  expect(aBarras("a/b/c.ts", "linux")).toBe("a/b/c.ts");
  expect(aBarras("a/raro\\nombre", "darwin")).toBe("a/raro\\nombre");
});

it("lineaTool: PowerShell en Windows, redirección en unix", () => {
  expect(lineaTool("t/x.mjs", "win32")).toBe("Get-Content entrada.json | node t/x.mjs");
  expect(lineaTool("t/x.mjs", "linux")).toBe("node t/x.mjs < entrada.json");
  expect(lineaTool("t/x.mjs", "darwin")).toBe("node t/x.mjs < entrada.json");
});

it("rutasClaudeUnix respeta el prefijo global de npm y luego los sitios de siempre", () => {
  const r = rutasClaudeUnix("/home/u", { npm_config_prefix: "/opt/npm" }).map((x) => x.split("\\").join("/"));
  expect(r).toEqual(["/opt/npm/bin/claude", "/home/u/.npm-global/bin/claude", "/home/u/.local/bin/claude", "/usr/local/bin/claude", "/opt/homebrew/bin/claude"]);
  expect(rutasClaudeUnix("/home/u", {})[0].split("\\").join("/")).toBe("/home/u/.npm-global/bin/claude");
});

it("comandosPegar por sistema", () => {
  expect(comandosPegar("C:\\x\\a'b.png", "win32")[0]).toMatchObject({ cmd: "powershell", args: ["-NoProfile", "-STA", "-Command", expect.stringContaining("'C:\\x\\a''b.png'")] });
  const mac = comandosPegar('/t/a"b.png', "darwin");
  expect(mac.map((c) => c.cmd)).toEqual(["pngpaste", "osascript"]);
  expect(mac[1].args).toContain('set f to open for access POSIX file "/t/a\\"b.png" with write permission');
  expect(comandosPegar("/t/a.png", "linux")).toEqual([
    { cmd: "wl-paste", args: ["--no-newline", "--type", "image/png"], stdout: true },
    { cmd: "xclip", args: ["-selection", "clipboard", "-t", "image/png", "-o"], stdout: true }]);
  expect(SIN_HERRAMIENTA_PEGAR("linux")).toMatch(/xclip.*arrastra/);
  expect(SIN_HERRAMIENTA_PEGAR("darwin")).toMatch(/pngpaste/);
});

it("matarArbol en unix: SIGTERM al grupo y luego SIGKILL", () => {
  vi.useFakeTimers();
  const kill = vi.fn();
  matarArbol({ pid: 4321 } as ChildProcess, "linux", kill);
  expect(kill).toHaveBeenCalledWith(-4321, "SIGTERM");
  vi.advanceTimersByTime(3000);
  expect(kill).toHaveBeenLastCalledWith(-4321, "SIGKILL");
  kill.mockClear(); matarArbol({ pid: undefined } as ChildProcess, "linux", kill); expect(kill).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it.skipIf(real === "win32")("matarArbol de verdad baja también al nieto (solo unix)", async () => {
  const p = spawn("sh", ["-c", "sleep 30 & echo $!; wait"], { detached: grupoPropio(), stdio: ["ignore", "pipe", "ignore"] });
  const nieto = Number(await new Promise<string>((r) => p.stdout!.once("data", (d) => r(String(d)))));
  const cerrado = new Promise((r) => p.on("close", r));
  matarArbol(p); await cerrado;
  await new Promise((r) => setTimeout(r, 200));
  expect(() => process.kill(nieto, 0)).toThrow();
});
