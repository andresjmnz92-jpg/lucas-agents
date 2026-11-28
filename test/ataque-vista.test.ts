// test/ataque-vista.test.ts — la vista (sin VS Code: vscode simulado)
import { it, expect, vi } from "vitest";
vi.mock("vscode", () => ({ window: { showWarningMessage: vi.fn(), showInformationMessage: vi.fn() }, workspace: {}, commands: {}, Uri: {} }));
import { Vista } from "../src/vista";

function vista() {
  const v = new Vista({ globalState: { get: () => undefined, update: async () => {} }, secrets: { get: async () => undefined } } as never) as any;
  const enviados: any[] = [];
  v.enviar = (m: unknown) => enviados.push(m);
  return { v, enviados };
}

it("C10: preguntar con la señal ya abortada responde no de una, sin tarjeta", async () => {
  const { v, enviados } = vista();
  const a = new AbortController(); a.abort();
  const r = await Promise.race([v.preguntar({ de: "x", herramienta: "Bash", detalle: "ls" }, a.signal), new Promise((ok) => setTimeout(() => ok("colgado"), 50))]);
  expect(r).toEqual({ ok: false });
  expect(enviados).toEqual([]);
});

it("C9: al parar, la tarjeta pendiente se cierra en la vista", async () => {
  const { v, enviados } = vista();
  const a = new AbortController();
  const p = v.preguntar({ de: "x", herramienta: "Bash", detalle: "ls" }, a.signal);
  const id = enviados.find((m) => m.t === "evento").e.id;
  a.abort();
  expect(await p).toEqual({ ok: false });
  expect(enviados).toContainEqual({ t: "permisoCerrado", id });
});

it("C15: refrescar el catálogo sin Claude listo no deja una promesa rechazada suelta", async () => {
  const { v } = vista();
  v.carpeta = () => "C:/x";
  v.env = async () => { throw new Error("claude no está listo"); };
  await expect(v.refrescarCatalogo()).resolves.toBeUndefined();
});

it("C4: estado() nunca lanza y manda el estado mínimo con trabajando", async () => {
  const { v, enviados } = vista();
  v.catalogo = () => { throw new Error("catálogo raro"); };
  const s = { dirAgentes: "d", archivoHilo: "C:/h/x.jsonl", trabajando: false, agentes: [{ nombre: "claude", motor: "claude" }], orquestador: { nombre: "claude", permisos: "editar" } };
  await expect(v.estado(s)).resolves.toBeUndefined();
  expect(enviados.find((m) => m.t === "estado")).toMatchObject({ trabajando: false });
});

it("C1: /nuevo con un turno en curso se rechaza y no rehace la Sesion", async () => {
  const { v } = vista();
  const pedidas: boolean[] = [];
  const s = { trabajando: true };
  v.sesion = (nueva = false) => { pedidas.push(nueva); return Promise.resolve(s); };
  v.carpeta = () => "C:/x";
  await expect(v.recibir({ t: "nuevo" }, () => {})).rejects.toThrow(/turno en curso/);
  expect(pedidas).not.toContain(true);
});

it("C14: si Claude no está listo, el texto vuelve a la caja", async () => {
  const { v } = vista();
  v.sesion = () => Promise.resolve({ trabajando: false, agentes: [], orquestador: { nombre: "claude" }, archivoHilo: "x.jsonl" });
  v.carpeta = () => "C:/x"; v.configurar = async () => {}; v.estado = async () => {};
  v.estadoCuentas = async () => ({ claude: { ok: false, texto: "Falta la API key" } });
  const respuestas: any[] = [];
  await v.recibir({ t: "enviar", texto: "mi mensaje largo", imagenes: [] }, (x: unknown) => respuestas.push(x));
  expect(respuestas).toContainEqual({ t: "insertar", texto: "mi mensaje largo" });
});
