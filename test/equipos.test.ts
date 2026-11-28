// test/equipos.test.ts
import { it, expect, vi } from "vitest";
import { mkdtemp, mkdir, readdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsearAgente } from "../src/agentes";
import { leerAgente } from "../src/lucas-dir";
import { crearBeats } from "../src/beats";
import { archivarSquad, crearEquipo, despedir, herramientasEquipos, herramientasManager, leerInbox, listarEquipos } from "../src/equipos";
import { Sesion, modeloAlCrear, resolverModelo, type Prefs } from "../src/sesion";
import { herramientasBeats, type ModeloAlCrear } from "../src/claude";
import { PuenteEquipos } from "../src/equipos-vista";
import type { Beats } from "../src/beats-tipos";
import type { Resolver } from "../src/motor";
import type { Evento } from "../src/hilo";

const md = (extra: string) => `---\nmotor: claude\nbeat: manual\ntarea: trabaja\n${extra}---\nRol.\n`;

async function montar(permiso = true, extra: { resolver?: Resolver; alCrear?: ModeloAlCrear } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "equipos-"));
  const dir = join(cwd, ".lucas", "squads", "contenido");
  await mkdir(join(cwd, ".lucas", "squads", "ventas", "otro"), { recursive: true });
  await writeFile(join(cwd, ".lucas", "squads", "ventas", "otro", "AGENTS.md"), md("squad: ventas\njefe: manager-ventas\n"));
  const beats = crearBeats({ cwd, programar: () => () => {}, correr: async (a, t, c) => `${a.nombre} hizo: ${t}${c.elegido?.modelo ? ` con ${c.elegido.modelo}` : ""}` });
  await crearEquipo(cwd, beats, { equipo: "contenido", mision: "Escribir posts", frecuencia: { tipo: "diario", hora: "09:00" } });
  const manager = await leerAgente(join(dir, "manager-contenido"), "manager-contenido", "contenido");
  const pedir = vi.fn(async () => permiso), informar = vi.fn();
  const h = Object.fromEntries(herramientasManager({ cwd, beats, manager, pedirPermiso: pedir, signal: new AbortController().signal, informar, ...extra,
    asignar: (n, t, m) => beats.asignar(n, t, manager.nombre, 1, m) }).map((t) => [t.name, t]));
  const usar = async (n: string, args: object) => ((await h[n].handler(args as never, {})).content[0] as { text: string }).text;
  return { cwd, dir, beats, manager, pedir, informar, usar };
}
const trabajador = (n: string) => ({ nombre: n, motor: "claude", modelo: "haiku", rol: "Dices hola.", heartbeat: "di hola", frecuencia: "manual", maxPorDia: 2 });

it("parsea jefe, equipo y rol-manager", () => {
  const a = parsearAgente("seo", md("jefe: manager-x\nequipo: x\nrol-manager: true\n"));
  expect(a).toMatchObject({ jefe: "manager-x", equipo: "x", manager: true });
  expect(parsearAgente("b", md("")).manager).toBeUndefined();
});

it("crear equipo deja al Manager con beat diario y la misión", async () => {
  const { cwd, manager } = await montar();
  expect(manager).toMatchObject({ manager: true, equipo: "contenido", beat: { frecuencia: { tipo: "diario", hora: "09:00" } } });
  expect(manager.beat!.tarea).toMatch(/decide qué gente necesitas/);
  expect((await listarEquipos(cwd)).find((e) => e.nombre === "contenido")).toMatchObject({ mision: "Escribir posts", manager: "manager-contenido", miembros: [] });
});

it("contratar pide aprobación con el detalle y crea con jefe y equipo", async () => {
  const { dir, pedir, usar } = await montar();
  expect(await usar("contratar", { ...trabajador("hola"), porque: "para saludar" })).toMatch(/contratado/);
  expect(pedir).toHaveBeenCalledWith("manager-contenido", "contratar", expect.stringMatching(/hola.*contenido.*heartbeat: di hola.*porqué: para saludar/), expect.anything());
  expect(await leerAgente(join(dir, "hola"), "hola", "contenido")).toMatchObject({ jefe: "manager-contenido", equipo: "contenido" });
  expect(await readFile(join(dir, "hola", "HEARTBEAT.md"), "utf8")).toBe("di hola\n");
});

it("contratar denegado no crea nada", async () => {
  const { dir, usar } = await montar(false);
  expect(await usar("contratar", trabajador("hola"))).toBe("El usuario lo denegó");
  expect(await readdir(dir)).not.toContain("hola");
});

it("contratar respeta el tope de 6 por equipo (Manager incluido)", async () => {
  const { usar, pedir } = await montar();
  for (let i = 1; i <= 5; i++) expect(await usar("contratar", trabajador(`t${i}`))).toMatch(/contratado/);
  expect(await usar("contratar", trabajador("t6"))).toMatch(/tope 6/);
  expect(pedir).toHaveBeenCalledTimes(5);
});

it("asignar corre a alguien del equipo y rechaza a los de otro", async () => {
  const { usar } = await montar();
  await usar("contratar", trabajador("hola"));
  expect(await usar("asignar", { agente: "hola", tarea: "saluda" })).toMatch(/^hola hizo: di hola\n\nNota de manager-contenido: saluda/);
  expect(await usar("asignar", { agente: "otro", tarea: "x" })).toMatch(/no es de tu squad/);
});

it("informar deja la entrada en el inbox y avisa", async () => {
  const { cwd, usar, informar } = await montar();
  expect(await usar("informar", { resumen: "Todo listo" })).toMatch(/enviado/);
  expect(await leerInbox(cwd, "contenido")).toMatchObject([{ equipo: "contenido", de: "manager-contenido", texto: "Todo listo" }]);
  expect(informar).toHaveBeenCalledOnce();
  expect((await listarEquipos(cwd)).find((e) => e.nombre === "contenido")!.inbox).toHaveLength(1);
});

it("plan va en SQUAD.md debajo de la misión", async () => {
  const { cwd, usar } = await montar();
  await usar("plan", { texto: "1. Contratar a hola" });
  expect(await readFile(join(cwd, ".lucas", "squads", "contenido", "SQUAD.md"), "utf8")).toBe("# contenido\n\nEscribir posts\n\n## Plan\n1. Contratar a hola\n");
  expect((await listarEquipos(cwd)).find((e) => e.nombre === "contenido")!.mision).toBe("Escribir posts");
});

it("despedir archiva la carpeta sin borrarla; archivar squad mueve el squad entero", async () => {
  const { cwd } = await montar();
  await despedir(cwd, "otro");
  expect(await readdir(join(cwd, ".lucas", "squads", "ventas"))).not.toContain("otro");
  const [archivado] = await readdir(join(cwd, ".lucas", "archivados"));
  expect(archivado).toMatch(/^otro-\d+$/);
  expect(await readFile(join(cwd, ".lucas", "archivados", archivado, "AGENTS.md"), "utf8")).toMatch(/squad: ventas/);
  await archivarSquad(cwd, "contenido");
  expect(await readdir(join(cwd, ".lucas", "squads"))).not.toContain("contenido");
  expect((await readdir(join(cwd, ".lucas", "archivados"))).some((d) => /^squad-contenido-\d+$/.test(d))).toBe(true);
});

it("rol, heartbeat y misión largos se rechazan con un error que pide acortar", async () => {
  const { usar, pedir } = await montar();
  expect(await usar("contratar", { ...trabajador("largo"), rol: "x".repeat(501) })).toMatch(/^Error: rol demasiado largo.*Acórtalo/);
  expect(await usar("contratar", { ...trabajador("largo"), heartbeat: "a\nb\nc\nd\ne\nf" })).toMatch(/heartbeat demasiado largo \(\d+ caracteres, 6 líneas\)/);
  expect(pedir).not.toHaveBeenCalled();
  const beats = { crear: vi.fn() } as unknown as Beats, cwd = await mkdtemp(join(tmpdir(), "equipos-"));
  const [crear] = herramientasEquipos({ cwd, beats, pedirPermiso: pedir, de: "claude", signal: new AbortController().signal });
  expect(((await crear.handler({ squad: "s", mision: "m".repeat(400) } as never, {})).content[0] as { text: string }).text).toMatch(/mision demasiado largo/);
  expect(beats.crear).not.toHaveBeenCalled();
});

it("@agente-con-beat creado después de abrir la sesión le llega directo", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "sesion-beat-"));
  const eventos: Evento[] = [];
  const s = await Sesion.crear({ cwd, plantillas: join(__dirname, "..", "plantillas"), tope: 5, emitir: (e) => eventos.push(e),
    pedirPermiso: async () => true, ejecutor: async (a, t) => `${a.nombre}: ${t}`, orquestar: async (t) => `orq: ${t}` });
  await mkdir(join(cwd, ".lucas", "squads", "_sueltos", "seo"), { recursive: true });
  await writeFile(join(cwd, ".lucas", "squads", "_sueltos", "seo", "AGENTS.md"), md(""));
  await s.recargarAgentes();
  await s.turno("@seo revisa", []);
  expect(eventos.filter((e) => e.t === "mensaje").map((e: any) => `${e.de}>${e.para}:${e.texto}`)).toEqual(["usuario>seo:revisa", "seo>usuario:seo: revisa"]);
});

const lista = [{ value: "haiku", nombre: "Haiku" }, { value: "opus", nombre: "Opus" }];
function reglas(eleccion: Prefs["eleccion"], elige?: string) {
  const preguntar = vi.fn(async () => elige);
  const o = { prefs: () => ({ eleccion }), modelos: async () => lista, clasificar: async () => "profundo" as const };
  return { preguntar, alCrear: modeloAlCrear(o, preguntar), resolver: resolverModelo({ ...o, preguntarModelo: preguntar }) };
}
const modeloDe = async (dir: string, n: string) => (await leerAgente(join(dir, n), n)).modelo;

it("contratar: fuera de catálogo se ignora; en Fijo un modelo válido se respeta", async () => {
  const { dir, usar } = await montar(true, reglas("lucas"));
  await usar("contratar", { ...trabajador("hola"), modelo: "inventado" });
  expect(await modeloDe(dir, "hola")).toBeUndefined();
  const f = await montar(true, reglas("fijo"));
  await f.usar("contratar", { ...trabajador("fijo"), modelo: "opus" });
  expect(await modeloDe(f.dir, "fijo")).toBe("opus");
});

it("Preguntarme al crear propone el clasificado y cancelar no crea nada", async () => {
  const x = reglas("preguntar");
  const { dir, usar } = await montar(true, x);
  expect(await usar("contratar", { ...trabajador("chao"), modelo: undefined })).toMatch(/no eligió/);
  expect(x.preguntar).toHaveBeenCalledWith("manager-contenido", "chao", "di hola", "opus", lista, expect.anything());
  expect(await readdir(dir)).not.toContain("chao");
  const y = reglas("preguntar", "haiku"), m = await montar(true, y);
  await m.usar("contratar", { ...trabajador("si"), modelo: undefined });
  expect(await modeloDe(m.dir, "si")).toBe("haiku");
});

it("asignar sigue la regla de pedir_a: modelo del turno en Lucas, ignorado en Fijo", async () => {
  const { usar } = await montar(true, reglas("lucas"));
  await usar("contratar", trabajador("hola"));
  expect(await usar("asignar", { agente: "hola", tarea: "saluda", modelo: "opus" })).toMatch(/con opus$/);
  const f = await montar(true, reglas("fijo"));
  await f.usar("contratar", trabajador("hola"));
  expect(await f.usar("asignar", { agente: "hola", tarea: "saluda", modelo: "opus" })).not.toMatch(/con opus/);
});

it("crear_agente y crear_squad usan la misma regla al crear", async () => {
  const beats = { crear: vi.fn(async () => {}) } as unknown as Beats, signal = new AbortController().signal, pedir = vi.fn(async () => true);
  const usar = async (h: { name: string; handler: unknown }[], n: string, args: object) =>
    (((await (h.find((t) => t.name === n)!.handler as (a: never, x: object) => Promise<{ content: { text: string }[] }>)(args as never, {})).content[0]).text);
  const fijo = reglas("fijo").alCrear;
  await usar(herramientasBeats(beats, pedir, "claude", signal, "", fijo), "crear_agente",
    { nombre: "a", motor: "claude", modelo: "opus", rol: "r", heartbeat: "t", frecuencia: "manual", maxPorDia: 1 });
  expect(beats.crear).toHaveBeenLastCalledWith(expect.objectContaining({ modelo: "opus" }));
  await usar(herramientasBeats(beats, pedir, "claude", signal, "", fijo), "crear_agente",
    { nombre: "b", motor: "claude", modelo: "inventado", rol: "r", heartbeat: "t", frecuencia: "manual", maxPorDia: 1 });
  expect(beats.crear).toHaveBeenLastCalledWith(expect.objectContaining({ modelo: undefined }));
  const p = reglas("preguntar");
  expect(await usar(herramientasBeats(beats, pedir, "claude", signal, "", p.alCrear), "crear_agente",
    { nombre: "c", motor: "claude", rol: "r", heartbeat: "t", frecuencia: "manual", maxPorDia: 1 })).toMatch(/no eligió/);
  const cwd = await mkdtemp(join(tmpdir(), "equipos-"));
  expect(await usar(herramientasEquipos({ cwd, beats, pedirPermiso: pedir, de: "claude", signal, alCrear: p.alCrear }), "crear_squad",
    { squad: "e", mision: "m" })).toMatch(/no eligió/);
  expect(p.preguntar).toHaveBeenLastCalledWith("claude", "manager-e", "m", "opus", lista, expect.anything());
  expect(beats.crear).toHaveBeenCalledTimes(2);
});

it("desde el pop-up, el permiso y la tarjeta de modelo salen en el pop-up", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "equipos-")), beats = { crear: vi.fn() } as unknown as Beats;
  const emitirPopup = vi.fn(), permisoCon = vi.fn(() => vi.fn(async () => true)), alCrear = vi.fn(() => vi.fn(async () => ({})));
  const p = new PuenteEquipos({ cwd, beats, enviar: () => {}, pedirPermiso: vi.fn(), permisoCon, alCrear,
    abrir: async () => {}, confirmar: async () => true, notificar: () => {} });
  p.herramientas(parsearAgente("claude", "---\nmotor: claude\norquestador: true\n---\nx\n"), new AbortController().signal, undefined, emitirPopup);
  expect(permisoCon).toHaveBeenCalledWith(emitirPopup);
  expect(alCrear).toHaveBeenCalledWith(emitirPopup);
});
