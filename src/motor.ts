// src/motor.ts
import type { Agente } from "./agentes";
import type { Evento } from "./hilo";

export interface ModeloElegido { modelo?: string; razonamiento?: string }
export type Ejecutor = (agente: Agente, tarea: string, signal: AbortSignal, m?: ModeloElegido) => Promise<string>;
/** Decide el modelo de una delegación; un string = cancelada (el usuario no eligió). */
export type Resolver = (agente: Agente, tarea: string, pedido: ModeloElegido, de: string, signal: AbortSignal) => Promise<(ModeloElegido & { etiqueta?: string }) | string>;

/** Tope de vueltas desde una variable de entorno: 10 si no es un entero ≥ 1. */
export const topeDe = (v: string | undefined) => { const n = Number(v); return Number.isInteger(n) && n >= 1 ? n : 10; };

export class Motor {
  private vueltas = 0;
  private candado: Promise<unknown> = Promise.resolve();
  constructor(private o: { agentes: Agente[]; tope: number; ejecutor: Ejecutor; resolver?: Resolver; emitir: (e: Evento) => void }) {}

  nuevoTurno() { this.vueltas = 0; }

  async pedirA(nombre: string, tarea: string, de: string, signal: AbortSignal, pedido: ModeloElegido = {}): Promise<string> {
    // Si lo pidió el usuario con @agente, el mensaje y el error se ven en el chat (si no, el turno no deja rastro).
    const falla = (texto: string) => {
      if (de === "usuario") { this.o.emitir({ t: "mensaje", de, para: nombre, texto: tarea, ts: Date.now() }); this.o.emitir({ t: "error", de: "sistema", texto, ts: Date.now() }); }
      return texto;
    };
    const agente = this.o.agentes.find((a) => a.nombre === nombre && !a.orquestador);
    if (!agente) return falla(`Error: el agente "${nombre}" no existe. Disponibles: ${this.o.agentes.filter((a) => !a.orquestador).map((a) => a.nombre).join(", ")}`);
    if (++this.vueltas > this.o.tope) return falla(`Error: se llegó al tope de ${this.o.tope} vueltas. Detente y pregúntale al usuario si sigues.`);
    const m = this.o.resolver ? await this.o.resolver(agente, tarea, pedido, de, signal) : {};
    if (typeof m === "string") {  // delegación cancelada: se ve aunque la pidiera el orquestador
      if (de !== "usuario") this.o.emitir({ t: "error", de: "sistema", texto: `${de} → ${nombre}: ${m}`, ts: Date.now() });
      return falla(m);
    }
    this.o.emitir({ t: "mensaje", de, para: nombre, texto: tarea, ...m.etiqueta ? { modelo: m.etiqueta } : {}, ts: Date.now() });
    const correr = () => this.o.ejecutor(agente, tarea, signal, m);
    let texto: string;
    try {
      if (agente.permisos === "editar") {
        const turno = this.candado.then(correr, correr);
        this.candado = turno.catch(() => {});
        texto = await turno;
      } else texto = await correr();
    } catch (err) {
      texto = `Error de ${nombre}: ${(err as Error).message}`;
      this.o.emitir({ t: "error", de: nombre, texto, ts: Date.now() });
      return texto;
    }
    this.o.emitir({ t: "mensaje", de: nombre, para: de, texto, ts: Date.now() });
    return texto;
  }
}
