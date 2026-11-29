// test/sesion.test.ts
import { it, expect } from "vitest";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Sesion } from "../src/sesion";
import type { Evento } from "../src/hilo";

const plantillas = join(__dirname, "..", "plantillas");
async function crear(extra: Partial<Parameters<typeof Sesion.crear>[0]> = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "sesion-"));
  const eventos: Evento[] = [];
  const s = await Sesion.crear({ cwd, plantillas, tope: 5, emitir: (e) => eventos.push(e),
    pedirPermiso: async () => true, ejecutor: async (a, t) => `${a.nombre}: ${t}`,
    orquestar: async (t) => `orq: ${t}`, ...extra });
  return { s, eventos, cwd };
}
const ruta = (eventos: Evento[]) => eventos.filter((e) => e.t === "mensaje").map((e: any) => `${e.de}>${e.para}:${e.texto}`);

it("copia las plantillas y le habla al orquestador", async () => {
  const { s, eventos, cwd } = await crear();
  expect((await readdir(join(cwd, ".lucas", "lucas"))).sort()).toEqual(["claude", "codex", "revisor"]);
  expect(s.orquestador.nombre).toBe("claude");
  await s.turno("hola", []);
  expect(ruta(eventos)).toEqual(["usuario>claude:hola", "claude>usuario:orq: hola"]);
});

it("@agente va directo al agente", async () => {
  const { s, eventos } = await crear();
  await s.turno("@codex arregla", []);
  expect(ruta(eventos)).toEqual(["usuario>codex:arregla", "codex>usuario:codex: arregla"]);
});

it("guarda el hilo, lo lista y lo reabre", async () => {
  const { s } = await crear();
  await s.turno("uno", []);
  const [h] = await s.hilos();
  s.nuevoHilo();
  const eventos = await s.abrirHilo(h);
  expect(ruta(eventos)).toEqual(["usuario>claude:uno", "claude>usuario:orq: uno"]);
});

const hasta = async (c: () => boolean | Promise<boolean>) => { while (!(await c())) await new Promise((r) => setTimeout(r, 10)); };

it("parar aborta el turno en curso y pasa las imágenes", async () => {
  let vistas: string[] = [];
  const { s, eventos } = await crear({ orquestar: (_t, signal, imagenes) => { vistas = imagenes;
    return new Promise((_ok, mal) => signal.addEventListener("abort", () => mal(new Error("parado")))); } });
  const t = s.turno("largo", ["a.png"]);
  await hasta(() => vistas.length > 0);
  expect(s.trabajando).toBe(true);
  s.parar();
  await t;
  expect(vistas).toEqual(["a.png"]);
  expect(s.trabajando).toBe(false);
  expect(eventos.at(-1)).toMatchObject({ t: "error", texto: "parado" });
});

it("trabajando desde el primer instante y rechaza un segundo turno", async () => {
  let soltar!: (v: string) => void;
  const { s } = await crear({ orquestar: () => new Promise((ok) => (soltar = ok)) });
  const t = s.turno("uno", []);
  expect(s.trabajando).toBe(true);
  await expect(s.turno("dos", [])).rejects.toThrow(/turno en curso/);
  await hasta(() => !!soltar);  // el turno toma primero la foto de git
  soltar("ok"); await t;
  expect(s.trabajando).toBe(false);
});

it("titula el hilo tras el primer mensaje, deja renombrar y lo muestra en el resumen", async () => {
  const { s, eventos } = await crear({ titular: async () => "Saludo inicial" });
  await s.turno("hola a todos", []);
  await hasta(() => eventos.some((e) => e.t === "titulo"));
  expect(eventos.filter((e) => e.t === "titulo").map((e: any) => e.texto)).toEqual(["Saludo inicial"]);
  s.renombrar("Otro nombre");
  let titulo: string | undefined;
  await hasta(async () => (titulo = (await s.resumenHilos())[0]?.titulo) === "Otro nombre");
  expect(titulo).toBe("Otro nombre");
});

it("si el titulador falla usa las primeras 6 palabras", async () => {
  const { s, eventos } = await crear({ titular: async () => { throw new Error("sin cuenta"); } });
  await s.turno("uno dos tres cuatro cinco seis siete", []);
  await hasta(() => eventos.some((e) => e.t === "titulo"));
  expect(eventos.find((e) => e.t === "titulo")).toMatchObject({ texto: "uno dos tres cuatro cinco seis" });
});

it("orquestador de la plantilla vieja (solo-lectura): se actualiza solo una vez y el original queda de respaldo", async () => {
  const { mkdir, writeFile, readFile } = await import("node:fs/promises");
  const cwd = await mkdtemp(join(tmpdir(), "sesion-"));
  const dir = join(cwd, ".lucas", "lucas", "claude"), viejo = "---\nmotor: claude\norquestador: true\npermisos: solo-lectura\n---\nViejo.\n";
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "AGENTS.md"), viejo);
  expect(await Sesion.actualizarPlantilla(cwd, plantillas)).toBe(true);
  expect(await readFile(join(dir, "AGENTS.respaldo.md"), "utf8")).toBe(viejo);
  expect(await readFile(join(dir, "AGENTS.md"), "utf8")).toMatch(/permisos: editar/);
  await writeFile(join(dir, "AGENTS.md"), viejo);  // si el usuario lo vuelve a poner a mano, se respeta
  expect(await Sesion.actualizarPlantilla(cwd, plantillas)).toBe(false);
});

it("el turno solo emite 'cambios' con lo que cambió en ese turno, no con todo git status", async () => {
  let cwd = "";
  const { s, eventos, cwd: d } = await crear({ orquestar: async (t) => {
    if (t === "toca") { await writeFile(join(cwd, "previo.txt"), "cambio de Lucas, más largo\n"); await writeFile(join(cwd, "nuevo.txt"), "x\n"); }
    return "ok"; } });
  cwd = d;
  execFileSync("git", ["init", "-q"], { cwd });
  await writeFile(join(cwd, "previo.txt"), "sucio\n"); await writeFile(join(cwd, "otro.txt"), "sucio\n");
  await s.turno("hola", []);
  expect(eventos.filter((e) => e.t === "cambios")).toEqual([]);
  await s.turno("toca", []);
  expect((eventos.filter((e) => e.t === "cambios") as any[]).map((e) => e.archivos.sort())).toEqual([["nuevo.txt", "previo.txt"]]);
}, 15_000);
