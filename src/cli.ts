// Avisos de Node y del SDK no le sirven a quien usa el chat.
process.removeAllListeners("warning");
// src/cli.ts
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Sesion } from "./sesion";
import { topeDe } from "./motor";
import { dirLucas, raiz } from "./lucas-dir";
import { verDiff, rechazar } from "./cambios";
import { extraerImagenes, pegarImagen } from "./imagenes";
import { pintar, type EstadoPintar } from "./pintar";

const AYUDA = `Escribe para hablarle al orquestador. @agente texto le habla directo a otro.
#ruta o #ruta:10-20 adjunta un archivo. Ctrl+C para parar a los agentes.
Arrastra una imagen a la terminal para adjuntarla; /pegar adjunta la del portapapeles al siguiente mensaje.
/pegar  /diff [archivo]  /rechazar <archivo>  /nuevo  /historial  /abrir <hilo.jsonl>  /agente <nombre>  /salir`;

const COMANDOS = ["/pegar", "/diff", "/rechazar", "/nuevo", "/historial", "/abrir", "/agente", "/ayuda", "/salir"];

const cwd = process.cwd();
const plantillas = join(dirname(fileURLToPath(import.meta.url)), "..", "plantillas");
if (await Sesion.prepararAgentes(cwd, plantillas)) console.log(`Creé a Lucas (claude, codex, revisor) en ${dirLucas(cwd)}`);

const estado: EstadoPintar = {};

let colaPermisos: Promise<unknown> = Promise.resolve();
const pedirPermiso = (de: string, herramienta: string, detalle: string, signal: AbortSignal) => {
  const r = colaPermisos.then(async () =>
    rl.question(`\n¿${de} puede usar ${herramienta}? ${detalle}\n[s/n] `, { signal }).then((r) => /^s/i.test(r), () => false));
  colaPermisos = r;
  return r;
};

const sesion = await Sesion.crear({ cwd, plantillas, pedirPermiso, tope: topeDe(process.env.MULTIAGENTE_TOPE),
  emitir: (e) => { stdout.write(pintar(e, estado)); } });
const { agentes, orquestador: orq } = sesion;
const rl = createInterface({ input: stdin, output: stdout });
let pendientes: string[] = [];

rl.on("close", () => { if (!sesion.trabajando) process.exit(0); });
rl.on("SIGINT", () => {
  if (sesion.trabajando) { sesion.parar(); stdout.write("\n(parando…)\n"); }
  else { rl.close(); process.exit(0); }
});

async function turno(entrada: string) {
  const { texto, imagenes } = extraerImagenes(entrada);
  const imagenesTurno = [...pendientes, ...imagenes]; pendientes = [];
  await sesion.turno(texto, imagenesTurno);
  if (stdin.readableEnded) process.exit(0);
}

async function comando(linea: string): Promise<boolean> {
  const [cmd, arg] = [linea.split(" ")[0], linea.slice(linea.indexOf(" ") + 1).trim()];
  const conArg = linea.includes(" ");
  switch (cmd) {
    case "/salir": rl.close(); process.exit(0);
    case "/ayuda": console.log(AYUDA); return true;
    case "/pegar": { const ruta = await pegarImagen(join(raiz(cwd), "imagenes"));
      if (!ruta) { console.log("No hay imagen en el portapapeles"); return true; }
      pendientes.push(ruta); console.log(`📎 imagen lista: ${ruta}`); return true; }
    case "/diff": console.log(await verDiff(cwd, conArg ? arg : undefined) || "Sin cambios."); return true;
    case "/rechazar": if (!conArg) { console.log("Uso: /rechazar <archivo>"); return true; }
      await rechazar(cwd, arg); console.log(`Deshecho: ${arg}`); return true;
    case "/nuevo": sesion.nuevoHilo(); console.log("Hilo nuevo."); return true;
    case "/historial": console.log((await sesion.hilos()).join("\n") || "Sin hilos."); return true;
    case "/abrir": for (const e of await sesion.abrirHilo(arg)) stdout.write(pintar(e, estado)); return true;
    case "/agente": if (!conArg) { console.log("Uso: /agente <nombre>"); return true; }
      console.log(`Creado ${await sesion.nuevoAgente(arg)}. Edítalo y reinicia multiagente.`); return true;
    default: {  // un /x desconocido no gasta un turno: se sugieren los parecidos
      const cerca = COMANDOS.filter((c) => c.startsWith(cmd.slice(0, 2)) || c.includes(cmd.slice(1, 4)));
      console.log(`Comando desconocido: ${cmd}. ${cerca.length ? `¿Quisiste decir ${cerca.join(", ")}? ` : ""}/ayuda para verlos todos.`);
      return true;
    }
  }
}

console.log(`Multiagente — orquestador: ${orq.nombre}. Agentes: ${agentes.filter((a) => !a.orquestador).map((a) => a.nombre).join(", ")}. /ayuda para comandos.`);
while (true) {
  const linea = (await rl.question("\n> ")).trim();
  if (!linea) continue;
  try {
    if (linea.startsWith("/") && await comando(linea)) continue;
    await turno(linea);
  } catch (err) {
    console.log(`✗ ${(err as Error).message}`);
  }
}
