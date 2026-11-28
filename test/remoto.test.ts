// test/remoto.test.ts — servidor real en un puerto libre
import { it, expect, afterEach, vi } from "vitest";
import { Agent, request } from "node:http";
import { Remoto } from "../src/remoto";

let r: Remoto | undefined;
afterEach(() => r?.cerrar());
async function montar() {
  const recibidos: unknown[] = [];
  r = new Remoto({ puerto: 0, raiz: process.cwd(), recibir: (m) => recibidos.push(m), alConectar: async () => [{ t: "reset", eventos: [] }] });
  return { r, puerto: await r.iniciar(), recibidos };
}
const pedir = (puerto: number, ruta: string, o: { metodo?: string; cuerpo?: unknown; cookie?: string; host?: string } = {}) =>
  fetch(`http://127.0.0.1:${puerto}${ruta}`, { method: o.metodo ?? "GET", body: o.cuerpo === undefined ? undefined : JSON.stringify(o.cuerpo),
    headers: { ...(o.cookie ? { cookie: o.cookie } : {}) } });
const entrar = async (puerto: number, pin: string) => {
  const res = await pedir(puerto, "/api/login", { metodo: "POST", cuerpo: { pin } });
  return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] };
};

it("sin cookie: 401; con PIN bueno: cookie y acceso", async () => {
  const { r, puerto, recibidos } = await montar();
  expect((await pedir(puerto, "/api/msg", { metodo: "POST", cuerpo: { t: "listo" } })).status).toBe(401);
  expect((await pedir(puerto, "/dist/webview.js")).status).toBe(401);
  const { status, cookie } = await entrar(puerto, r.pin);
  expect(status).toBe(204);
  expect(cookie).toMatch(/^lucas=[0-9a-f]{64}$/);
  expect((await pedir(puerto, "/api/msg", { metodo: "POST", cuerpo: { t: "listo" }, cookie })).status).toBe(204);
  expect(recibidos).toEqual([{ t: "listo" }]);
});

it("la cookie es HttpOnly, Secure y SameSite=Strict", async () => {
  const { r, puerto } = await montar();
  const res = await pedir(puerto, "/api/login", { metodo: "POST", cuerpo: { pin: r.pin } });
  expect(res.headers.get("set-cookie")).toMatch(/HttpOnly; Secure; SameSite=Strict/);
});

it("5 PIN malos bloquean el login, aunque luego llegue el bueno", async () => {
  const { r, puerto } = await montar();
  const malo = r.pin === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) expect((await entrar(puerto, malo)).status).toBe(401);
  expect((await entrar(puerto, r.pin)).status).toBe(429);
});

it("#17 300 logins en paralelo: como mucho 5 PIN evaluados", async () => {
  const { r, puerto } = await montar();
  const malo = r.pin === "000000" ? "111111" : "000000";
  // El atacante manda las cabeceras ya y el cuerpo después; 100 sockets a la vez (300 desbordan listen() en Windows)
  const agent = new Agent({ keepAlive: true, maxSockets: 100 }), cuerpo = JSON.stringify({ pin: malo });
  const st = await Promise.all(Array.from({ length: 300 }, () => new Promise<number>((ok, mal) => {
    const q = request({ host: "127.0.0.1", port: puerto, path: "/api/login", method: "POST", agent }, (res) => { res.resume(); ok(res.statusCode!); }).on("error", mal);
    q.flushHeaders(); setTimeout(() => q.end(cuerpo), 200);
  })));
  agent.destroy();
  expect(st.filter((s) => s === 401).length).toBeLessThanOrEqual(5);
  expect(st.filter((s) => s === 429).length).toBeGreaterThanOrEqual(295);
  expect((await entrar(puerto, r.pin)).status).toBe(429);
});

it("#21 el bloqueo es por cliente: otro usuario de la tailnet sigue entrando; la cookie caduca a las 12 h", async () => {
  const { r, puerto } = await montar();
  const malo = r.pin === "000000" ? "111111" : "000000";
  const como = (quien: string, pin: string) => fetch(`http://127.0.0.1:${puerto}/api/login`, { method: "POST", body: JSON.stringify({ pin }), headers: { "tailscale-user-login": quien } });
  for (let i = 0; i < 5; i++) await como("atacante@x", malo);
  expect((await como("atacante@x", r.pin)).status).toBe(429);
  const res = await como("usuario@x", r.pin);
  expect(res.status).toBe(204);
  expect(res.headers.get("set-cookie")).toMatch(/Max-Age=43200/);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const ahora = Date.now();
  const reloj = vi.spyOn(Date, "now").mockReturnValue(ahora + 12 * 3600_000 + 1);
  expect((await pedir(puerto, "/api/msg", { metodo: "POST", cuerpo: { t: "listo" }, cookie })).status).toBe(401);
  reloj.mockRestore();
});

it("Host ajeno: 403 (DNS rebinding)", async () => {
  const { puerto } = await montar();
  const status = await new Promise<number>((ok) => request({ host: "127.0.0.1", port: puerto, path: "/", headers: { host: "atacante.com" } },
    (res) => { res.resume(); ok(res.statusCode!); }).end());
  expect(status).toBe(403);
  const ts = await new Promise<number>((ok) => request({ host: "127.0.0.1", port: puerto, path: "/", headers: { host: "mi-pc.tailabc.ts.net" } },
    (res) => { res.resume(); ok(res.statusCode!); }).end());
  expect(ts).toBe(200);
});

it("un evento emitido llega por SSE, después del estado inicial", async () => {
  const { r, puerto } = await montar();
  const { cookie } = await entrar(puerto, r.pin);
  const res = await pedir(puerto, "/api/eventos", { cookie });
  const lector = res.body!.getReader();
  let texto = "";
  const leer = async (hasta: string) => { while (!texto.includes(hasta)) texto += new TextDecoder().decode((await lector.read()).value); };
  await leer('"reset"');
  r.emitir({ t: "evento", e: { t: "titulo", texto: "hola", ts: 1 } });
  await leer('"hola"');
  expect(texto).toContain(`data: {"t":"evento","e":{"t":"titulo","texto":"hola","ts":1}}`);
  await lector.cancel();
});

it("más de 10 MB por petición: 413", async () => {
  const { r, puerto } = await montar();
  const { cookie } = await entrar(puerto, r.pin);
  expect((await pedir(puerto, "/api/msg", { metodo: "POST", cuerpo: { x: "a".repeat(11 * 1024 * 1024) }, cookie })).status).toBe(413);
});
