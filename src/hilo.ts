// src/hilo.ts
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

export type Evento =
  | { t: "mensaje"; de: string; para: string; texto: string; modelo?: string; ts: number }
  | { t: "delta"; de: string; texto: string; ts: number }
  | { t: "herramienta"; de: string; nombre: string; detalle: string; ts: number }
  | { t: "permiso"; id: string; de: string; herramienta: string; detalle: string; opciones?: { value: string; nombre: string }[]; propuesto?: string; ts: number }
  | { t: "modelo"; de: string; modelo: string; categoria: string; ts: number }
  | { t: "cambios"; archivos: string[]; ts: number }
  | { t: "error"; de: string; texto: string; ts: number }
  | { t: "titulo"; texto: string; ts: number };

/** Hilos viejos guardaban a la persona como "andres"; se lee como "usuario". */
export const migrarUsuario = (e: Evento): Evento => {
  const c = { ...e } as Record<string, unknown>;
  if (c.de === "andres") c.de = "usuario";
  if (c.para === "andres") c.para = "usuario";
  return c as Evento;
};

const NO_SE_GUARDAN = new Set(["delta", "permiso"]);
/** Una cola de escritura por archivo: los eventos quedan en el orden en que salieron, aunque haya varios Hilo sobre el mismo. */
const colas = new Map<string, Promise<void>>();

export class Hilo {
  constructor(readonly archivo: string) {}
  agregar(e: Evento): Promise<void> {
    if (NO_SE_GUARDAN.has(e.t)) return Promise.resolve();
    const linea = JSON.stringify(e) + "\n";
    const escribir = async () => { await mkdir(dirname(this.archivo), { recursive: true }); await appendFile(this.archivo, linea, "utf8"); };
    const r = (colas.get(this.archivo) ?? Promise.resolve()).then(escribir);
    const cola = r.catch(() => {});
    colas.set(this.archivo, cola);
    void cola.then(() => { if (colas.get(this.archivo) === cola) colas.delete(this.archivo); });
    return r;
  }
  static async leer(archivo: string): Promise<Evento[]> {
    const texto = await readFile(archivo, "utf8").catch(() => "");
    return texto.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } })
      .filter((e): e is Evento => !!e && typeof e === "object" && typeof e.t === "string").map(migrarUsuario);
  }
}

/** Título del hilo: el último evento titulo gana. */
export const tituloDe = (eventos: Evento[]) => eventos.reduce<string | undefined>((t, e) => e.t === "titulo" ? e.texto : t, undefined);
