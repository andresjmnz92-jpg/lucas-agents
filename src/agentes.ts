// src/agentes.ts
import type { ConfigBeat, Frecuencia } from "./beats-tipos";

export type Motor = "claude" | "codex";
export type Permisos = "solo-lectura" | "editar";
export interface Agente {
  nombre: string; motor: Motor; modelo?: string;
  permisos: Permisos; orquestador: boolean; instrucciones: string; beat?: ConfigBeat;
  jefe?: string; equipo?: string; manager?: boolean;  // squads: `jefe:`, `squad:`, `manager: true` (antes `equipo:`, `rol-manager:`)
  dir?: string;  // su carpeta en .lucas/
}

const SECCION_TAREA = /^## Tarea del beat[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m;

export function parsearFrecuencia(nombre: string, t: string): Frecuencia {
  let m;
  if (t === "manual") return { tipo: "manual" };
  if ((m = t.match(/^cada (\d+)\s*h$/)) && +m[1] >= 1) return { tipo: "cada", horas: +m[1] };
  if ((m = t.match(/^diario ([01]?\d|2[0-3]):([0-5]\d)$/))) return { tipo: "diario", hora: `${m[1].padStart(2, "0")}:${m[2]}` };
  if ((m = t.match(/^despu[eé]s de ([\w-]+)$/))) return { tipo: "despues", de: m[1] };
  throw new Error(`${nombre}: beat debe ser manual, cada Nh, diario HH:MM o despues de <agente>`);
}

/** `heartbeat`: el HEARTBEAT.md de su carpeta; manda sobre `tarea:` y la sección vieja "## Tarea del beat". */
export function parsearAgente(nombre: string, texto: string, heartbeat?: string): Agente {
  const m = texto.replace(/\r\n/g, "\n").match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`${nombre}: falta la cabecera --- ... ---`);
  const campos: Record<string, string> = {};
  for (const linea of m[1].split("\n")) {
    const i = linea.indexOf(":");
    if (i > 0) campos[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
  }
  const motor = campos.motor;
  if (motor !== "claude" && motor !== "codex") throw new Error(`${nombre}: motor debe ser claude o codex`);
  const permisos = campos.permisos ?? "solo-lectura";
  if (permisos !== "solo-lectura" && permisos !== "editar") throw new Error(`${nombre}: permisos debe ser solo-lectura o editar`);
  const agente: Agente = { nombre, motor, modelo: campos.modelo || undefined, permisos,
    orquestador: campos.orquestador === "true", instrucciones: m[2].trim() };
  if (campos.jefe) agente.jefe = campos.jefe;
  if (campos.squad || campos.equipo) agente.equipo = campos.squad || campos.equipo;
  if (campos.manager === "true" || campos["rol-manager"] === "true") agente.manager = true;
  if (campos.beat) {
    const seccion = m[2].match(SECCION_TAREA);
    const tarea = heartbeat?.trim() || campos.tarea || seccion?.[1].trim();
    if (!tarea) throw new Error(`${nombre}: con beat hace falta HEARTBEAT.md (o tarea:)`);
    if (seccion) agente.instrucciones = m[2].replace(seccion[0], "").trim();
    const max = campos["max-por-dia"] ? Number(campos["max-por-dia"]) : 6;
    if (!Number.isInteger(max) || max < 1) throw new Error(`${nombre}: max-por-dia debe ser un entero mayor que 0`);
    agente.beat = { frecuencia: parsearFrecuencia(nombre, campos.beat), tarea, maxPorDia: max, pausado: campos.pausado === "true" };
  }
  return agente;
}

export function validarEquipo(agentes: Agente[]): Agente {
  const orq = agentes.filter((a) => a.orquestador);
  if (orq.length !== 1) throw new Error(`Debe haber exactamente un orquestador (hay ${orq.length})`);
  if (orq[0].motor !== "claude") throw new Error("El orquestador debe usar motor: claude");
  return orq[0];
}
