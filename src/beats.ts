// src/beats.ts — motor de beats: el agente se despierta, hace su tarea, deja el resultado y duerme.
import { basename, join } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { parsearAgente, type Agente } from "./agentes";
import { anotarMemoria, archivoBeats, cargarTodos, corto, dirHilos as hilosDe, dirSquad, memoriaReciente, migrar, rutaMemoria, SUELTOS } from "./lucas-dir";
import { Hilo } from "./hilo";
import type { Evento } from "./hilo";
import { SesionClaude, type HerramientaSdk } from "./claude";
import { correrCodex } from "./codex";
import { argsHooksCodex, lineasCodex } from "./extras";
import type { Beats, Frecuencia, InfoAgenteBeat, ResultadoBeat } from "./beats-tipos";
import type { MotorId } from "./cuentas";
import type { ModeloElegido } from "./motor";
import { t } from "../media/i18n";

/** Corre un turno del agente sin nadie mirando. `despertar` solo lo usan los agentes Claude. */
export type CorrerBeat = (agente: Agente, tarea: string, ctx: { emitir: (e: Evento) => void; signal: AbortSignal;
  despertar: (agente: string, nota: string) => Promise<string>;
  asignar: Asignar; elegido?: ModeloElegido }) => Promise<string>;
/** `m`: modelo/razonamiento ya validados para ese turno (como pedir_a); etiqueta va en el mensaje del hilo. */
export type Asignar = (agente: string, tarea: string, m?: ModeloElegido & { etiqueta?: string }) => Promise<string>;
/** Herramientas MCP extra para un agente (las del Manager); `asignar` corre a otro y respeta la cadena anti-bucle. */
export type HerramientasDe = (a: Agente, ctx: { signal: AbortSignal; asignar: Asignar }) => HerramientaSdk[];

const MAX_CADENA = 3;
const MINUTO = 60_000;
interface Estado { ultimo?: ResultadoBeat; programado?: number; dia?: string; hoy: number }

const diaDe = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/** La última hora HH:MM local que ya pasó (hoy o ayer). */
function slotDiario(hora: string, ahora: number): number {
  const [h, m] = hora.split(":").map(Number);
  const d = new Date(ahora); d.setHours(h, m, 0, 0);
  if (d.getTime() > ahora) d.setDate(d.getDate() - 1);
  return d.getTime();
}
const textoFrecuencia = (f: Frecuencia) => f.tipo === "manual" ? "manual" : f.tipo === "cada" ? `cada ${f.horas}h`
  : f.tipo === "diario" ? `diario ${f.hora}` : `despues de ${f.de}`;

export function crearBeats(o: {
  cwd: string;
  env?: (motor: MotorId) => Promise<Record<string, string>>;
  ahora?: () => number;
  /** Programa la revisión periódica; devuelve cómo cancelarla. Las pruebas lo reemplazan. */
  programar?: (fn: () => Promise<void>, cadaMs: number) => () => void;
  correr?: CorrerBeat;
  /** "Lucas decide": modelo para un agente nuevo sin modelo, clasificando su tarea una sola vez; queda en el .md. */
  elegirModelo?: (motor: MotorId, tarea: string) => Promise<string | undefined>;
  herramientasDe?: HerramientasDe;
  /** Cada evento de un beat, además de al archivo, sale en vivo etiquetado con su hilo (`beat-<agente>.jsonl`) para el pop-up. */
  alEvento?: (hilo: string, e: Evento) => void;
  /** Avisos para el usuario (beats.json roto, no se pudo guardar). */
  avisar?: (texto: string) => void;
}): Beats {
  const ahora = o.ahora ?? Date.now;
  const dirHilos = hilosDe(o.cwd);
  const archivoEstado = archivoBeats(o.cwd);
  const correr = o.correr ?? correrReal(o.cwd, o.env, o.herramientasDe);
  let agentes: Agente[] = [];
  let estados: Record<string, Estado> = {};
  const enCurso = new Set<string>();
  const abort = new AbortController();
  const cambios: (() => void)[] = [], resultados: ((r: ResultadoBeat) => void)[] = [];
  const avisar = () => cambios.forEach((f) => f());
  let guardando = Promise.resolve(), avisoGuardar = false;
  const guardar = () => (guardando = guardando.then(() => writeFile(archivoEstado, JSON.stringify(estados, null, 2), "utf8")).catch((e) => {
    if (!avisoGuardar) { avisoGuardar = true; o.avisar?.(t("m.beats.guardar", { f: archivoEstado, x: (e as Error).message })); }
  }));

  async function cargar() {
    agentes = (await cargarTodos(o.cwd)).filter((a) => a.beat);
  }
  const listo = (async () => {
    await migrar(o.cwd).catch((e) => o.avisar?.(t("m.beats.migrar", { x: (e as Error).message })));
    const texto = await readFile(archivoEstado, "utf8").catch(() => undefined);
    let v: unknown;
    try { v = texto === undefined ? {} : JSON.parse(texto); } catch { /* roto: se aparta abajo */ }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      estados = Object.fromEntries(Object.entries(v).filter(([, e]) => e && typeof e === "object" && !Array.isArray(e)));
    } else {  // vacío, "null", JSON inválido o un array: se aparta y se arranca de cero
      const aparte = `${archivoEstado}.roto-${new Date(ahora()).toISOString().replace(/[:.]/g, "-")}`;
      await rename(archivoEstado, aparte).catch(() => {});
      o.avisar?.(t("m.beats.roto", { a: basename(aparte) }));
    }
    await cargar();
  })();

  const estado = (n: string): Estado => {
    const e = (estados[n] ??= { hoy: 0, programado: ahora() });  // recién visto: cuenta desde ya, no corre de una
    if (e.dia !== diaDe(ahora())) { e.dia = diaDe(ahora()); e.hoy = 0; }
    return e;
  };
  /** Cuándo toca el próximo beat programado (puede ser en el pasado = ya). */
  function proximo(a: Agente): number | undefined {
    const f = a.beat!.frecuencia, e = estado(a.nombre);
    if (a.beat!.pausado) return undefined;
    if (f.tipo === "cada") return (e.ultimo?.inicio ?? e.programado ?? ahora()) + f.horas * 3600_000;
    if (f.tipo === "diario") {
      const slot = slotDiario(f.hora, ahora());
      if ((e.programado ?? 0) < slot) return ahora();
      const d = new Date(slot); d.setDate(d.getDate() + 1); return d.getTime();
    }
    return undefined;
  }

  async function beat(nombre: string, origen: ResultadoBeat["origen"], nota: string | undefined, profundidad: number, m?: ModeloElegido & { etiqueta?: string }): Promise<string> {
    const a = agentes.find((x) => x.nombre === nombre);
    if (!a) return t("m.beat.noagente", { n: nombre });
    if (enCurso.has(nombre)) return t("m.beat.encurso", { n: nombre });
    const e = estado(nombre);
    const hilo = new Hilo(join(dirHilos, `beat-${nombre}.jsonl`));
    const r: ResultadoBeat = { agente: nombre, inicio: ahora(), estado: "corriendo", resumen: "", hilo: hilo.archivo, origen };
    if (origen === "programado") e.programado = r.inicio;
    if (e.hoy >= a.beat!.maxPorDia) {
      Object.assign(r, { estado: "saltado-tope", fin: r.inicio, resumen: t("m.beat.tope", { n: a.beat!.maxPorDia }) });
      e.ultimo = r; await guardar(); avisar(); resultados.forEach((f) => f(r));
      return r.resumen;
    }
    enCurso.add(nombre); e.hoy++; e.ultimo = r; await guardar(); avisar();
    if (!(await Hilo.leer(hilo.archivo)).length) await hilo.agregar({ t: "titulo", texto: t("m.beat.titulo", { n: nombre }), ts: ahora() });
    const quien = typeof origen === "object" ? origen.agente : origen === "manual" ? "usuario" : "beat";
    const memoria = a.dir ? await memoriaReciente(a.dir, ahora()) : "";
    // El Manager lee en cada beat el brief completo del squad (misión y plan), que no cabe en su rol corto.
    const squad = a.manager && a.equipo ? (await readFile(join(dirSquad(o.cwd, a.equipo), "SQUAD.md"), "utf8").catch(() => "")).trim() : "";
    const tarea = (nota ? `${a.beat!.tarea}\n\n${t("m.beat.nota", { q: quien === "usuario" ? t("m.usuario") : quien, x: nota })}` : a.beat!.tarea) + (!a.dir ? ""
      : `${memoria ? `\n\n${t("m.beat.memoria", { r: rutaMemoria(a.dir, ahora()) })}\n${memoria}` : ""}\n\n${t("m.beat.final")}`)
      + (squad ? `\n\n${t("m.beat.squad")}\n${squad}` : "") + `\n\n${t("m.beat.ahora")}`;
    const despertados: Promise<void>[] = [];
    const despertar = async (otro: string, n: string) => {
      const b = agentes.find((x) => x.nombre === otro);
      if (!b) return t("m.beat.noagente.hay", { n: otro, x: agentes.map((x) => x.nombre).join(", ") });
      if (profundidad + 1 > MAX_CADENA) return t("m.beat.cadena.despertar", { n: MAX_CADENA, o: otro });
      if (b.beat!.pausado) return t("m.beat.pausado", { n: otro });
      if (enCurso.has(otro)) return t("m.beat.encurso", { n: otro });
      despertados.push(beat(otro, { agente: nombre, nota: n }, n, profundidad + 1).then(() => {}));
      return t("m.beat.despertado", { n: otro });
    };
    const asignar: Asignar = async (otro, trabajo, m2) => {
      if (profundidad + 1 > MAX_CADENA) return t("m.beat.cadena.correr", { n: MAX_CADENA, o: otro });
      if (agentes.find((x) => x.nombre === otro)?.beat!.pausado) return t("m.beat.pausado", { n: otro });
      return beat(otro, { agente: nombre, nota: trabajo }, trabajo, profundidad + 1, m2);
    };
    let texto = "";
    const emitir = (ev: Evento) => { hilo.agregar(ev).catch(() => {}); o.alEvento?.(basename(hilo.archivo), ev); };
    emitir({ t: "mensaje", de: quien, para: nombre, texto: tarea, ...m?.etiqueta ? { modelo: m.etiqueta } : {}, ts: ahora() });
    try {
      texto = await correr(a, tarea, { emitir, signal: abort.signal, despertar, asignar, elegido: m });
      emitir({ t: "mensaje", de: nombre, para: quien, texto, ts: ahora() });
      Object.assign(r, { estado: "ok", resumen: texto.trim().split("\n").slice(0, 3).join("\n").slice(0, 300) });
    } catch (err) {
      emitir({ t: "error", de: nombre, texto: (err as Error).message, ts: ahora() });
      texto = t("m.beat.error", { n: nombre, x: (err as Error).message });
      Object.assign(r, { estado: "error", resumen: (err as Error).message.slice(0, 300) });
    }
    r.fin = ahora(); enCurso.delete(nombre);
    if (a.dir && r.estado === "ok") await anotarMemoria(a.dir, r.resumen, r.fin).catch(() => {});
    await guardar(); avisar(); resultados.forEach((f) => f(r));
    if (r.estado === "ok" && profundidad + 1 <= MAX_CADENA) for (const b of agentes)
      if (b.beat!.frecuencia.tipo === "despues" && b.beat!.frecuencia.de === nombre && !b.beat!.pausado)
        despertados.push(beat(b.nombre, { agente: nombre }, undefined, profundidad + 1).then(() => {}));
    await Promise.all(despertados);
    return texto;
  }

  async function revisar() {
    await listo; await cargar();
    await Promise.all(agentes.filter((a) => { const p = proximo(a); return p !== undefined && p <= ahora(); })
      .map((a) => beat(a.nombre, "programado", undefined, 0)));
  }
  const cancelar = (o.programar ?? ((fn, ms) => { const t = setInterval(fn, ms); return () => clearInterval(t); }))(
    () => revisar().catch(() => {}), MINUTO);
  const inicial = revisar().catch(() => {});  // al abrir: corre lo que quedó pendiente (solo uno por agente)

  async function editarCabecera(nombre: string, campo: string, valor: string) {
    const a = agentes.find((x) => x.nombre === nombre);
    if (!a?.dir) throw new Error(t("m.beat.noagente.err", { n: nombre }));
    const ruta = join(a.dir, "AGENTS.md");
    const texto = await readFile(ruta, "utf8");
    const fin = texto.indexOf("\n---", 3);
    const cab = texto.slice(0, fin), re = new RegExp(`^${campo}:.*$`, "m");
    const nueva = re.test(cab) ? cab.replace(re, `${campo}: ${valor}`) : `${cab}\n${campo}: ${valor}`;
    await writeFile(ruta, nueva + texto.slice(fin), "utf8");
  }

  return {
    listar: () => agentes.map((a) => {
      const e = estado(a.nombre);
      return { nombre: a.nombre, motor: a.motor, modelo: a.modelo, config: a.beat!, proximo: proximo(a), ultimo: e.ultimo, hoy: e.hoy,
        jefe: a.jefe, equipo: a.equipo, manager: a.manager } as InfoAgenteBeat;
    }),
    async correrYa(nombre, nota) {
      await listo; await cargar();
      if (!agentes.some((a) => a.nombre === nombre)) throw new Error(t("m.beat.noagente.err", { n: nombre }));
      await beat(nombre, "manual", nota, 0);
    },
    async asignar(nombre, tarea, de, profundidad = 1, m) {
      await listo; await cargar();
      if (profundidad > MAX_CADENA) return t("m.beat.cadena", { n: MAX_CADENA });
      if (agentes.find((x) => x.nombre === nombre)?.beat!.pausado) return t("m.beat.pausado", { n: nombre });
      return beat(nombre, { agente: de, nota: tarea }, tarea, profundidad, m);
    },
    async pausar(nombre, pausado) {
      await listo; await cargar();
      await editarCabecera(nombre, "pausado", String(pausado));
      await cargar(); avisar();
    },
    async crear(c) {
      if (!/^[\w-]+$/.test(c.nombre)) throw new Error(t("m.nombre.invalido", { n: c.nombre }));
      if (c.equipo !== undefined && (!/^[\w-]+$/.test(c.equipo) || c.equipo === SUELTOS)) throw new Error(t("m.squad.invalido", { n: c.equipo }));
      if (!Number.isInteger(c.maxPorDia) || c.maxPorDia < 1) throw new Error(t("m.maxpordia"));
      corto("rol", c.rol); corto("heartbeat", c.tarea); if (c.alma) corto("alma", c.alma, 300);
      const f = c.frecuencia;
      if (f.tipo === "despues" && f.de === c.nombre) throw new Error(t("m.beat.mismo", { n: c.nombre }));
      await listo;
      const todos = await cargarTodos(o.cwd);
      if (todos.some((a) => a.nombre === c.nombre)) throw new Error(t("m.agente.existe", { n: c.nombre }));
      const de = f.tipo === "despues" ? todos.find((a) => a.nombre === f.de) : undefined;
      if (de?.beat?.frecuencia.tipo === "despues" && de.beat.frecuencia.de === c.nombre)
        throw new Error(t("m.beat.ciclo", { a: de.nombre, b: c.nombre }));
      if (c.manager && c.equipo && todos.some((a) => a.manager && a.equipo === c.equipo)) throw new Error(t("m.squad.tiene.manager", { e: c.equipo }));
      const avisos = [...f.tipo === "despues" && !de ? [t("m.beat.ojo.de", { a: f.de, c: c.nombre })] : [],
        ...c.jefe && !todos.some((a) => a.nombre === c.jefe) ? [t("m.beat.ojo.jefe", { j: c.jefe, c: c.nombre })] : []];
      c = { ...c, modelo: c.modelo || await o.elegirModelo?.(c.motor, c.tarea).catch(() => undefined) };
      const md = ["---", `motor: ${c.motor}`, ...c.modelo ? [`modelo: ${c.modelo}`] : [], "permisos: solo-lectura",
        `beat: ${textoFrecuencia(c.frecuencia)}`, `max-por-dia: ${c.maxPorDia}`, "pausado: false", ...c.equipo ? [`squad: ${c.equipo}`] : [],
        ...c.jefe ? [`jefe: ${c.jefe}`] : [], ...c.manager ? ["manager: true"] : [], "---", c.rol.trim(), ""].join("\n");
      parsearAgente(c.nombre, md, c.tarea);  // valida antes de escribir
      const dir = join(dirSquad(o.cwd, c.equipo ?? SUELTOS), c.nombre);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "AGENTS.md"), md, { flag: "wx" });
      await writeFile(join(dir, "HEARTBEAT.md"), c.tarea.trim() + "\n", "utf8");
      if (c.alma?.trim()) await writeFile(join(dir, "SOUL.md"), c.alma.trim() + "\n", "utf8");
      await cargar(); avisar();
      return avisos;
    },
    async recargar() { await listo; await cargar(); avisar(); },
    onCambio: (fn) => { cambios.push(fn); },
    onResultado: (fn) => { resultados.push(fn); },
    detener: () => { cancelar(); abort.abort(); },
    inicial,
  };
}

/** El turno real: Claude con SesionClaude nueva (los permisos que pidan confirmación se niegan), Codex con su sandbox. */
function correrReal(cwd: string, env?: (motor: MotorId) => Promise<Record<string, string>>, herramientasDe?: HerramientasDe): CorrerBeat {
  return async (a, tarea, { emitir, signal, despertar, asignar, elegido }) => {
    if (a.motor === "codex") {
      const r = await correrCodex({ cwd, signal, env: await env?.("codex"), tarea: `${a.instrucciones}${await lineasCodex(cwd, a)}\n\n---\n${t("prompt.tarea")}\n${tarea}`, extra: await argsHooksCodex(cwd, a),
        sandbox: a.permisos === "editar" ? "workspace-write" : "read-only", modelo: elegido?.modelo ?? a.modelo, esfuerzo: elegido?.razonamiento,
        onEvento: (tipo, t) => { if (tipo === "comando") emitir({ t: "herramienta", de: a.nombre, nombre: "shell", detalle: t.slice(0, 200), ts: Date.now() }); } });
      return r.texto;
    }
    const negados: string[] = [];
    const sc = new SesionClaude({ agente: a, cwd, emitir, env: env && (() => env("claude")), despertar,
      extras: herramientasDe && ((s) => herramientasDe(a, { signal: s, asignar })),
      pedirPermiso: async (_de, herramienta) => { negados.push(herramienta); return false; } });
    const texto = await sc.enviar(tarea, signal, [], elegido?.modelo);
    return negados.length ? `${texto}\n\n${t("m.beat.negados", { x: negados.join(", ") })}` : texto;
  };
}
