// media/beats.ts — textos del panel de agentes con beats (puros, sin DOM)
import type { Frecuencia, EstadoBeat } from "../src/beats-tipos";

export function frecuencia(f: Frecuencia): string {
  if (f.tipo === "cada") return `cada ${f.horas} h`;
  if (f.tipo === "diario") return `todos los días ${f.hora}`;
  if (f.tipo === "despues") return `después de ${f.de}`;
  return "a mano";
}

/** "en 2 h 10 min", "en 5 min", "en 3 d", "ahora". */
export function enCuanto(ts: number, ahora = Date.now()): string {
  const min = Math.ceil((ts - ahora) / 60000);
  if (min <= 0) return "ahora";
  if (min < 60) return `en ${min} min`;
  if (min < 1440) return `en ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
  return `en ${Math.round(min / 1440)} d`;
}

export const ICONO_ESTADO: Record<EstadoBeat, string> = { ok: "✔", error: "✗", corriendo: "⏳", "saltado-tope": "⛔ tope" };

/** undefined si el nombre sirve; si no, el motivo. */
export function validarNombre(n: string, existentes: string[]): string | undefined {
  if (!n) return "Ponle un nombre.";
  if (!/^[\w-]+$/.test(n)) return "Solo letras, números, - y _";
  if (existentes.includes(n)) return `Ya existe un agente llamado ${n}.`;
}

/** Rol, heartbeat, alma, misión: cortos. Mismo límite que src/lucas-dir.ts `corto` (5 líneas y `max` caracteres). */
export function medirCorto(t: string, max: number): { ok: boolean; texto: string } {
  const s = t.trim(), lineas = s ? s.split("\n").length : 0;
  return { ok: s.length <= max && lineas <= 5, texto: `${s.length}/${max} · ${lineas}/5 líneas` };
}
