// src/beats-tipos.ts — contrato compartido entre el motor de beats (src/beats.ts) y la UI.
// Un agente con beat se despierta solo mientras VS Code está abierto, hace su tarea y deja el resultado.
import type { ModeloElegido } from "./motor";

/** Cada cuánto se despierta. "manual" = solo con ▶. */
export type Frecuencia =
  | { tipo: "manual" }
  | { tipo: "cada"; horas: number }                 // cada N horas (mínimo 1)
  | { tipo: "diario"; hora: string }                // "HH:MM" hora local
  | { tipo: "despues"; de: string };                // se despierta cuando termina bien un beat de otro agente

/** Un agente puede despertar a otro: al terminar (frecuencia "despues") o durante su beat con la
 * herramienta `despertar(agente, nota)`. Tope anti-bucle: cadena de 3 saltos por beat de origen,
 * y el maxPorDia de cada agente sigue aplicando. */

/** Campos extra en la cabecera del .md del agente. */
export interface ConfigBeat {
  frecuencia: Frecuencia;
  tarea: string;             // qué hace en cada beat: su HEARTBEAT.md
  maxPorDia: number;         // tope de beats por día (default 6)
  pausado: boolean;
}

export type EstadoBeat = "ok" | "error" | "corriendo" | "saltado-tope";

export interface ResultadoBeat {
  agente: string;
  inicio: number;            // ms
  fin?: number;
  estado: EstadoBeat;
  resumen: string;           // primeras líneas de la respuesta o el error
  hilo: string;              // archivo .jsonl del hilo de ese agente (en .lucas/hilos/)
  origen: "programado" | "manual" | { agente: string; nota?: string };  // quién lo despertó
}

export interface InfoAgenteBeat {
  nombre: string;
  motor: "claude" | "codex";
  modelo?: string;
  config: ConfigBeat;
  proximo?: number;          // ms del próximo beat, undefined si manual o pausado
  ultimo?: ResultadoBeat;
  hoy: number;               // beats corridos hoy
  jefe?: string; equipo?: string; manager?: boolean;
}

/** Lo que el motor de beats expone a la UI. */
export interface Beats {
  listar(): InfoAgenteBeat[];
  correrYa(nombre: string, nota?: string): Promise<void>;  // nota = instrucción para esta corrida
  pausar(nombre: string, pausado: boolean): Promise<void>;   // persiste en su AGENTS.md
  /** Crea .lucas/squads/<squad o _sueltos>/<nombre>/ con AGENTS.md (rol), HEARTBEAT.md (tarea) y SOUL.md (alma, opcional).
   * Rol y tarea: máximo 5 líneas / 500 caracteres. Error si ya existe, si se pasa, si se despierta después de sí mismo,
   * si hace un ciclo directo o si sería el segundo Manager del squad. Devuelve avisos (jefe o "despues de" que no existen). */
  crear(o: { nombre: string; motor: "claude" | "codex"; modelo?: string; rol: string; alma?: string;
    tarea: string; frecuencia: Frecuencia; maxPorDia: number;
    equipo?: string; jefe?: string; manager?: boolean }): Promise<string[]>;
  /** Corre ya a `nombre` con la tarea como nota, de parte de `de`, y devuelve su respuesta (lo usa `asignar`). */
  asignar(nombre: string, tarea: string, de: string, profundidad?: number, m?: ModeloElegido & { etiqueta?: string }): Promise<string>;
  /** Se llama cuando algo cambia (beat empezó/terminó, agente creado/pausado). */
  onCambio(fn: () => void): void;
  /** Se llama al terminar cada beat, para notificar. */
  onResultado(fn: (r: ResultadoBeat) => void): void;
  /** Relee las carpetas (tras despedir/archivar). */
  recargar(): Promise<void>;
  detener(): void;
  /** Termina cuando acaba la revisión de al abrir (las pruebas la esperan antes de mover el reloj). */
  inicial: Promise<void>;
}
