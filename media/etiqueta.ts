// media/etiqueta.ts — de una llamada a herramienta (nombre + JSON, quizá recortado) a una frase legible
const campo = (d: string, k: string) => d.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`))?.[1].replace(/\\\\/g, "\\").replace(/\\"/g, '"');
const corto = (r: string) => r.split(/[\\/]/).filter(Boolean).pop() ?? r;
const recorte = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** [pasado, gerundio], p. ej. ["Leyó a.ts", "Leyendo a.ts"]. Nunca devuelve JSON. */
export function etiqueta(nombre: string, detalle: string): [string, string] {
  const par = (v: string | undefined, hecho: string, haciendo: string, f = (x: string) => x): [string, string] =>
    v ? [`${hecho} ${f(v)}`, `${haciendo} ${f(v)}`] : [nombre, nombre];
  switch (nombre) {
    case "Read": return par(campo(detalle, "file_path"), "Leyó", "Leyendo", corto);
    case "Grep": return par(campo(detalle, "pattern"), "Buscó", "Buscando", (p) => `"${recorte(p, 40)}"`);
    case "Glob": return par(campo(detalle, "pattern"), "Buscó archivos", "Buscando archivos");
    case "Bash": case "PowerShell": return par(campo(detalle, "command"), "Corrió", "Corriendo", recorte);
    case "shell": return par(detalle.trim(), "Corrió", "Corriendo", recorte);
    case "Agent": case "Task": return par(campo(detalle, "description"), "Lanzó un subagente:", "Lanzando un subagente:");
    case "Edit": case "MultiEdit": case "Write": case "NotebookEdit":
      return par(campo(detalle, "file_path") ?? campo(detalle, "notebook_path"), "Editó", "Editando", corto);
    default: return [nombre, nombre];
  }
}

/** Tarjetas de permiso que muestran el detalle entero (diff o código), no recortado a una línea. */
export const COMPLETO = new Set(["editar_agente", "crear_hook", "crear_tool", "editar_tool"]);
