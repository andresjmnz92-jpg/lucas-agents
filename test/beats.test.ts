// test/beats.test.ts
import { it, expect, vi } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearBeats, type CorrerBeat } from "../src/beats";
import { Hilo } from "../src/hilo";
import type { ResultadoBeat } from "../src/beats-tipos";

const H = 3600_000;
const md = (beat: string, extra = "") => `---\nmotor: claude\nbeat: ${beat}\ntarea: haz lo tuyo\n${extra}---\nEres un agente.\n`;

async function montar(agentes: Record<string, string>, o: { t0?: number; correr?: CorrerBeat; cwd?: string } = {}) {
  const cwd = o.cwd ?? await mkdtemp(join(tmpdir(), "beats-"));
  const dir = join(cwd, ".lucas", "squads", "_sueltos");
  for (const [n, t] of Object.entries(agentes)) { await mkdir(join(dir, n), { recursive: true }); await writeFile(join(dir, n, "AGENTS.md"), t); }
  const reloj = { t: o.t0 ?? new Date(2026, 10, 27, 8, 0).getTime() };
  const corridas: { agente: string; tarea: string }[] = [];
  let tick: () => Promise<void> = async () => {};
  const resultados: ResultadoBeat[] = [];
  const beats = crearBeats({ cwd, ahora: () => reloj.t, programar: (fn) => { tick = fn; return () => { tick = async () => {}; }; },
    correr: o.correr ?? (async (a, tarea) => { corridas.push({ agente: a.nombre, tarea }); return `${a.nombre} listo`; }) });
  beats.onResultado((r) => resultados.push(r));
  await beats.inicial;  // la revisión al abrir ya vio los agentes a la hora t0
  return { cwd, beats, reloj, corridas, resultados, tick: () => tick(), avanzar: (ms: number) => { reloj.t += ms; return tick(); } };
}

it("cada 4h cuenta desde que se vio el agente y luego desde el último beat", async () => {
  const m = await montar({ a: md("cada 4h") });
  expect(m.corridas.length).toBe(0);
  await m.avanzar(4 * H); expect(m.corridas.length).toBe(1);
  await m.avanzar(3 * H); expect(m.corridas.length).toBe(1);
  await m.avanzar(H); expect(m.corridas.length).toBe(2);
  expect(m.beats.listar()[0].proximo).toBe(m.reloj.t + 4 * H);
  const estado = JSON.parse(await readFile(join(m.cwd, ".lucas", "beats.json"), "utf8"));
  expect(estado.a.hoy).toBe(2);
});

it("diario: con VS Code cerrado a la hora corre uno solo al reabrir", async () => {
  const m = await montar({ a: md("diario 09:00") });
  expect(m.corridas.length).toBe(0);            // son las 8:00
  await m.avanzar(H); expect(m.corridas.length).toBe(1);
  await m.avanzar(MIN()); expect(m.corridas.length).toBe(1);
  m.beats.detener();
  // cerrado tres días; reabre a las 08:00 del cuarto día
  const re = await montar({}, { cwd: m.cwd, t0: new Date(2026, 10, 30, 8, 0).getTime() });
  expect(re.corridas.length).toBe(1);
  await re.avanzar(30 * MIN()); expect(re.corridas.length).toBe(1);
  await re.avanzar(H); expect(re.corridas.length).toBe(2);  // el de hoy a las 9:00
});
const MIN = () => 60_000;

it("despues de: cadena que se corta a los 3 saltos", async () => {
  const m = await montar({ a: md("manual"), b: md("despues de a"), c: md("despues de b"), d: md("despues de c"), e: md("despues de d") });
  await m.beats.correrYa("a");
  expect(m.corridas.map((c) => c.agente)).toEqual(["a", "b", "c", "d"]);
  expect(m.resultados.find((r) => r.agente === "b")!.origen).toEqual({ agente: "a" });
  const hilo = await Hilo.leer(join(m.cwd, ".lucas", "hilos", "beat-b.jsonl"));
  expect(hilo[0]).toMatchObject({ t: "titulo", texto: "Beats de b" });
  expect(hilo.filter((e) => e.t === "mensaje").length).toBe(2);
});

it("despues de no corre si el anterior falló", async () => {
  const m = await montar({ a: md("manual"), b: md("despues de a") }, { correr: async (a) => { if (a.nombre === "a") throw new Error("boom"); return "ok"; } });
  await m.beats.correrYa("a");
  expect(m.resultados.map((r) => `${r.agente}:${r.estado}`)).toEqual(["a:error"]);
});

it("maxPorDia: al pasarse queda saltado-tope y no corre; se reinicia al día siguiente", async () => {
  const m = await montar({ a: md("manual", "max-por-dia: 2\n") });
  await m.beats.correrYa("a"); await m.beats.correrYa("a"); await m.beats.correrYa("a");
  expect(m.corridas.length).toBe(2);
  expect(m.resultados.at(-1)!.estado).toBe("saltado-tope");
  m.reloj.t += 24 * H;
  await m.beats.correrYa("a");
  expect(m.corridas.length).toBe(3);
});

it("pausado no corre programado y pausar reescribe solo esa línea", async () => {
  const m = await montar({ a: md("cada 1h", "pausado: true\nmodelo: haiku\n") });
  await m.avanzar(2 * H); expect(m.corridas.length).toBe(0);
  expect(m.beats.listar()[0].proximo).toBeUndefined();
  const cambio = vi.fn(); m.beats.onCambio(cambio);
  await m.beats.pausar("a", false);
  expect(await readFile(join(m.cwd, ".lucas", "squads", "_sueltos", "a", "AGENTS.md"), "utf8")).toBe(md("cada 1h", "pausado: false\nmodelo: haiku\n"));
  expect(cambio).toHaveBeenCalled();
  await m.tick(); expect(m.corridas.length).toBe(1);  // ya pasó más de 1h desde que se vio
});

it("un beat en curso no se duplica", async () => {
  let soltar: (() => void) | undefined;
  const m = await montar({ a: md("manual") }, { correr: () => new Promise((r) => { soltar = () => r("ok"); }) });
  const p1 = m.beats.correrYa("a");
  while (!soltar) await new Promise((r) => setTimeout(r, 10));  // espera a que correr() arranque de verdad
  await m.beats.correrYa("a");  // vuelve de una: ya corre
  expect(m.beats.listar()[0].ultimo!.estado).toBe("corriendo");
  soltar!(); await p1;
  expect(m.resultados.length).toBe(1);
});

it("despertar desde la herramienta pasa la nota y respeta el tope de cadena", async () => {
  const respuestas: string[] = [];
  const correr: CorrerBeat = async (a, tarea, { despertar }) => {
    if (a.nombre === "a") respuestas.push(await despertar("b", "mira esto"));
    if (a.nombre === "b") respuestas.push(await despertar("a", "otra vez"));
    return tarea;
  };
  const m = await montar({ a: md("manual"), b: md("manual") }, { correr });
  await m.beats.correrYa("a");
  expect(m.resultados.map((r) => r.agente)).toEqual(["a", "b", "a", "b"]);
  expect(m.resultados[1].origen).toEqual({ agente: "a", nota: "mira esto" });
  expect(m.resultados[1].resumen).toContain("Nota de a: mira esto");
  expect(respuestas.at(-1)).toMatch(/tope de cadena/);
});

it("crear escribe el .md y rechaza nombre repetido o inválido", async () => {
  const m = await montar({});
  const c = { nombre: "seo", motor: "claude" as const, modelo: "haiku", rol: "Revisas SEO.", tarea: "revisa", frecuencia: { tipo: "diario" as const, hora: "09:00" }, maxPorDia: 3 };
  await m.beats.crear(c);
  expect(m.beats.listar()[0]).toMatchObject({ nombre: "seo", modelo: "haiku", config: { frecuencia: { tipo: "diario", hora: "09:00" }, tarea: "revisa", maxPorDia: 3, pausado: false } });
  await expect(m.beats.crear(c)).rejects.toThrow(/Ya existe/);
  await expect(m.beats.crear({ ...c, nombre: "../x" })).rejects.toThrow(/no válido/);
  m.beats.detener();
});

it("los eventos del beat salen en vivo etiquetados con su hilo, mientras corre", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "beats-"));
  await mkdir(join(cwd, ".lucas", "squads", "_sueltos", "a"), { recursive: true });
  await writeFile(join(cwd, ".lucas", "squads", "_sueltos", "a", "AGENTS.md"), md("manual"));
  const vivos: { hilo: string; t: string }[] = [];
  let durante = 0;
  const beats = crearBeats({ cwd, programar: () => () => {}, alEvento: (hilo, e) => vivos.push({ hilo, t: e.t }),
    correr: async (a, _t, { emitir }) => { emitir({ t: "delta", de: a.nombre, texto: "hola", ts: 1 }); durante = vivos.length; return "listo"; } });
  await beats.correrYa("a");
  expect(durante).toBe(2);  // mensaje de entrada y delta, antes de terminar
  expect(vivos).toEqual([{ hilo: "beat-a.jsonl", t: "mensaje" }, { hilo: "beat-a.jsonl", t: "delta" }, { hilo: "beat-a.jsonl", t: "mensaje" }]);
});

import { it as it2, expect as expect2 } from "vitest";
it2("correrYa pasa la nota al prompt del beat", async () => {
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { crearBeats } = await import("../src/beats");
  const cwd = await mkdtemp(join(tmpdir(), "nota-"));
  const dir = join(cwd, ".lucas", "squads", "_sueltos", "x"); await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "AGENTS.md"), "---\nmotor: claude\nbeat: manual\n---\nAgente x.");
  await writeFile(join(dir, "HEARTBEAT.md"), "Revisa cosas.");
  let visto = "";
  const b = crearBeats({ cwd, programar: () => () => {}, correr: async (_a: any, tarea: string) => { visto = tarea; return "ok"; } } as any);
  await b.correrYa("x", "cuenta README.md");
  b.detener();
  expect2(visto).toContain("Es tu beat");
  expect2(visto).toContain("cuenta README.md");
});
