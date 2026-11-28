// src/imagenes.ts
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { comandosPegar, SIN_HERRAMIENTA_PEGAR } from "./plataforma";

// Rutas arrastradas a la terminal: sueltas, entre comillas, o con "& " delante (PowerShell).
export function extraerImagenes(linea: string): { texto: string; imagenes: string[] } {
  const imagenes: string[] = [];
  const texto = linea.replace(/(?:&\s+)?(?:"([^"]+)"|'([^']+)'|([^\s"']+))/g, (m, a, b, c) => {
    const ruta = a ?? b ?? c;
    if (!/\.(png|jpe?g|gif|webp)$/i.test(ruta) || !existsSync(ruta)) return m;
    imagenes.push(resolve(ruta));
    return "";
  });
  return imagenes.length ? { texto: texto.replace(/\s+/g, " ").trim(), imagenes } : { texto: linea, imagenes };
}

export async function pegarImagen(dir: string): Promise<string | undefined> {
  await mkdir(dir, { recursive: true });
  const ruta = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.png`);
  let alguna = false;
  for (const c of comandosPegar(ruta)) {
    const r = await new Promise<{ err: { code?: string | number | null } | null; out: Buffer }>((ok) =>
      execFile(c.cmd, c.args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }, (err, out) => ok({ err, out })));
    if (r.err?.code === "ENOENT") continue;
    alguna = true;
    if (c.stdout) { if (!r.err && r.out.length) { await writeFile(ruta, r.out); return ruta; } }
    else if (!r.err && (r.out.toString().trim() === "ok" || c.cmd === "pngpaste")) return ruta;
  }
  if (!alguna) throw new Error(SIN_HERRAMIENTA_PEGAR());
  return undefined;
}
