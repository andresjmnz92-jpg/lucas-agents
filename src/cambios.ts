// src/cambios.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { rm, stat } from "node:fs/promises";
import { t } from "../media/i18n";

const run = promisify(execFile);
const git = (cwd: string, ...args: string[]) => run("git", args, { cwd }).then((r) => r.stdout);

async function esNuevo(cwd: string, archivo: string) {
  return (await git(cwd, "status", "--porcelain", "--", archivo)).startsWith("??");
}

export async function archivosCambiados(cwd: string): Promise<string[]> {
  const partes = (await git(cwd, "status", "--porcelain", "-z", "--untracked-files=all")).split("\0");
  const archivos: string[] = [];
  for (let i = 0; i < partes.length; i++) {
    if (!partes[i]) continue;
    archivos.push(partes[i].slice(3));
    if (/[RC]/.test(partes[i].slice(0, 2))) i++;  // renombre/copia: la ruta de origen viene en la parte siguiente
  }
  return archivos.filter((f) => !/^(\.multiagente|\.multiagente\.migrado|\.lucas)\//.test(f));
}

/** Foto de los archivos sucios con su huella (mtime+tamaño; "-" si no existe, p. ej. borrado). */
export async function fotoCambios(cwd: string): Promise<Map<string, string>> {
  const foto = new Map<string, string>();
  for (const f of await archivosCambiados(cwd))
    foto.set(f, await stat(join(cwd, f)).then((s) => `${s.mtimeMs}:${s.size}`, () => "-"));
  return foto;
}

/** Solo lo nuevo o modificado desde `antes`: lo que ya estaba sucio e intacto no es de este turno. */
export async function cambiadosDesde(cwd: string, antes: Map<string, string>): Promise<string[]> {
  return [...(await fotoCambios(cwd))].filter(([f, huella]) => antes.get(f) !== huella).map(([f]) => f);
}

export async function verDiff(cwd: string, archivo?: string): Promise<string> {
  const archivos = archivo ? [archivo] : await archivosCambiados(cwd);
  const partes: string[] = [];
  for (const f of archivos) {
    if (await esNuevo(cwd, f)) {
      // git diff --no-index sale con código 1 cuando hay diferencias: es lo esperado
      partes.push(await run("git", ["diff", "--no-index", "--", "/dev/null", f], { cwd })
        .then((r) => r.stdout, (e) => e.stdout as string));
    } else partes.push(await git(cwd, "diff", "HEAD", "--", f));
  }
  return partes.join("\n");
}

/** Deshace un archivo, solo si está entre los cambiados (que ya excluye .lucas/): nunca borra memoria, hooks ni nada ajeno. */
export async function rechazar(cwd: string, archivo: string) {
  if (!(await archivosCambiados(cwd)).includes(archivo)) throw new Error(t("c.nocambiado", { x: archivo }));
  if (await esNuevo(cwd, archivo)) await rm(join(cwd, archivo));
  else await git(cwd, "checkout", "HEAD", "--", archivo);
}
