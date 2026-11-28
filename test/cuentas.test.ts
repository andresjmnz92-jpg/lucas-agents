// test/cuentas.test.ts
import { it, expect } from "vitest";
import { envMotor, rutaClaude } from "../src/cuentas";

const base = { PATH: "x", ANTHROPIC_API_KEY: "vieja", CODEX_API_KEY: "vieja", OPENAI_API_KEY: "vieja", NADA: undefined };

it("modo API key pone la key y conserva el resto del env", () => {
  expect(envMotor("claude", "apikey", "sk-ant", base)).toEqual({ PATH: "x", ANTHROPIC_API_KEY: "sk-ant", CODEX_API_KEY: "vieja", OPENAI_API_KEY: "vieja" });
  expect(envMotor("codex", "apikey", "sk-oa", base)).toEqual({ PATH: "x", ANTHROPIC_API_KEY: "vieja", CODEX_API_KEY: "sk-oa" });
});

it("modo suscripción quita las keys del motor", () => {
  expect(envMotor("claude", "suscripcion", "sk-ant", base)).toEqual({ PATH: "x", CODEX_API_KEY: "vieja", OPENAI_API_KEY: "vieja" });
  expect(envMotor("codex", "suscripcion", undefined, base)).toEqual({ PATH: "x", ANTHROPIC_API_KEY: "vieja" });
});

it("elige el claude.exe real en Windows aunque where devuelva el .cmd", () => {
  const npm = "C:\\Users\\u\\AppData\\Roaming\\npm";
  expect(rutaClaude(`${npm}\\claude\r\n${npm}\\claude.cmd\r\n`, true))
    .toBe(`${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`);
  expect(rutaClaude(`C:\\x\\claude.exe\r\n${npm}\\claude.cmd\r\n`, true)).toBe("C:\\x\\claude.exe");
  expect(rutaClaude("", true)).toBeUndefined();
  expect(rutaClaude("/usr/local/bin/claude\n", false)).toBe("/usr/local/bin/claude");
});
