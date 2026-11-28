// src/remoto.ts — Lucas desde el celular: HTTP solo en 127.0.0.1; Tailscale Serve pone el HTTPS dentro de la tailnet.
import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { t, idioma } from "../media/i18n";

const LIMITE = 10 * 1024 * 1024, BLOQUEO = 5 * 60_000, SESION = 12 * 3600_000;
const TIPOS: Record<string, string> = { "/dist/webview.js": "text/javascript", "/media/estilos.css": "text/css" };

export class Remoto {
  readonly pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
  private server?: Server;
  private sesiones = new Map<string, number>();  // cookie → caduca
  private clientes = new Set<ServerResponse>();
  private intentos = new Map<string, { n: number; hasta: number }>();  // por cliente: intentos (en curso + fallidos) y bloqueo
  private global = { n: 0, desde: 0, hasta: 0 };  // tope para todos: 30 fallos en 5 min (por si el cliente se puede falsear)
  constructor(private o: { puerto: number; raiz: string; recibir: (m: unknown) => void; alConectar: () => Promise<unknown[]> }) {}

  iniciar() {
    this.server = createServer((req, res) => this.atender(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }));
    return new Promise<number>((ok, mal) => {
      this.server!.once("error", mal);
      this.server!.listen(this.o.puerto, "127.0.0.1", () => ok((this.server!.address() as { port: number }).port));
    });
  }
  cerrar() { for (const c of this.clientes) c.end(); this.server?.close(); }
  emitir(m: unknown) { for (const c of this.clientes) c.write(`data: ${JSON.stringify(m)}\n\n`); }

  private async atender(req: IncomingMessage, res: ServerResponse) {
    // Contra DNS rebinding: solo localhost o el nombre de la tailnet.
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (!["127.0.0.1", "localhost"].includes(host) && !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/i.test(host)) return fin(res, 403);
    const url = new URL(req.url ?? "/", "http://x").pathname;
    if (req.method === "POST" && url === "/api/login") return this.login(req, res);
    const cookie = /(?:^|;\s*)lucas=([0-9a-f]{64})/.exec(req.headers.cookie ?? "")?.[1];
    const dentro = !!cookie && (this.sesiones.get(cookie) ?? 0) > Date.now();
    if (req.method === "GET" && url === "/") return pagina(res, dentro);
    if (!dentro) return fin(res, 401);
    if (req.method === "GET" && TIPOS[url]) {
      res.writeHead(200, { "content-type": TIPOS[url], "cache-control": "no-store" });
      return res.end(await readFile(join(this.o.raiz, url)));
    }
    if (req.method === "POST" && url === "/api/msg") {
      const cuerpo = await leer(req);
      if (cuerpo === undefined) return fin(res, 413);
      this.o.recibir(JSON.parse(cuerpo));
      return fin(res, 204);
    }
    if (req.method === "GET" && url === "/api/eventos") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      this.clientes.add(res);
      const latido = setInterval(() => res.write(": latido\n\n"), 25000);
      req.on("close", () => { clearInterval(latido); this.clientes.delete(res); });
      for (const m of await this.o.alConectar()) res.write(`data: ${JSON.stringify(m)}\n\n`);
      return;
    }
    fin(res, 404);
  }

  private async login(req: IncomingMessage, res: ServerResponse) {
    // Tailscale Serve dice quién es en Tailscale-User-Login; sin él, la IP (detrás de Serve todos son 127.0.0.1 y comparten cupo).
    const quien = String(req.headers["tailscale-user-login"] ?? req.socket.remoteAddress ?? ""), ahora = Date.now();
    const c = this.intentos.get(quien) ?? { n: 0, hasta: 0 };
    if (ahora < this.global.hasta || ahora < c.hasta) return fin(res, 429);
    if (c.hasta) { c.n = 0; c.hasta = 0; }
    if (c.n >= 5) return fin(res, 429);
    c.n++; this.intentos.set(quien, c);  // se cuenta ANTES de leer el cuerpo: peticiones en paralelo no se cuelan
    let pin = "";
    try { pin = String(JSON.parse((await leer(req)) ?? "{}").pin ?? ""); } catch { /* cuerpo raro = PIN malo */ }
    const ok = pin.length === 6 && timingSafeEqual(Buffer.from(pin), Buffer.from(this.pin));
    if (!ok) {
      if (c.n >= 5) c.hasta = Date.now() + BLOQUEO;
      if (Date.now() - this.global.desde > BLOQUEO) this.global = { n: 0, desde: Date.now(), hasta: 0 };
      if (++this.global.n >= 30) this.global.hasta = Date.now() + BLOQUEO;
      return fin(res, 401);
    }
    this.intentos.delete(quien);
    const s = randomBytes(32).toString("hex");
    this.sesiones.set(s, Date.now() + SESION);
    res.writeHead(204, { "set-cookie": `lucas=${s}; Path=/; Max-Age=${SESION / 1000}; HttpOnly; Secure; SameSite=Strict` });
    res.end();
  }
}

const fin = (res: ServerResponse, codigo: number) => { res.writeHead(codigo); res.end(); };
function leer(req: IncomingMessage) {
  return new Promise<string | undefined>((ok, mal) => {
    const partes: Buffer[] = []; let n = 0;
    req.on("data", (b: Buffer) => { n += b.length; if (n <= LIMITE) partes.push(b); });  // lo que sobra se descarta sin guardarlo
    req.on("end", () => ok(n > LIMITE ? undefined : Buffer.concat(partes).toString("utf8")));
    req.on("error", mal);
  });
}

/** Sin cookie, el formulario del PIN; con cookie, el mismo webview.js de VS Code con un shim de acquireVsCodeApi. */
function pagina(res: ServerResponse, dentro: boolean) {
  const nonce = randomBytes(16).toString("base64");
  const script = dentro ? `document.documentElement.classList.add("web");
window.acquireVsCodeApi = () => ({ postMessage: (m) => fetch("/api/msg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(m) })
  .then((r) => { if (r.status === 401) location.reload(); }) });
new EventSource("/api/eventos").onmessage = (e) => window.dispatchEvent(new MessageEvent("message", { data: JSON.parse(e.data) }));`
    : `document.querySelector("form").onsubmit = async (ev) => { ev.preventDefault();
  const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin: document.querySelector("input").value }) });
  if (r.ok) location.reload(); else document.querySelector("p").textContent = r.status === 429 ? ${JSON.stringify(t("r.intentos"))} : ${JSON.stringify(t("r.pin.mal"))}; };`;
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "content-security-policy": `default-src 'none'; style-src 'self'; img-src 'self' data:; connect-src 'self'; script-src 'nonce-${nonce}'; form-action 'none'; frame-ancestors 'none'` });
  res.end(`<!DOCTYPE html><html lang="${idioma()}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Lucas</title>${dentro ? `<link rel="stylesheet" href="/media/estilos.css">` : ""}</head><body>
${dentro ? `<script nonce="${nonce}">${script}</script><script nonce="${nonce}" src="/dist/webview.js"></script>`
    : `<form><h1>Lucas</h1><label>${t("r.pin")} <input inputmode="numeric" maxlength="6" autocomplete="one-time-code" autofocus></label><button>${t("r.entrar")}</button><p></p></form><script nonce="${nonce}">${script}</script>`}
</body></html>`);
}
