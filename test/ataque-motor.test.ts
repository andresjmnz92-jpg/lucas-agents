// test/ataque-motor.test.ts — los hallazgos del ataque al motor (beats, squads, migración)
import { it, expect, vi } from "vitest";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearBeats, type CorrerBeat } from "../src/beats";
import { cargarTodos, leerAgente, migrar, rotosMigracion } from "../src/lucas-dir";
import { crearEquipo, herramientasManager, listarEquipos } from "../src/equipos";

const md = (beat: string, extra = "") => `---\nmotor: claude\nbeat: ${beat}\ntarea: haz lo tuyo\n${extra}---\nEres un agente.\n`;
const SUELTOS = (cwd: string) => join(cwd, ".lucas", "squads", "_sueltos");
const espera = (ms = 30) => new Promise((r) => setTimeout(r, ms));

async function montar(agentes: Record<string, string>, o: { correr?: CorrerBeat; beatsJson?: string; avisar?: (t: string) => void } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "ataque-"));
  for (const [n, t] of Object.entries(agentes)) { await mkdir(join(SUELTOS(cwd), n), { recursive: true }); await writeFile(join(SUELTOS(cwd), n, "AGENTS.md"), t); }
  if (o.beatsJson !== undefined) await writeFile(join(cwd, ".lucas", "beats.json"), o.beatsJson);
  const corridas: string[] = [];
  const beats = crearBeats({ cwd, programar: () => () => {}, avisar: o.avisar,
    correr: o.correr ?? (async (a) => { corridas.push(a.nombre); return `${a.nombre} listo`; }) });
  await espera(50);
  return { cwd, beats, corridas };
}

it.each(["null", "{roto", "", "[1]", "{\"a\": 5}"])("1: beats.json corrupto (%j) se aparta y los beats siguen", async (contenido) => {
  const avisar = vi.fn();
  const m = await montar({ a: md("manual") }, { beatsJson: contenido, avisar });
  expect(() => m.beats.listar()).not.toThrow();
  await m.beats.correrYa("a");
  expect(m.corridas).toEqual(["a"]);
  const archivos = await readdir(join(m.cwd, ".lucas"));
  if (contenido !== "{\"a\": 5}") {
    expect(archivos.some((f) => f.startsWith("beats.json.roto-"))).toBe(true);
    expect(avisar).toHaveBeenCalledWith(expect.stringMatching(/beats\.json/));
  }
});

it("nota: si guardar falla se avisa una sola vez", async () => {
  const avisar = vi.fn();
  const m = await montar({ a: md("manual") }, { avisar });
  await mkdir(join(m.cwd, ".lucas", "beats.json"));  // una carpeta: writeFile falla
  await m.beats.correrYa("a"); await m.beats.correrYa("a");
  expect(avisar.mock.calls.filter(([t]) => /No pude guardar/.test(t))).toHaveLength(1);
});

it("2: migración con equipo.json roto salta lo roto, avisa y completa", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "migrar-roto-"));
  await cp(join(__dirname, "fixtures", "multiagente-viejo"), join(cwd, ".multiagente"), { recursive: true });
  await writeFile(join(cwd, ".multiagente", "equipos", "prueba", "equipo.json"), "{roto");
  expect(await migrar(cwd)).toBe(true);
  expect(await readdir(cwd)).toContain(".multiagente.migrado");
  expect((await cargarTodos(cwd)).map((a) => a.nombre).sort()).toEqual(["claude", "codex", "manager-prueba", "saludador-prueba", "seo"]);
  expect(rotosMigracion.get(cwd)!.join(" ")).toMatch(/equipo\.json/);
});

it("2: si la migración falla no se cachea el fallo y el reintento completa", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "migrar-reintento-"));
  await cp(join(__dirname, "fixtures", "multiagente-viejo"), join(cwd, ".multiagente"), { recursive: true });
  await mkdir(join(cwd, ".multiagente.migrado", "estorbo"), { recursive: true });  // el rename final falla
  await writeFile(join(cwd, ".multiagente.migrado", "estorbo", "x"), "x");
  await expect(migrar(cwd)).rejects.toThrow();
  await rm(join(cwd, ".multiagente.migrado"), { recursive: true });
  expect(await migrar(cwd)).toBe(true);
  expect(await readdir(cwd)).not.toContain(".multiagente");
  expect((await cargarTodos(cwd)).length).toBe(5);
});

async function squad(permiso: () => Promise<boolean>) {
  const cwd = await mkdtemp(join(tmpdir(), "tope-"));
  const beats = crearBeats({ cwd, programar: () => () => {}, correr: async () => "ok" });
  await crearEquipo(cwd, beats, { equipo: "s", mision: "Algo", frecuencia: { tipo: "manual" } });
  const manager = await leerAgente(join(cwd, ".lucas", "squads", "s", "manager-s"), "manager-s", "s");
  const h = Object.fromEntries(herramientasManager({ cwd, beats, manager, pedirPermiso: permiso, signal: new AbortController().signal, informar: () => {},
    asignar: (n, t) => beats.asignar(n, t, manager.nombre) }).map((t) => [t.name, t]));
  const usar = async (n: string, args: object) => ((await h[n].handler(args as never, {})).content[0] as { text: string }).text;
  const t = (n: string) => ({ nombre: n, motor: "claude", rol: "Dices hola.", heartbeat: "di hola", frecuencia: "manual", maxPorDia: 2 });
  return { cwd, beats, usar, t, h };
}

it("3: contrataciones en paralelo no pasan el tope de 6 (Manager incluido)", async () => {
  const { cwd, usar, t } = await squad(async () => { await espera(20); return true; });
  for (let i = 1; i <= 4; i++) expect(await usar("contratar", t(`t${i}`))).toMatch(/contratado/);
  const r = await Promise.all([usar("contratar", t("x1")), usar("contratar", t("x2")), usar("contratar", t("x3"))]);
  expect(r.filter((x) => /contratado/.test(x))).toHaveLength(1);
  expect((await cargarTodos(cwd)).filter((a) => a.equipo === "s")).toHaveLength(6);
});

it("10: el texto de contratar dice que el tope incluye al Manager", async () => {
  const { h } = await squad(async () => true);
  expect(h.contratar.description).toMatch(/6 por squad, incluyendo al Manager/);
});

it("4 y 6: archivar/borrar al agente mientras corre no recrea su carpeta", async () => {
  let cwd = "";
  const m = await montar({ a: md("manual") }, { correr: async () => {
    await rename(join(SUELTOS(cwd), "a"), join(cwd, ".lucas", "fuera-a"));
    return "hice algo";
  } });
  cwd = m.cwd;
  await m.beats.correrYa("a");
  expect(await readdir(SUELTOS(cwd))).not.toContain("a");
});

it("5: asignar respeta pausado (desde la herramienta y desde beats.asignar)", async () => {
  const respuestas: string[] = [];
  const m = await montar({ a: md("manual"), b: md("manual", "pausado: true\n") }, { correr: async (a, _t, c) => {
    if (a.nombre === "a") respuestas.push(await c.asignar("b", "haz algo"));
    return "ok";
  } });
  await m.beats.correrYa("a");
  expect(respuestas[0]).toMatch(/pausado/);
  expect(await m.beats.asignar("b", "haz", "x")).toMatch(/pausado/);
});

const nuevo = (nombre: string, extra: object = {}) => ({ nombre, motor: "claude" as const, rol: "Rol.", tarea: "haz", frecuencia: { tipo: "manual" as const }, maxPorDia: 2, ...extra });

it("7: despues de sí mismo y ciclo directo A↔B se rechazan al crear", async () => {
  const m = await montar({ a: md("despues de b") });
  await expect(m.beats.crear(nuevo("c", { frecuencia: { tipo: "despues", de: "c" } }))).rejects.toThrow(/sí mismo/);
  await expect(m.beats.crear(nuevo("b", { frecuencia: { tipo: "despues", de: "a" } }))).rejects.toThrow(/ciclo/);
});

it("8: crear valida el squad con el mismo regex que el nombre", async () => {
  const m = await montar({});
  await expect(m.beats.crear(nuevo("c", { equipo: "../../fuera" }))).rejects.toThrow(/no válido/);
  expect(await readdir(m.cwd)).not.toContain("fuera");
});

it("9: dos managers en un squad: ninguno desaparece y hay aviso; crear un segundo Manager falla", async () => {
  const m = await montar({});
  await m.beats.crear(nuevo("m1", { equipo: "s", manager: true }));
  await expect(m.beats.crear(nuevo("m2", { equipo: "s", manager: true }))).rejects.toThrow(/ya tiene Manager/);
  await mkdir(join(m.cwd, ".lucas", "squads", "s", "m2"), { recursive: true });
  await writeFile(join(m.cwd, ".lucas", "squads", "s", "m2", "AGENTS.md"), md("manual", "manager: true\n"));
  const [s] = await listarEquipos(m.cwd);
  expect([s.manager, ...s.miembros].sort()).toEqual(["m1", "m2"]);
  expect(s.aviso).toMatch(/dos Managers|2 Managers/);
});

it("11: jefe inexistente o despues de un fantasma se aceptan con aviso", async () => {
  const m = await montar({});
  expect((await m.beats.crear(nuevo("c", { jefe: "nadie" }))).join(" ")).toMatch(/nadie/);
  expect((await m.beats.crear(nuevo("d", { frecuencia: { tipo: "despues", de: "fantasma" } }))).join(" ")).toMatch(/fantasma/);
});

it("12: carpetas con nombre inválido no se cargan y se reportan como rotas", async () => {
  const m = await montar({ "bien": md("manual"), "mal nombre": md("manual") });
  const rotos: string[] = [];
  const todos = await cargarTodos(m.cwd, (n) => rotos.push(n));
  expect(todos.map((a) => a.nombre)).toEqual(["bien"]);
  expect(rotos).toEqual(["mal nombre"]);
});
