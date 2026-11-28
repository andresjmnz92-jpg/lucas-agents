// test/i18n.test.ts
import { it, expect, afterEach } from "vitest";
import { TEXTOS, t, ponerIdioma } from "../media/i18n";
import { anexoPrompt } from "../src/claude";

afterEach(() => ponerIdioma("es"));
const marcas = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

it.each(["en", "pt"] as const)("español y %s tienen las mismas claves, ninguna vacía y con las mismas variables", (i) => {
  expect(Object.keys(TEXTOS[i]).sort()).toEqual(Object.keys(TEXTOS.es).sort());
  for (const [k, v] of Object.entries(TEXTOS.es)) {
    const otro = TEXTOS[i][k as keyof typeof TEXTOS.es];
    expect(v.trim(), k).not.toBe("");
    expect(otro.trim(), k).not.toBe("");
    expect(marcas(otro), k).toEqual(marcas(v));
  }
});

it("t() usa el idioma elegido y rellena las variables", () => {
  expect(t("caja.ph", { n: "claude" })).toBe("Escríbele a claude… (@agente, /comando)");
  ponerIdioma("en");
  expect(t("caja.ph", { n: "claude" })).toBe("Message claude… (@agent, /command)");
  ponerIdioma("fr");  // desconocido: español
  expect(t("enviar")).toBe("Enviar");
});

it("el system prompt pide responder en el idioma del ajuste", () => {
  const a = { instrucciones: "Eres Lucas.", permisos: "editar" as const };
  expect(anexoPrompt(a)).toContain("Responde siempre en español.");
  ponerIdioma("en");
  expect(anexoPrompt(a)).toContain("Always respond in English.");
  expect(anexoPrompt(a)).not.toContain("español");
  ponerIdioma("pt");
  expect(anexoPrompt(a)).toContain("Responda sempre em português.");
});
