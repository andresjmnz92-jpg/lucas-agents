// src/extension.ts
import * as vscode from "vscode";
import { Vista } from "./vista";
import { ponerIdioma } from "../media/i18n";

export function activate(ctx: vscode.ExtensionContext) {
  // Sin elegir, el idioma de VS Code. Cambiarlo (engranaje o ajustes) se aplica al instante.
  const leerIdioma = () => ponerIdioma(vscode.workspace.getConfiguration("lucas").get<string>("idioma") ?? (vscode.env.language.startsWith("es") ? "es" : vscode.env.language.startsWith("pt") ? "pt" : "en"));
  leerIdioma();
  const vista = new Vista(ctx);
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider("lucas.chat", vista, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("lucas.abrir", () => vscode.commands.executeCommand("lucas.chat.focus")),
    vscode.commands.registerCommand("lucas.abrirEnEditor", () => vista.abrirEnEditor()),
    vscode.commands.registerCommand("lucas.abrirLucas", () => vista.abrirEnEditor()),
    vscode.commands.registerCommand("lucas.nuevoAgente", () => vista.nuevoAgente()),
    vscode.commands.registerCommand("lucas.remoto", () => vista.alternarRemoto()),
    vscode.commands.registerCommand("lucas.agentes", () => vista.mostrarAgentes()),
    { dispose: () => vista.apagarRemoto() },
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("lucas.idioma")) { leerIdioma(); vista.avisarIdioma(); } }),
    vscode.commands.registerCommand("lucas.configurar", async () => {
      await vscode.commands.executeCommand("lucas.chat.focus"); await vista.configurar(true, "cuentas"); }),
  );
}

export function deactivate() {}
