// test/herramientas-beats.test.ts
import { it, expect, vi } from "vitest";
import { herramientasBeats } from "../src/claude";
import type { Beats } from "../src/beats-tipos";

function montar(permiso: boolean) {
  const beats = { listar: vi.fn(() => [{ nombre: "seo", motor: "claude", modelo: "haiku", hoy: 1,
      config: { frecuencia: { tipo: "diario", hora: "09:00" }, tarea: "revisa", maxPorDia: 6, pausado: false },
      ultimo: { agente: "seo", inicio: 0, estado: "ok", resumen: "todo bien", hilo: "x", origen: "manual" } }]),
    crear: vi.fn(async () => {}), pausar: vi.fn(async () => {}), correrYa: vi.fn(async () => {}),
    onCambio: vi.fn(), onResultado: vi.fn(), detener: vi.fn() } as unknown as Beats;
  const pedir = vi.fn(async () => permiso);
  const h = Object.fromEntries(herramientasBeats(beats, pedir, "claude", new AbortController().signal).map((t) => [t.name, t]));
  const usar = async (n: string, args: object) => ((await h[n].handler(args as never, {})).content[0] as { text: string }).text;
  return { beats, pedir, usar };
}
const nuevo = { nombre: "seo", motor: "claude", modelo: "sonnet", rol: "Revisas SEO.", heartbeat: "revisa el sitio", frecuencia: "diario 09:00", maxPorDia: 2 };

it("crear pide permiso con detalle legible y luego crea", async () => {
  const { beats, pedir, usar } = montar(true);
  expect(await usar("crear_agente", nuevo)).toMatch(/creado/);
  expect(pedir).toHaveBeenCalledWith("claude", "crear_agente", "Crear agente seo · Claude sonnet · todos los días 09:00 · máx 2/día · heartbeat: revisa el sitio", expect.anything());
  const { heartbeat: tarea, ...resto } = nuevo;
  expect(beats.crear).toHaveBeenCalledWith({ ...resto, tarea, frecuencia: { tipo: "diario", hora: "09:00" } });
});

it("crear y correr denegados no tocan Beats", async () => {
  const { beats, usar } = montar(false);
  expect(await usar("crear_agente", nuevo)).toBe("El usuario lo denegó");
  expect(await usar("correr_agente", { nombre: "seo" })).toBe("El usuario lo denegó");
  expect(beats.crear).not.toHaveBeenCalled();
  expect(beats.correrYa).not.toHaveBeenCalled();
});

it("frecuencia inválida devuelve error sin pedir permiso", async () => {
  const { pedir, usar } = montar(true);
  expect(await usar("crear_agente", { ...nuevo, frecuencia: "a veces" })).toMatch(/^Error: .*beat/);
  expect(pedir).not.toHaveBeenCalled();
});

it("listar y pausar no piden permiso; correr devuelve el último resultado", async () => {
  const { beats, pedir, usar } = montar(true);
  expect(JSON.parse(await usar("listar_agentes", {}))[0]).toMatchObject({ nombre: "seo", frecuencia: "todos los días 09:00", ultimo: { estado: "ok" } });
  expect(await usar("pausar_agente", { nombre: "seo", pausado: true })).toBe("seo pausado.");
  expect(beats.pausar).toHaveBeenCalledWith("seo", true);
  expect(pedir).not.toHaveBeenCalled();
  expect(await usar("correr_agente", { nombre: "seo" })).toBe("ok: todo bien");
});
