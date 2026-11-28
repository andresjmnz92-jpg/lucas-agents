// src/adjuntos.ts
import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

export async function expandirAdjuntos(texto: string, cwd: string): Promise<string> {
  const bloques: string[] = [];
  for (const [, ruta, desde, hasta] of texto.matchAll(/#([\w./\\-]+\.\w+)(?::(\d+)-(\d+))?/g)) {
    const rel = relative(cwd, resolve(cwd, ruta));
    if (rel.startsWith("..") || isAbsolute(rel)) continue;
    const contenido = await readFile(resolve(cwd, ruta), "utf8").catch(() => undefined);
    if (contenido === undefined) continue;
    const lineas = contenido.replace(/\n$/, "").split("\n");
    const cuerpo = desde ? lineas.slice(+desde - 1, +hasta).join("\n") : lineas.join("\n");
    bloques.push(`${ruta}${desde ? `:${desde}-${hasta}` : ""}\n\`\`\`\n${cuerpo}\n\`\`\``);
  }
  return bloques.length ? [texto, ...bloques].join("\n\n") : texto;
}
