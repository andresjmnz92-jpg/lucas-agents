// test/ataque-chat.test.ts — los hallazgos del ataque al chat (sesión, hilo, cuentas, interfaz)
import { it, expect } from "vitest";
import { mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hilo } from "../src/hilo";
import { Sesion, imagenesPermitidas } from "../src/sesion";
import { modelosCodex, textoLoginCodex } from "../src/cuentas";
import { Motor, topeDe } from "../src/motor";
import { markdown } from "../media/markdown";
import type { Evento } from "../src/hilo";

const plantillas = join(__dirname, "..", "plantillas");
async function crear(extra: Partial<Parameters<typeof Sesion.crear>[0]> = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "chat-"));
  const eventos: Evento[] = [];
  const s = await Sesion.crear({ cwd, plantillas, tope: 5, emitir: (e) => eventos.push(e),
    pedirPermiso: async () => true, ejecutor: async (a, t) => `${a.nombre}: ${t}`, orquestar: async (t) => `orq: ${t}`, ...extra });
  return { s, eventos, cwd };
}
const espera = (ms = 20) => new Promise((r) => setTimeout(r, ms));
/** Un turno que no termina hasta que se suelte. */
async function enTurno() {
  let soltar!: (v: string) => void;
  const c = await crear({ orquestar: () => new Promise((ok) => (soltar = ok)) });
  const turno = c.s.turno("largo", []);
  while (!soltar) await espera();  // el turno toma primero la foto de git
  return { ...c, turno, soltar: () => soltar("fin") };
}

it("C1: /nuevo con un turno en curso se rechaza y el turno sigue en su hilo", async () => {
  const { s, turno, soltar } = await enTurno();
  const antes = s.archivoHilo;
  expect(() => s.nuevoHilo()).toThrow(/turno en curso/);
  expect(s.archivoHilo).toBe(antes);
  soltar(); await turno;
  expect((await Hilo.leer(antes)).filter((e) => e.t === "mensaje")).toHaveLength(2);
});

it("C2: abrirHilo con un turno en curso se rechaza", async () => {
  const { s, turno, soltar } = await enTurno();
  const antes = s.archivoHilo;
  await expect(s.abrirHilo("otro.jsonl")).rejects.toThrow(/turno en curso/);
  expect(s.archivoHilo).toBe(antes);
  soltar(); await turno;
});

it("C3: los eventos se guardan en el orden en que salieron, aunque haya varios Hilo sobre el mismo archivo", async () => {
  const f = join(await mkdtemp(join(tmpdir(), "orden-")), "h.jsonl");
  const a = new Hilo(f), b = new Hilo(f);
  const ps = Array.from({ length: 60 }, (_, i) => (i % 2 ? a : b).agregar({ t: "error", de: "x", texto: "y".repeat(i % 7 ? 10 : 20000), ts: i }));
  await Promise.all(ps);
  expect((await Hilo.leer(f)).map((e) => e.ts)).toEqual(Array.from({ length: 60 }, (_, i) => i));
});

it("C5: @agente inexistente, en mayúsculas o con el tope: se ve el mensaje y el error", async () => {
  const { s, eventos } = await crear();
  await s.turno("@foo haz algo", []);
  expect(eventos.filter((e) => e.t === "mensaje")).toMatchObject([{ de: "usuario", para: "foo", texto: "haz algo" }]);
  expect(eventos.find((e) => e.t === "error")).toMatchObject({ texto: expect.stringMatching(/foo.*no existe/) });
  eventos.length = 0;
  await s.turno("@Codex hola", []);
  expect(eventos.some((e) => e.t === "error")).toBe(true);
});

it("C5: delegación cancelada también deja error visible", async () => {
  const eventos: Evento[] = [];
  const m = new Motor({ agentes: [{ nombre: "codex", motor: "codex", permisos: "solo-lectura", orquestador: false, instrucciones: "" }], tope: 5,
    ejecutor: async () => "x", resolver: async () => "El usuario no eligió modelo: delegación cancelada.", emitir: (e) => eventos.push(e) });
  expect(await m.pedirA("codex", "hola", "claude", new AbortController().signal)).toMatch(/cancelada/);
  expect(eventos.find((e) => e.t === "error")).toMatchObject({ texto: expect.stringMatching(/cancelada/) });
});

it("C6: /agente con un nombre que sale de la carpeta se rechaza", async () => {
  const { s, cwd } = await crear();
  await expect(s.nuevoAgente("../../fuera")).rejects.toThrow(/no válido/);
  await expect(s.nuevoAgente("a b")).rejects.toThrow(/no válido/);
  expect(await readdir(join(cwd, ".."))).not.toContain("fuera");
});

it("C7: una línea null o sin t en el .jsonl no rompe leer ni abrirHilo", async () => {
  const { s, cwd } = await crear();
  await mkdir(join(cwd, ".lucas", "hilos"), { recursive: true });
  await writeFile(join(cwd, ".lucas", "hilos", "x.jsonl"), 'null\n1\n"texto"\n{"sin":"t"}\n{"t":"mensaje","de":"a","para":"b","texto":"hola","ts":1}\n');
  expect(await s.abrirHilo("x.jsonl")).toEqual([{ t: "mensaje", de: "a", para: "b", texto: "hola", ts: 1 }]);
  expect((await s.resumenHilos()).find((h) => h.archivo === "x.jsonl")).toBeTruthy();
  expect(() => markdown(undefined as unknown as string)).not.toThrow();
});

it("C11: las tablas van envueltas en un contenedor con scroll horizontal", () => {
  expect(markdown("| a | b |\n|---|---|\n| 1 | 2 |")).toMatch(/^<div class="tabla"><table>[\s\S]*<\/table>\s*<\/div>/);
});

it("C13: imágenes: solo png/jpg/gif/webp, máximo 10 y 5 MB cada una", () => {
  const ok = { tipo: "image/png", datos: "aGVsbG8=" };
  const r = imagenesPermitidas([ok, { tipo: "image/svg+xml", datos: "PHN2Zz4=" }, { tipo: "image/bmp", datos: "Qk0=" },
    { tipo: "image/jpeg", datos: "A".repeat(Math.ceil(5.1 * 1024 * 1024 / 3) * 4) }, ...Array(12).fill(ok)]);
  expect(r.validas).toHaveLength(10);
  expect(r.validas.every((i) => i.tipo === "image/png")).toBe(true);
  expect(r.avisos.join(" ")).toMatch(/svg/);
  expect(r.avisos.join(" ")).toMatch(/5 MB/);
  expect(r.avisos.join(" ")).toMatch(/10/);
});

it("C16: renombrar normaliza a una línea e ignora vacío", async () => {
  const { s, eventos } = await crear();
  s.renombrar("   \n  ");
  expect(eventos.filter((e) => e.t === "titulo")).toHaveLength(0);
  s.renombrar("uno\ndos\r\n  tres");
  expect(eventos.find((e) => e.t === "titulo")).toMatchObject({ texto: "uno dos tres" });
});

it("C17: @codex sin texto avisa que falta la tarea y no llama al orquestador", async () => {
  let llamado = false;
  const { s, eventos } = await crear({ orquestar: async () => { llamado = true; return "x"; } });
  await s.turno("@codex", []);
  expect(llamado).toBe(false);
  expect(eventos.find((e) => e.t === "error")).toMatchObject({ texto: expect.stringMatching(/falta la tarea/i) });
});

it("C18: MULTIAGENTE_TOPE inválido vale 10", () => {
  expect(topeDe(undefined)).toBe(10);
  expect(topeDe("abc")).toBe(10);
  expect(topeDe("0")).toBe(10);
  expect(topeDe("2.5")).toBe(10);
  expect(topeDe("3")).toBe(3);
});

it("C4 y C19: models_cache.json roto o raro da [] y se respeta CODEX_HOME", async () => {
  const home = await mkdtemp(join(tmpdir(), "codexhome-"));
  const f = join(home, "models_cache.json");
  for (const t of ["{roto", "null", '{"models":null}', '{"models":{}}', '{"models":[null,1,{"slug":5},{"slug":"ok","supported_reasoning_levels":"x"}]}']) {
    await writeFile(f, t);
    const r = await modelosCodex({ CODEX_HOME: home });
    expect(Array.isArray(r)).toBe(true);
    if (t.includes('"ok"')) expect(r).toEqual([{ slug: "ok", nombre: "ok", niveles: [] }]);
  }
  await writeFile(f, '{"models":[{"slug":"gpt-x","display_name":"GPT X"}]}');
  expect(await modelosCodex({ CODEX_HOME: home })).toEqual([{ slug: "gpt-x", nombre: "GPT X", niveles: [] }]);
});

it("C20: abrirHilo exige un .jsonl existente", async () => {
  const { s } = await crear();
  await expect(s.abrirHilo("..")).rejects.toThrow(/no existe|no válido/);
  await expect(s.abrirHilo("")).rejects.toThrow(/no existe|no válido/);
  await expect(s.abrirHilo("nada.jsonl")).rejects.toThrow(/no existe/);
});

it("C21: sin codex instalado el mensaje es claro", () => {
  expect(textoLoginCodex({ ok: false, salida: "'codex' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n" }))
    .toMatch(/Instala Codex CLI/);
  expect(textoLoginCodex({ ok: false, salida: "Not logged in\n" })).toMatch(/codex login/);
  expect(textoLoginCodex({ ok: true, salida: "Logged in using ChatGPT\n" })).toBe("Logged in using ChatGPT");
});
