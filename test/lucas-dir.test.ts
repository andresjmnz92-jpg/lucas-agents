// test/lucas-dir.test.ts
import { it, expect } from "vitest";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { acortarPrompts, anotarMemoria, cargarTodos, corto, cortarOracion, memoriaReciente, migrar, rutaMemoria } from "../src/lucas-dir";
import { crearBeats } from "../src/beats";
import { listarEquipos, leerInbox } from "../src/equipos";

async function arbol(d: string, base = d): Promise<string[]> {
  const r: string[] = [];
  for (const e of await readdir(d, { withFileTypes: true }))
    if (e.isDirectory()) r.push(...await arbol(join(d, e.name), base)); else r.push(relative(base, join(d, e.name)).replace(/\\/g, "/"));
  return r.sort();
}

it("migra .multiagente/ a .lucas/ y deja el original en .multiagente.migrado", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "migrar-"));
  await cp(join(__dirname, "fixtures", "multiagente-viejo"), join(cwd, ".multiagente"), { recursive: true });
  expect(await migrar(cwd)).toBe(true);
  expect(await arbol(join(cwd, ".lucas"))).toEqual([
    "beats.json", "hilos/beat-seo.jsonl", "lucas/claude/AGENTS.md", "lucas/codex/AGENTS.md",
    "squads/_sueltos/seo/AGENTS.md", "squads/_sueltos/seo/HEARTBEAT.md",
    "squads/prueba/SQUAD.md", "squads/prueba/inbox.jsonl",
    "squads/prueba/manager-prueba/AGENTS.md", "squads/prueba/manager-prueba/HEARTBEAT.md",
    "squads/prueba/saludador-prueba/AGENTS.md", "squads/prueba/saludador-prueba/HEARTBEAT.md",
  ]);
  expect(await readFile(join(cwd, ".lucas", "squads", "prueba", "manager-prueba", "AGENTS.md"), "utf8")).toBe(
    "---\nmotor: claude\nmodelo: haiku\npermisos: solo-lectura\nbeat: manual\nmax-por-dia: 6\npausado: false\nsquad: prueba\nmanager: true\n---\nEres el Manager del equipo \"prueba\".\n");
  expect(await readFile(join(cwd, ".lucas", "squads", "_sueltos", "seo", "HEARTBEAT.md"), "utf8")).toBe("Revisa las páginas nuevas.\n");
  expect(await readFile(join(cwd, ".lucas", "squads", "_sueltos", "seo", "AGENTS.md"), "utf8")).not.toMatch(/Tarea del beat/);
  expect(await readdir(join(cwd, ".multiagente.migrado", "agentes"))).toHaveLength(5);  // el original, intacto
  expect(await readdir(cwd)).not.toContain(".multiagente");

  const todos = await cargarTodos(cwd);
  expect(todos.map((a) => a.nombre).sort()).toEqual(["claude", "codex", "manager-prueba", "saludador-prueba", "seo"]);
  expect(todos.find((a) => a.nombre === "seo")).toMatchObject({ beat: { tarea: "Revisa las páginas nuevas.", pausado: true } });
  expect(await listarEquipos(cwd)).toMatchObject([{ nombre: "prueba", mision: "Saludar.", manager: "manager-prueba", miembros: ["saludador-prueba"] }]);
  expect(await readFile(join(cwd, ".lucas", "squads", "prueba", "SQUAD.md"), "utf8")).toMatch(/## Plan\n1\. Contratar a saludador-prueba/);
  expect(await leerInbox(cwd, "prueba")).toHaveLength(1);
}, 15_000);  // copia y renombra un árbol real en disco: ~0,3 s en reposo, hasta 5 s con la suite en paralelo en Windows

it("no migra si ya hay .lucas/ o si no hay nada viejo", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "migrar-"));
  expect(await migrar(cwd)).toBe(false);
  const otro = await mkdtemp(join(tmpdir(), "migrar-"));
  await mkdir(join(otro, ".multiagente", "agentes"), { recursive: true });
  await mkdir(join(otro, ".lucas"));
  expect(await migrar(otro)).toBe(false);
  expect(await readdir(otro)).toContain(".multiagente");
});

it("corto: hasta 5 líneas y 500 caracteres", () => {
  expect(() => corto("rol", "a\nb\nc\nd\ne")).not.toThrow();
  expect(() => corto("rol", "a\nb\nc\nd\ne\nf")).toThrow(/rol demasiado largo/);
  expect(() => corto("rol", "x".repeat(501))).toThrow(/501 caracteres/);
});

it("el beat lee la memoria de ayer y hoy y anota su resultado en la de hoy", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "memoria-")), dir = join(cwd, ".lucas", "squads", "_sueltos", "a");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "AGENTS.md"), "---\nmotor: claude\nbeat: manual\n---\nEres a.\n");
  await writeFile(join(dir, "HEARTBEAT.md"), "Saluda.\n");
  await writeFile(join(dir, "SOUL.md"), "Alegre.\n");
  const t = new Date(2026, 10, 27, 10, 0).getTime();
  await anotarMemoria(dir, "ayer saludé", t - 86_400_000);
  const vistas: { instr: string; tarea: string }[] = [];
  const beats = crearBeats({ cwd, ahora: () => t, programar: () => () => {}, correr: async (a, tarea) => { vistas.push({ instr: a.instrucciones, tarea }); return "hola\nplan: volver mañana"; } });
  await beats.correrYa("a");
  expect(vistas[0].instr).toBe("Eres a.\n\nAlegre.");
  expect(vistas[0].tarea).toMatch(/^Saluda\.\n\nTu memoria \(.*2026-11-27\.md\):\n### 2026-11-26\n- 10:00 ayer saludé/);
  expect(await readFile(rutaMemoria(dir, t), "utf8")).toBe("- 10:00 hola plan: volver mañana\n");
  expect(await memoriaReciente(dir, t)).toMatch(/### 2026-11-26[\s\S]*### 2026-11-27/);
});

const plantillas = join(__dirname, "..", "plantillas");
const LARGO = "Eres el SEO de la tienda. " + "Revisa cada página y anota todo lo que veas raro en el título, la descripción y los enlaces. ".repeat(8);
async function armar() {
  const cwd = await mkdtemp(join(tmpdir(), "acortar-"));
  const lucas = join(cwd, ".lucas", "lucas", "claude"), suelto = join(cwd, ".lucas", "squads", "_sueltos", "seo"), corta = join(cwd, ".lucas", "squads", "s", "corta");
  for (const d of [lucas, suelto, corta]) await mkdir(d, { recursive: true });
  await writeFile(join(lucas, "AGENTS.md"), `---\nmotor: claude\nmodelo: opus\norquestador: true\npermisos: editar\n---\n${LARGO}\n`);
  await writeFile(join(suelto, "AGENTS.md"), `---\nmotor: claude\nbeat: manual\n---\n${LARGO}\n`);
  await writeFile(join(suelto, "HEARTBEAT.md"), LARGO + "\n");
  await writeFile(join(corta, "AGENTS.md"), "---\nmotor: claude\n---\nEres corta.\n");
  await writeFile(join(corta, "HEARTBEAT.md"), "Saluda.\n");
  return { cwd, lucas, suelto, corta };
}

it("acortar: Lucas vuelve a la plantilla con su cabecera; squads y sueltos se resumen con haiku; respalda y no toca los cortos", async () => {
  const { cwd, lucas, suelto, corta } = await armar();
  const pedidos: string[] = [];
  expect(await acortarPrompts(cwd, plantillas, async (_t, k) => { pedidos.push(k); return "Revisa el SEO de la tienda."; })).toBe(2);
  const nuevo = await readFile(join(lucas, "AGENTS.md"), "utf8"), plantilla = await readFile(join(plantillas, "claude.md"), "utf8");
  expect(nuevo.split("---\n")[1]).toBe("motor: claude\nmodelo: opus\norquestador: true\npermisos: editar\n");
  expect(nuevo.split("---\n")[2]).toBe(plantilla.replace(/\r\n/g, "\n").split("---\n")[2]);
  expect(await readFile(join(lucas, "AGENTS.largo.md"), "utf8")).toContain(LARGO);
  expect(await readFile(join(suelto, "AGENTS.md"), "utf8")).toBe("---\nmotor: claude\nbeat: manual\n---\nRevisa el SEO de la tienda.\n");
  expect(await readFile(join(suelto, "HEARTBEAT.md"), "utf8")).toBe("Revisa el SEO de la tienda.\n");
  expect(await readFile(join(suelto, "AGENTS.largo.md"), "utf8")).toContain(LARGO);
  expect(await readFile(join(suelto, "HEARTBEAT.largo.md"), "utf8")).toBe(LARGO + "\n");
  expect(pedidos.sort()).toEqual(["heartbeat", "rol"]);
  expect((await readdir(corta)).sort()).toEqual(["AGENTS.md", "HEARTBEAT.md"]);
});

it("acortar: si haiku falla o devuelve algo largo, corta por la última oración completa", async () => {
  for (const resumir of [async () => { throw new Error("sin haiku"); }, async () => LARGO]) {
    const { cwd, suelto } = await armar();
    await acortarPrompts(cwd, plantillas, resumir);
    const rol = (await readFile(join(suelto, "AGENTS.md"), "utf8")).split("---\n")[2].trim();
    expect(rol.length).toBeLessThanOrEqual(500);
    expect(rol).toMatch(/\.$/);
    expect(LARGO).toContain(rol);
  }
  expect(cortarOracion("Hola. " + "x".repeat(600))).toBe("Hola.");
});

it("acortar: una sola vez por agente (si existe el .largo.md no vuelve a tocar)", async () => {
  const { cwd, suelto } = await armar();
  expect(await acortarPrompts(cwd, plantillas, async () => "Corto.")).toBe(2);
  await writeFile(join(suelto, "AGENTS.md"), `---\nmotor: claude\nbeat: manual\n---\n${LARGO}\n`);  // el usuario lo vuelve a alargar
  expect(await acortarPrompts(cwd, plantillas, async () => "Otro.")).toBe(0);
  expect(await readFile(join(suelto, "AGENTS.md"), "utf8")).toContain(LARGO);
  expect(await readFile(join(suelto, "AGENTS.largo.md"), "utf8")).toContain(LARGO);
});
