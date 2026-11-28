// media/beats.ts — textos del panel de agentes con beats (puros, sin DOM)
import type { Frecuencia, EstadoBeat } from "../src/beats-tipos";
import { t, t as tr } from "./i18n";

export function frecuencia(f: Frecuencia): string {
  if (f.tipo === "cada") return t("fr.cada", { n: f.horas });
  if (f.tipo === "diario") return t("fr.diario", { h: f.hora });
  if (f.tipo === "despues") return t("fr.despues", { n: f.de });
  return t("fr.manual");
}

/** "en 2 h 10 min", "en 5 min", "en 3 d", "ahora". */
export function enCuanto(ts: number, ahora = Date.now()): string {
  const min = Math.ceil((ts - ahora) / 60000);
  if (min <= 0) return t("ahora");
  if (min < 60) return t("en.min", { n: min });
  if (min < 1440) return min % 60 ? t("en.hmin", { n: Math.floor(min / 60), m: min % 60 }) : t("en.h", { n: min / 60 });
  return t("en.d", { n: Math.round(min / 1440) });
}

export const ICONO_ESTADO: Record<EstadoBeat, string> = { ok: "✔", error: "✗", corriendo: "⏳", get "saltado-tope"() { return `⛔ ${t("tope")}`; } };

/** undefined si el nombre sirve; si no, el motivo. */
export function validarNombre(n: string, existentes: string[]): string | undefined {
  if (!n) return t("v.nombre");
  if (!/^[\w-]+$/.test(n)) return t("v.caracteres");
  if (existentes.includes(n)) return t("v.existe", { n });
}

/** Rol, heartbeat, alma, misión: cortos. Mismo límite que src/lucas-dir.ts `corto` (5 líneas y `max` caracteres). */
export function medirCorto(t: string, max: number): { ok: boolean; texto: string } {
  const s = t.trim(), lineas = s ? s.split("\n").length : 0;
  return { ok: s.length <= max && lineas <= 5, texto: tr("lineas", { a: s.length, max, l: lineas }) };
}
