// src/plataforma.ts — todo lo que cambia entre Windows, macOS y Linux. `p` se puede simular en las pruebas.
import { execFile, type ChildProcess } from "node:child_process";
import { join, posix, win32 } from "node:path";

type P = NodeJS.Platform;
export const esWindows = (p: P = process.platform) => p === "win32";

/** `where` en Windows, `which` en el resto. */
export const buscador = (p: P = process.platform) => (esWindows(p) ? "where" : "which");

/** Codex en Windows es codex.cmd y necesita shell; en unix se lanza directo, sin shell (sin inyección). */
export const shellCodex = (p: P = process.platform) => esWindows(p);

/** Argumento para codex: con comillas solo si pasa por cmd.exe; sin shell van tal cual. */
export const citar = (s: string, p: P = process.platform) => (esWindows(p) ? `"${s}"` : s);

/** Ruta con "/" como separador. En unix "\" es un carácter válido de nombre: no se toca. */
export const aBarras = (ruta: string, p: P = process.platform) => ruta.split((esWindows(p) ? win32 : posix).sep).join("/");

/** Variable de la carpeta temporal, para los mensajes de error. */
export const varTemp = (p: P = process.platform) => (esWindows(p) ? "TEMP" : "TMPDIR");

/** Línea para que Codex corra una herramienta con entrada.json por stdin, en su shell (PowerShell en Windows). */
export const lineaTool = (script: string, p: P = process.platform) =>
  esWindows(p) ? `Get-Content entrada.json | node ${script}` : `node ${script} < entrada.json`;

/** Dónde más buscar `claude` en unix si `which` falla (VS Code abierto desde el Dock no hereda el PATH de la terminal). */
export function rutasClaudeUnix(home: string, env: NodeJS.ProcessEnv): string[] {
  const prefijo = env.npm_config_prefix || env.NPM_CONFIG_PREFIX;
  return [...prefijo ? [join(prefijo, "bin", "claude")] : [], join(home, ".npm-global", "bin", "claude"), join(home, ".local", "bin", "claude"),
    "/usr/local/bin/claude", "/opt/homebrew/bin/claude"];
}

/** Opciones de spawn para matar el árbol entero después: en unix, grupo de procesos propio. */
export const grupoPropio = (p: P = process.platform) => !esWindows(p);

/** Mata el proceso y sus hijos. Windows: taskkill /T. Unix: SIGTERM al grupo y, si sigue vivo a los 3 s, SIGKILL. */
export function matarArbol(hijo: ChildProcess, p: P = process.platform, matar: typeof process.kill = process.kill.bind(process)) {
  const pid = hijo.pid;
  if (!pid) return;
  if (esWindows(p)) { execFile("taskkill", ["/pid", String(pid), "/T", "/F"], () => {}); return; }
  try { matar(-pid, "SIGTERM"); } catch { return; }
  setTimeout(() => { try { matar(-pid, "SIGKILL"); } catch { /* ya salió */ } }, 3000).unref();
}

/** Cómo sacar la imagen del portapapeles a `ruta`, en orden de preferencia. `stdout`: el PNG sale por stdout y hay que guardarlo. */
export function comandosPegar(ruta: string, p: P = process.platform): { cmd: string; args: string[]; stdout?: boolean }[] {
  if (esWindows(p)) return [{ cmd: "powershell", args: ["-NoProfile", "-STA", "-Command",
    `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $i = [System.Windows.Forms.Clipboard]::GetImage(); if ($i) { $i.Save('${ruta.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png); 'ok' }`] }];
  if (p === "darwin") return [{ cmd: "pngpaste", args: [ruta] }, { cmd: "osascript", args: [
    "-e", `set f to open for access POSIX file "${ruta.replace(/["\\]/g, "\\$&")}" with write permission`,
    "-e", "try", "-e", "write (the clipboard as «class PNGf») to f", "-e", "on error", "-e", "close access f", "-e", "return", "-e", "end try",
    "-e", "close access f", "-e", "return \"ok\""] }];
  return [{ cmd: "wl-paste", args: ["--no-newline", "--type", "image/png"], stdout: true },
    { cmd: "xclip", args: ["-selection", "clipboard", "-t", "image/png", "-o"], stdout: true }];
}

export const SIN_HERRAMIENTA_PEGAR = (p: P = process.platform) =>
  `No encontré cómo leer el portapapeles (${p === "darwin" ? "instala pngpaste o usa osascript" : esWindows(p) ? "falta powershell" : "instala wl-clipboard o xclip"}). ` +
  "Mientras tanto, arrastra la imagen a la terminal o pégala en el panel de la extensión.";
