// src/pintar.ts
import { styleText } from "node:util";
import type { Evento } from "./hilo";
import { t } from "../media/i18n";

export interface EstadoPintar { vivoDe?: string }

const COLORES = ["cyan", "magenta", "yellow", "green", "blue", "red"] as const;
export const colorear = (agente: string, texto: string) => agente === "usuario"
  ? styleText("bold", texto)
  : styleText(COLORES[[...agente].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORES.length], texto);

export function pintar(e: Evento, estado: EstadoPintar, color = colorear): string {
  if (e.t === "delta") {
    const cab = estado.vivoDe === e.de ? "" : `\n${color(e.de, e.de)}\n`;
    estado.vivoDe = e.de;
    return cab + e.texto;
  }
  const veniaVivo = estado.vivoDe;
  estado.vivoDe = undefined;
  if (e.t === "mensaje") {
    if (veniaVivo === e.de) return "\n";
    const interno = e.de !== "usuario" && e.para !== "usuario";
    const cuerpo = interno && e.texto.length > 300 ? e.texto.slice(0, 300) + "…" : e.texto;
    return `\n${color(e.de, `${e.de} → ${e.para}`)}\n${cuerpo}\n`;
  }
  if (e.t === "herramienta") return `  · ${e.de} ${e.nombre}: ${e.detalle}\n`;
  if (e.t === "error") return `✗ ${e.de}: ${e.texto}\n`;
  if (e.t === "cambios") return `${t("cambios")}: ${e.archivos.join(", ")}  ${t("p.cambios.ayuda")}\n`;
  return "";
}
