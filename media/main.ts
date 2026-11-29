// media/main.ts — la UI del chat (corre en el webview, sin frameworks)
import { markdown, escapar } from "./markdown";
import { etiqueta, COMPLETO } from "./etiqueta";
import { robot, avatar, wordmark } from "./pixel";
import type { Evento } from "../src/hilo";
import type { InfoAgenteBeat, ResultadoBeat, Frecuencia } from "../src/beats-tipos";
import { frecuencia, enCuanto, ICONO_ESTADO, validarNombre } from "./beats";
import { crearPopups, menciones } from "./popup";
import { t, t as tr, ponerIdioma, type Clave } from "./i18n";
import { pintarSquads, formularioEquipo, contador, extrasHtml, clicExtra, type Equipo, type Reporte, type AgenteLucas, type Extras } from "./equipos";

declare function acquireVsCodeApi(): { postMessage(m: unknown): void };
const vscode = acquireVsCodeApi();
const post = (m: unknown) => vscode.postMessage(m);
const web = document.documentElement.classList.contains("web");  // abierto desde el celular (src/remoto.ts)

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, clase = "", html = "") => {
  const el = document.createElement(tag); el.className = clase; el.innerHTML = html; return el;
};
const quien = (n: string) => `${avatar(n)}<b>${escapar(n)}</b>`;
const ICONO = {
  hist: `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 2a6 6 0 1 1-5.7 4.1l1 .3A5 5 0 1 0 4.3 4.3L6 6H2V2l1.6 1.6A6 6 0 0 1 8 2zm-.5 3h1v3.3l2.3 1.4-.5.8-2.8-1.7z"/></svg>`,
  nuevo: `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7.5 3h1v4.5H13v1H8.5V13h-1V8.5H3v-1h4.5z"/></svg>`,
  movil: `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M5 1h6a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1zm0 1v10h6V2zm2.5 10.8a.7.7 0 1 0 1 0 .7.7 0 0 0-1 0z"/></svg>`,
  cfg: `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M7 1h2l.4 1.9 1.3.6 1.7-1 1.4 1.4-1 1.7.5 1.3L15 7v2l-1.9.4-.5 1.3 1 1.7-1.4 1.4-1.7-1-1.3.5L9 15H7l-.4-1.9-1.3-.5-1.7 1-1.4-1.4 1-1.7-.5-1.3L1 9V7l1.9-.4.5-1.3-1-1.7 1.4-1.4 1.7 1 1.3-.6zm1 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/></svg>`,
  enviar: `<svg viewBox="0 0 16 16" width="14" height="14"><path d="M7 14V5.4L3.7 8.7 3 8l5-5 5 5-.7.7L9 5.4V14z"/></svg>`,
  agentes: `<svg viewBox="0 0 16 16" width="16" height="16"><path d="M5 1h2v2H5zM2 3h8v1H3v5h4v1H2zm2 2h1v1H4zm3 0h1v1H7zM3 11h1v2H3zm3 0h1v2H6z"/><path d="M11.5 7a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm0 1a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM11 9h1v1.6l1 .7-.5.8-1.5-1z"/></svg>`,
  parar: `<svg viewBox="0 0 16 16" width="12" height="12"><rect x="3" y="3" width="10" height="10"/></svg>`,
};
const SUGERENCIAS: Clave[] = ["sug.1", "sug.2", "sug.3"];
const TIPS: Clave[] = ["tip.1", "tip.2", "tip.3", "tip.4", "tip.5"];

document.body.innerHTML = `
<header>${robot(1)}${wordmark(2)}<span id="titulo" data-tt="titulo.renombrar" data-t="hdr.nueva"></span>
<button class="icono" id="bAgentes" data-tt="hdr.squads" aria-pressed="false">${ICONO.agentes}</button><button class="icono" id="bHist" data-tt="hdr.historial">${ICONO.hist}</button><button class="icono" id="bNuevo" data-tt="hdr.nueva">${ICONO.nuevo}</button><button class="icono" id="bRemoto" data-tt="hdr.remoto">${ICONO.movil}</button><button class="icono" id="bCfg" data-tt="hdr.cuentas">${ICONO.cfg}</button></header>
<div id="cuentas" class="pantalla" hidden></div>
<div id="bienvenida" class="pantalla" hidden></div>
<div id="lista" hidden></div>
<section id="agentes" hidden></section>
<main id="hilo"></main>
<button id="bAbajo" data-tt="abajo" hidden>↓</button>
<div id="soltar" data-t="soltar" hidden></div>
<footer><ul id="sugerencias" hidden></ul><div id="menuMas" hidden><button data-a="adjuntarArchivo" data-t="mas.archivo"></button><button data-a="adjuntarSeleccion" data-t="mas.seleccion"></button><button data-a="pegar" data-t="mas.pegar"></button><input type="file" id="archivo" accept="image/*" multiple hidden></div>
<div class="menu-motor" id="menuClaude" hidden><b>${avatar("claude")} Claude</b>
<label><span data-t="sel.eleccion"></span><select id="sEleccion"><option value="lucas" data-t="sel.lucas"></option><option value="preguntar" data-t="sel.preguntar"></option><option value="fijo" data-t="sel.fijo"></option></select></label>
<label><span data-t="sel.modelo"></span><select id="sModelo"></select></label>
<label><span data-t="sel.esfuerzo"></span><select id="sEsfuerzo"></select></label>
<label><span data-t="sel.permisos"></span><select id="sPermisos"><option value="default" data-t="perm.default"></option><option value="acceptEdits" data-t="perm.acceptEdits"></option><option value="auto" data-t="perm.auto"></option><option value="bypassPermissions" data-t="perm.bypass"></option></select></label></div>
<div class="menu-motor" id="menuCodex" hidden><b>${avatar("codex")} Codex</b>
<label><span data-t="codex.modelo"></span><select id="sCodexModelo"></select></label>
<label><span data-t="codex.esfuerzo"></span><select id="sCodexEsfuerzo"></select></label>
<label><span data-t="codex.sandbox"></span><select id="sCodexSandbox"><option value="read-only" data-t="sb.leer"></option><option value="workspace-write" data-t="sb.escribir"></option><option value="danger-full-access" data-t="sb.total"></option></select></label></div>
<div class="caja"><div id="miniaturas"></div><textarea id="caja" rows="1"></textarea>
<div class="fila"><button class="icono" id="bMas" data-tt="adjuntar">+</button><button class="icono" id="bSlash" data-tt="comandos">/</button>
<button class="chip motor" id="bClaude" data-menu="menuClaude">${avatar("claude")}<span></span><i>▾</i></button>
<button class="chip motor" id="chipsCodex" data-menu="menuCodex" hidden>${avatar("codex")}<span></span><i>▾</i></button>
<button id="bEnviar">${ICONO.enviar}</button></div></div></footer>`;
const $ = (id: string) => document.getElementById(id)!;
function traducir() {
  document.querySelectorAll<HTMLElement>("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t as Clave)));
  document.querySelectorAll<HTMLElement>("[data-tt]").forEach((e) => (e.title = t(e.dataset.tt as Clave)));
}
traducir();
const popups = crearPopups(post);  // después de pintar el body: si no, el innerHTML de arriba la borra
const hilo = $("hilo"), caja = $("caja") as HTMLTextAreaElement, bEnviar = $("bEnviar") as HTMLButtonElement, lista = $("lista"),
  sug = $("sugerencias"), minis = $("miniaturas"), titulo = $("titulo"), bAbajo = $("bAbajo");
const sel = (id: string) => $(id) as HTMLSelectElement;

let agentes: string[] = [], orquestador = "claude", trabajando = false;
let imagenes: { tipo: string; datos: string; url: string }[] = [];
const vivo = new Map<string, { el: HTMLElement; texto: string }>();

// ---------- estado vacío ----------
function vacio(texto = escapar(t("vacio.hola", { n: orquestador }))) {
  hilo.innerHTML = `<div class="vacio">${robot(6, "parpadea")}${wordmark(4)}<p>${texto}</p>
    <div class="ideas">${SUGERENCIAS.map((s) => `<button class="idea">${escapar(t(s))}</button>`).join("")}</div>
    <p class="tip"></p><p class="tip">${t("vacio.shift")}</p></div>`;
  hilo.querySelectorAll<HTMLButtonElement>(".idea").forEach((b) => b.addEventListener("click", () => { caja.value = b.textContent!; crecer(); caja.focus(); }));
  ponerTip();
}
let nTip = Math.floor(Math.random() * TIPS.length);
function ponerTip() { const t = hilo.querySelector(".tip"); if (t) t.textContent = tr("tip", { x: tr(TIPS[nTip++ % TIPS.length]) }); }
setInterval(ponerTip, 8000);

// ---------- scroll: solo arrastra si estás abajo ----------
let pegado = true;
hilo.addEventListener("scroll", () => {
  pegado = hilo.scrollHeight - hilo.scrollTop - hilo.clientHeight < 40;
  if (pegado) bAbajo.hidden = true;
});
function abajo() { if (pegado) hilo.scrollTop = hilo.scrollHeight; else bAbajo.hidden = false; }
bAbajo.addEventListener("click", () => { pegado = true; abajo(); bAbajo.hidden = true; });

// ---------- pintar eventos ----------
const pensando = h("div", "pensando");
function ponerPensando(v: boolean) {
  if (v) { pensando.innerHTML = `${avatar(orquestador, "anima")}<span>${t("pensando")}</span>`; hilo.append(pensando); abajo(); }
  else if (pensando.isConnected) { pensando.innerHTML = `${avatar(orquestador)}<span>${t("listo")}</span>`; setTimeout(() => !trabajando && pensando.remove(), 1500); }
}
function agregar(el: HTMLElement) {
  hilo.querySelector(".vacio")?.remove();
  hilo.insertBefore(el, pensando.isConnected ? pensando : null); abajo(); return el;
}
function burbuja(de: string) {
  return agregar(h("div", `msg ${de === "usuario" ? "yo" : "agente"}`,
    de === "usuario" ? `<div class="cuerpo md"></div>` : `<div class="quien">${quien(de)}</div><div class="cuerpo md"></div><div class="herramientas"></div>`));
}
function conCopiar(el: HTMLElement, md: string) {
  el.innerHTML = markdown(md);
  menciones(el, agentes);
  el.querySelectorAll("pre").forEach((pre) => pre.prepend(h("button", "copiar", t("copiar"))));
}

// Herramientas seguidas de un mismo agente: una sola fila plegada.
function resumen(g: HTMLElement) {
  const n = g.querySelector(".items")!.childElementCount, abierto = !g.querySelector<HTMLElement>(".items")!.hidden;
  g.querySelector(".resumen")!.innerHTML = g.classList.contains("activo")
    ? `${avatar(g.dataset.de!, "anima")}<span>${escapar(g.dataset.ultima!)}…</span>`
    : `<span class="flechita">${abierto ? "▾" : "▸"}</span><span>${t(n === 1 ? "uso.1" : "uso.n", { n })}</span>`;
}
function cerrarGrupos() {
  hilo.querySelectorAll<HTMLElement>(".herrs.activo").forEach((g) => { g.classList.remove("activo"); resumen(g); });
}
function herramienta(e: Extract<Evento, { t: "herramienta" }>) {
  const destino = vivo.get(e.de)?.el.querySelector<HTMLElement>(".herramientas");
  const ultimo = (destino ?? hilo).lastElementChild as HTMLElement | null;
  let g = ultimo === pensando ? (pensando.previousElementSibling as HTMLElement | null) : ultimo;
  if (!g?.classList.contains("herrs") || g.dataset.de !== e.de) {
    cerrarGrupos();
    g = h("div", "herrs", `<button class="resumen"></button><div class="items" hidden></div>`);
    g.dataset.de = e.de;
    if (destino) destino.append(g); else agregar(g);
  }
  const [hecho, haciendo] = etiqueta(e.nombre, e.detalle);
  const item = h("div", "herr"); item.textContent = hecho; item.title = e.detalle;
  g.querySelector(".items")!.append(item);
  g.dataset.ultima = haciendo;
  if (trabajando) g.classList.add("activo");
  resumen(g); abajo();
}

function pintar(e: Evento) {
  if (e.t === "herramienta") return herramienta(e);
  cerrarGrupos();
  if (e.t === "titulo") { titulo.removeAttribute("data-t"); titulo.textContent = e.texto; return; }
  if (e.t === "delta") {
    let v = vivo.get(e.de);
    if (!v) { v = { el: burbuja(e.de), texto: "" }; vivo.set(e.de, v); }
    v.texto += e.texto;
    conCopiar(v.el.querySelector(".cuerpo")!, v.texto); abajo();
  } else if (e.t === "mensaje" && e.de === "sistema") {  // avisos de Lucas (migración, actualización): una línea suave, sin avatar
    agregar(h("div", "aviso-suave")).textContent = e.texto;
  } else if (e.t === "mensaje") {
    const v = vivo.get(e.de); vivo.delete(e.de);
    if (e.de === "usuario") return conCopiar(burbuja("usuario").querySelector(".cuerpo")!, e.texto);
    if (e.para === "usuario") {
      const el = v?.el ?? burbuja(e.de);
      conCopiar(el.querySelector(".cuerpo")!, e.texto); abajo(); return;
    }
    if (v && !v.el.querySelector(".herramientas")!.childElementCount) v.el.remove();  // el texto vivo pasa a la tarjeta
    const card = agregar(h("div", "interno plegado", `<div class="quien">${quien(e.de)} <span class="flecha">→</span> ${quien(e.para)}${e.modelo ? ` · ${escapar(e.modelo)}` : ""}</div><div class="cuerpo md"></div>`));
    conCopiar(card.querySelector(".cuerpo")!, e.texto);
  } else if (e.t === "modelo") { auto = e.modelo; pintarPrefs();
  } else if (e.t === "permiso" && e.opciones) {  // "Preguntarme": qué modelo usa el agente al que Lucas delega
    const nombre = (v: string) => e.opciones!.find((o) => o.value === v)?.nombre ?? v;
    const card = agregar(h("div", "tarjeta permiso", `<div class="quien">${t("modelo.quiere", { m: escapar(nombre(e.propuesto!)) })} <span class="detalle"></span></div>
      <div class="botones"><button class="primario" data-usar="propuesto">${escapar(t("modelo.usar", { m: nombre(e.propuesto!) }))}</button>
      <select class="chip">${e.opciones.filter((o) => o.value !== e.propuesto).map((o) => `<option value="${escapar(o.value)}">${escapar(o.nombre)}</option>`).join("")}</select><button data-usar="otro">${t("usar")}</button></div>`));
    card.querySelector(".detalle")!.textContent = e.detalle; card.dataset.id = e.id;
    card.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", () => {
      const valor = b.dataset.usar === "otro" ? card.querySelector("select")!.value : e.propuesto!;
      post({ t: "permiso", id: e.id, ok: true, valor });
      card.querySelector(".botones")!.textContent = t("modelo.usando", { m: nombre(valor) });
    }, { once: true }));
  } else if (e.t === "permiso") {
    const card = agregar(h("div", "tarjeta permiso", `<div class="quien">${quien(e.de)} ${t("permiso.quiere")} <code>${escapar(e.herramienta)}</code></div>
      <div class="detalle"></div><div class="botones"><button class="primario" data-ok="1">${t("permitir")}</button><button data-ok="0">${t("denegar")}</button></div>`));
    card.querySelector(".detalle")!.textContent = etiqueta(e.herramienta, e.detalle)[0]; card.dataset.id = e.id;
    card.querySelector<HTMLElement>(".detalle")!.title = e.detalle;
    if (COMPLETO.has(e.herramienta)) card.querySelector(".detalle")!.classList.add("completo");  // diff o código: se ve entero
    card.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const ok = b.dataset.ok === "1";
      post({ t: "permiso", id: e.id, ok });
      card.querySelector(".botones")!.innerHTML = t(ok ? "permitido" : "denegado");
    }, { once: true }));
  } else if (e.t === "cambios") {
    const n = e.archivos.length;
    const card = agregar(h("div", "tarjeta cambios", `<details><summary>${t(n === 1 ? "cambios.1" : "cambios.n", { n })} · ${t("cambios.ver")}</summary></details>`));
    const det = card.querySelector("details")!;
    for (const f of e.archivos) {
      const fila = h("div", "fila", `<code></code><span class="esp"></span><button data-a="diff">${t("ver.diff")}</button><button class="enlace discreto" data-a="rechazar">${t("rechazar")}</button>`);
      fila.querySelector("code")!.textContent = f;
      fila.addEventListener("click", (ev) => {
        const a = (ev.target as HTMLElement).dataset.a;
        if (a === "diff") post({ t: "diff", archivo: f });
        if (a === "rechazar") { post({ t: "rechazar", archivo: f }); fila.remove(); if (!card.querySelector(".fila")) card.remove(); }
      });
      det.append(fila);
    }
    const pie = h("div", "botones", `<button data-a="todo">${t("deshacer.todo")}</button>`);
    pie.addEventListener("click", (ev) => {
      const a = (ev.target as HTMLElement).dataset.a;
      if (a === "todo") pie.innerHTML = `<span>${t("deshacer.seguro", { n })}</span><button class="primario" data-a="si">${t("deshacer.si")}</button><button data-a="no">${t("cancelar")}</button>`;
      if (a === "no") pie.innerHTML = `<button data-a="todo">${t("deshacer.todo")}</button>`;
      if (a === "si") { card.querySelectorAll("code").forEach((c) => post({ t: "rechazar", archivo: c.textContent })); card.remove(); }
    });
    det.append(pie);
  } else if (e.t === "error") {
    const el = agregar(h("div", "error")); el.textContent = `✗ ${e.de}: ${e.texto}`;
  }
}

hilo.addEventListener("click", (ev) => {
  const t = ev.target as HTMLElement;
  if (t.classList.contains("copiar")) {
    void navigator.clipboard.writeText(t.parentElement!.querySelector("code")?.textContent ?? "");
    t.textContent = tr("copiado"); setTimeout(() => (t.textContent = tr("copiar")), 1200);
  } else if (t.closest(".resumen")) {
    const g = t.closest<HTMLElement>(".herrs")!, items = g.querySelector<HTMLElement>(".items")!;
    items.hidden = !items.hidden; resumen(g);
  } else if (t.closest(".mencion, .quien .avatar, .quien b")) {  // avatar, nombre o @nombre: pop-up directo
    const n = t.closest<HTMLElement>(".mencion")?.dataset.agente ?? t.closest(".quien")!.querySelector("b")?.textContent;
    if (n && n !== "usuario") popups.abrir(n);
  } else t.closest(".interno")?.classList.toggle("plegado");
});

// ---------- título: clic para renombrar ----------
titulo.addEventListener("click", () => {
  const antes = titulo.textContent!;
  titulo.contentEditable = "true"; titulo.focus();
  getSelection()?.selectAllChildren(titulo);
  const fin = (guardar: boolean) => {
    titulo.contentEditable = "false"; titulo.onkeydown = titulo.onblur = null;
    const nuevo = titulo.textContent!.trim();
    if (guardar && nuevo && nuevo !== antes) post({ t: "renombrar", texto: nuevo }); else titulo.textContent = antes;
  };
  titulo.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); fin(true); } if (ev.key === "Escape") fin(false); };
  titulo.onblur = () => fin(true);
});

// ---------- modelo, esfuerzo y permisos ----------
type Prefs = { eleccion?: string; modelo?: string; esfuerzo?: string; permisos?: string; codexModelo?: string; codexEsfuerzo?: string; codexSandbox?: string };
type Modelo = { value: string; displayName: string; supportedEffortLevels?: string[] };
type ModeloCodex = { slug: string; nombre: string; niveles: string[] };
let auto = "";  // modelo que Lucas eligió para el turno ("Auto → Sonnet 5.5")
let prefs: Prefs = {}, modelos: Modelo[] = [], codexModelos: ModeloCodex[] | undefined;
// Sin caché ni Claude listo: los modelos de hoy con su id completo.
const MODELOS_FIJOS: Modelo[] = [["claude-fable-5-2", "Fable 5.2"], ["claude-opus-5-5", "Opus 5.5"], ["claude-sonnet-5-5", "Sonnet 5.5"], ["claude-haiku-5-5", "Haiku 5.5"]]
  .map(([value, displayName]) => ({ value, displayName }));
const opciones = (s: HTMLSelectElement, lista: [string, string][], valor = "") => {
  s.innerHTML = lista.map(([v, t]) => `<option value="${escapar(v)}">${escapar(t)}</option>`).join("");
  s.value = lista.some(([v]) => v === valor) ? valor : lista[0][0];
};
function pintarPrefs() {
  const lm = modelos.length ? modelos : MODELOS_FIJOS;
  sel("sEleccion").value = prefs.eleccion ?? "lucas";
  opciones(sel("sModelo"), [["", sel("sEleccion").value !== "lucas" ? t("por.defecto") : auto ? `${t("auto")} → ${auto}` : t("auto")], ...lm.filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName])], prefs.modelo);
  const niveles = lm.find((m) => m.value === prefs.modelo)?.supportedEffortLevels ?? ["low", "medium", "high", "xhigh", "max"];
  const NOMBRE = (n: string) => ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"].includes(n) ? t(`nivel.${n}` as Clave) : n;
  opciones(sel("sEsfuerzo"), [["", t("esf.normal")], ...niveles.map((n): [string, string] => [n, t("esf", { x: NOMBRE(n) })])], prefs.esfuerzo);
  sel("sPermisos").value = prefs.permisos ?? "default";
  if (codexModelos) {
    opciones(sel("sCodexModelo"), [["", t("gpt.defecto")], ...codexModelos.map((m): [string, string] => [m.slug, `GPT: ${m.nombre}`])], prefs.codexModelo);
    const nc = codexModelos.find((m) => m.slug === prefs.codexModelo)?.niveles ?? [...new Set(codexModelos.flatMap((m) => m.niveles))];
    opciones(sel("sCodexEsfuerzo"), [["", t("razon.normal")], ...nc.map((n): [string, string] => [n, t("razon", { x: NOMBRE(n) })])], prefs.codexEsfuerzo);
    sel("sCodexSandbox").value = prefs.codexSandbox ?? "workspace-write";
  }
  $("chipsCodex").hidden = !codexModelos;
  peligro();
}
/** Los chips muestran solo lo esencial ("Claude · Auto", "Codex · GPT por defecto"); el resto vive en su menú. */
function peligro() {
  const pc = sel("sPermisos").value === "bypassPermissions", px = sel("sCodexSandbox").value === "danger-full-access";
  sel("sPermisos").classList.toggle("peligro", pc); sel("sCodexSandbox").classList.toggle("peligro", px);
  const modelo = sel("sModelo").selectedOptions[0]?.text ?? t("auto");
  $("bClaude").classList.toggle("peligro", pc); $("bClaude").querySelector("span")!.textContent = `${pc ? "⚠ " : ""}Claude · ${modelo}`;
  const cx = codexModelos?.find((m) => m.slug === prefs.codexModelo)?.nombre ?? t("chip.gpt");
  $("chipsCodex").classList.toggle("peligro", px); $("chipsCodex").querySelector("span")!.textContent = `${px ? "⚠ " : ""}Codex · ${cx}`;
}
document.querySelectorAll<HTMLElement>("button.motor").forEach((b) => b.addEventListener("click", (ev) => {
  ev.stopPropagation();
  const m = $(b.dataset.menu!), abrir = m.hidden;
  document.querySelectorAll<HTMLElement>(".menu-motor").forEach((x) => (x.hidden = true));
  m.hidden = !abrir;
}));
document.addEventListener("click", (ev) => {
  if (!(ev.target as HTMLElement).closest(".menu-motor")) document.querySelectorAll<HTMLElement>(".menu-motor").forEach((x) => (x.hidden = true));
});
const CAMPOS: [string, keyof Prefs][] = [["sEleccion", "eleccion"], ["sModelo", "modelo"], ["sEsfuerzo", "esfuerzo"], ["sPermisos", "permisos"], ["sCodexModelo", "codexModelo"], ["sCodexEsfuerzo", "codexEsfuerzo"], ["sCodexSandbox", "codexSandbox"]];
for (const [id, k] of CAMPOS) sel(id).addEventListener("change", () => {
  prefs = { ...prefs, [k]: sel(id).value || undefined };
  peligro();
  if (k === "modelo" || k === "codexModelo" || k === "eleccion") {  // otro modelo puede no tener el nivel elegido: se repinta y se guarda lo que quedó
    pintarPrefs(); prefs = { ...prefs, esfuerzo: sel("sEsfuerzo").value || undefined, codexEsfuerzo: sel("sCodexEsfuerzo").value || undefined };
  }
  post({ t: "prefs", prefs });
});

// ---------- mensajes del host ----------
function ponerTrabajando(v: boolean) {
  if (v && trabajando && bEnviar.classList.contains("parando")) return;  // sigue parando: no vuelve a mostrar Parar
  if (v !== trabajando) ponerPensando(v);
  trabajando = v; bEnviar.innerHTML = v ? ICONO.parar : ICONO.enviar; bEnviar.title = t(v ? "parar" : "enviar");
  bEnviar.classList.toggle("parar", v); bEnviar.classList.remove("parando"); bEnviar.disabled = false;
  if (!v) cerrarGrupos();
}
window.addEventListener("message", ({ data: m }) => {
  if (popups.recibir(m)) return;
  if (m.t === "evento") pintar(m.e);
  if (m.t === "permisoCerrado")  // el turno se paró: la tarjeta (chat o pop-up) ya no espera respuesta
    document.querySelectorAll<HTMLElement>(`.tarjeta.permiso[data-id="${CSS.escape(m.id)}"] .botones`).forEach((b) => (b.textContent = t("cancelado")));
  if (m.t === "estado") {
    agentes = m.agentes; orquestador = m.orquestador; prefs = m.prefs ?? {}; modelos = m.modelos ?? []; comandosClaude = m.comandos ?? [];
    codexModelos = m.codex; pintarPrefs(); ponerTrabajando(m.trabajando);
    caja.placeholder = t("caja.ph", { n: orquestador });
    if (!hilo.childElementCount) vacio();
  }
  if (m.t === "reset") { vivo.clear(); pensando.remove(); titulo.dataset.t = "hdr.nueva"; titulo.textContent = t("hdr.nueva");
    if (m.eventos.length) { hilo.innerHTML = ""; m.eventos.forEach(pintar); } else vacio(); }
  if (m.t === "insertar") { caja.setRangeText(m.texto, caja.selectionStart, caja.selectionEnd, "end"); crecer(); caja.focus(); }
  if (m.t === "imagen") { imagenes.push({ tipo: m.tipo, datos: m.datos, url: `data:${m.tipo};base64,${m.datos}` }); pintarMiniaturas(); }
  if (m.t === "sinCarpeta") { vacio(t("vacio.carpeta")); caja.disabled = true; }
  if (m.t === "cuentas") recibirCuentas(m.cuentas, m.vista);
  if (m.t === "idioma") aplicarIdioma(m.idioma);
  if (m.t === "diffTexto") conCopiar(agregar(h("div", "tarjeta md")), `**${m.archivo}**\n\n\`\`\`diff\n${m.texto || t("sin.diff")}\n\`\`\``);
  if (m.t === "hilos") {
    lista.innerHTML = m.lista.length ? "" : `<p>${t("sin.hilos")}</p>`;
    for (const x of m.lista as { archivo: string; titulo?: string; ts: number }[]) {
      const b = h("button", "hilo-item", `<span></span><span class="cuando"></span>`);
      b.firstElementChild!.textContent = x.titulo ?? x.archivo.replace(/\.jsonl$/, "");
      b.lastElementChild!.textContent = haceCuanto(x.ts);
      b.addEventListener("click", () => { post({ t: "abrirHilo", archivo: x.archivo }); lista.hidden = true; });
      lista.append(b);
    }
    lista.hidden = false;
  }
});
function haceCuanto(ts: number) {
  if (!ts) return "";
  const min = Math.round((Date.now() - ts) / 60000);
  return min < 1 ? t("ahora") : min < 60 ? t("hace.min", { n: min }) : min < 1440 ? t("hace.h", { n: Math.round(min / 60) }) : t("hace.d", { n: Math.round(min / 1440) });
}

// ---------- cuentas y bienvenida (suscripción del CLI o API key, por motor) ----------
type Cuenta = { modo: string; ok: boolean; texto: string; instalado: boolean; cuenta?: string };
type Motor = "claude" | "codex";
const MOTORES: [Motor, string][] = [["claude", "Claude"], ["codex", "Codex"]];
const INSTALAR: Record<Motor, string> = { claude: "npm i -g @anthropic-ai/claude-code", codex: "npm i -g @openai/codex" };
const cuentas = $("cuentas"), bienvenida = $("bienvenida");
let idiomaActual = "es", ultimasCuentas: Record<Motor, Cuenta> | undefined, paso = 1;
const esperando = new Set<Motor>();  // login abierto en la terminal: el host sondea y responde con las cuentas

function recibirCuentas(c: Record<Motor, Cuenta>, vista?: "cuentas" | "bienvenida") {
  ultimasCuentas = c; estadoCuentas = c; esperando.clear();
  if (vista === "bienvenida" && !web) { paso = 1; bienvenida.hidden = false; }
  if (vista === "cuentas") { bienvenida.hidden = true; cuentas.hidden = false; }
  if (!cuentas.hidden) pintarCuentas(c);
  if (!bienvenida.hidden) pintarBienvenida();
  if (!panel.hidden) pintarAgentes();
}
const accion = (motor: Motor, a: string) => {
  if (a === "copiar") return void navigator.clipboard.writeText(INSTALAR[motor]);
  if (a === "login") esperando.add(motor);
  post({ t: "cuenta", motor, accion: a });
  if (!cuentas.hidden && ultimasCuentas) pintarCuentas(ultimasCuentas);
  if (!bienvenida.hidden) pintarBienvenida();
};
const botonesAccion = (raiz: HTMLElement, motor: Motor) => raiz.querySelectorAll<HTMLElement>("[data-c]").forEach((b) =>
  b.addEventListener("click", () => { accion(motor, b.dataset.c!); if (b.dataset.c === "copiar") b.textContent = t("copiado"); }));
/** Lo que falta para conectar un motor: instalarlo, o iniciar sesión (o una API key). */
function conectar(motor: Motor, c: Cuenta, grande: boolean) {
  if (!c.instalado) return `<p class="nota">${t(motor === "claude" ? "ob.noinstalado.claude" : "ob.noinstalado.codex")}</p><code class="comando">${INSTALAR[motor]}</code>
    <div class="botones"><button data-c="copiar">${t("ob.copiar")}</button><button data-c="comprobar">${t("ob.comprobar")}</button></div>`;
  if (esperando.has(motor)) return `<p class="esperando">${robot(1, "anima")}<span>${t("ob.esperando")}</span></p>`;
  return `<div class="botones${grande ? " columna" : ""}"><button class="primario${grande ? " grande" : ""}" data-c="login">${t(grande ? (motor === "claude" ? "ob.login.claude" : "ob.login.codex") : "c.login")}</button>
    <button class="enlace" data-c="apikey">${t("ob.apikey")}</button></div>`;
}
const quienConectado = (c: Cuenta) => c.cuenta ? t("ob.conectado.como", { c: escapar(c.cuenta) }) : t("ob.conectado");

function pintarCuentas(c: Record<Motor, Cuenta>) {
  cuentas.innerHTML = `<div class="barra-pantalla"><b>${t("hdr.cuentas")}</b><span class="esp"></span><button class="icono cerrar" title="${t("cerrar")}" aria-label="${t("cerrar")}">✕</button></div>
    <div class="contenido-pantalla"><label class="idioma">${t("idioma")} <select><option value="es">Español</option><option value="en">English</option><option value="pt">Português</option></select></label></div>`;
  const cont = cuentas.querySelector<HTMLElement>(".contenido-pantalla")!, si = cuentas.querySelector("select")!;
  si.value = idiomaActual;
  si.addEventListener("change", () => { aplicarIdioma(si.value); post({ t: "idioma", idioma: si.value }); });
  cuentas.querySelector(".cerrar")!.addEventListener("click", () => (cuentas.hidden = true));
  for (const [motor, nombre] of MOTORES) {
    const x = c[motor], metodo = t(x.modo === "apikey" ? "c.apikey" : "c.suscripcion");
    const card = h("div", `tarjeta-motor ${motor}`, `<div class="cab">${avatar(motor)}<b>${nombre}</b><span class="esp"></span>
      <span class="estado ${x.ok ? "ok" : "falta"}">${t(x.ok ? "ob.conectado" : "ob.noconectado")}</span></div>
      ${x.ok ? `<div class="dato">${x.cuenta ? t("c.cuenta", { c: escapar(x.cuenta) }) : escapar(x.texto)}</div><div class="dato">${t("c.metodo", { x: metodo })}</div>
        <div class="botones">${x.modo === "apikey" ? `<button data-c="login">${t("c.login")}</button>` : `<button data-c="apikey">${t("c.aapikey")}</button>`}
        <button data-c="olvidar" title="${t("c.olvidar.d")}">${t("c.olvidar")}</button></div>`
      : conectar(motor, x, false)}`);
    botonesAccion(card, motor);
    cont.append(card);
  }
  cont.append(h("p", "ayuda", escapar(t("aviso.claude"))));
}
$("bCfg").addEventListener("click", () => (cuentas.hidden ? post({ t: "configurar" }) : (cuentas.hidden = true)));

function pintarBienvenida() {
  const c = ultimasCuentas;
  if (!c) return;
  const titulo = (["ob.idioma.t", "ob.claude.t", "ob.codex.t", "ob.listo.t"] as const)[paso - 1], desc = (["ob.idioma.d", "ob.claude.d", "ob.codex.d", "ob.listo.d"] as const)[paso - 1];
  const motor: Motor | undefined = paso === 2 ? "claude" : paso === 3 ? "codex" : undefined;
  const cuerpo = paso === 1
    ? `<div class="idiomas">${[["es", "Español"], ["en", "English"], ["pt", "Português"]].map(([v, n]) => `<button class="opcion${v === idiomaActual ? " elegida" : ""}" data-i="${v}">${n}</button>`).join("")}</div>`
    : motor ? (c[motor].ok ? `<p class="conectado">✔ ${quienConectado(c[motor])}</p>` : conectar(motor, c[motor], true))
    : `<div class="resumen-ob">${MOTORES.map(([m, n]) => `<div class="${c[m].ok ? "ok" : "no"}">${avatar(m)}<b>${n}</b><span class="esp"></span><span>${c[m].ok ? `✔ ${quienConectado(c[m])}` : `— ${t("ob.noconectado")}`}</span></div>`).join("")}</div>
      ${c.claude.ok ? "" : `<p class="nota">${t("ob.sinclaude")}</p>`}`;
  const siguiente = paso === 4 ? t("ob.empezar") : paso === 3 && !c.codex.ok ? t("ob.saltar") : t("ob.siguiente");
  bienvenida.innerHTML = `<div class="progreso">${[1, 2, 3, 4].map((n) => `<span class="${n <= paso ? "hecho" : ""}"></span>`).join("")}</div>
    <div class="contenido-pantalla ob"><small class="nota">${t("ob.paso", { n: paso })}</small>${robot(paso === 4 ? 6 : 4, "parpadea")}${paso === 1 ? wordmark(3) : ""}
      <h2>${t(titulo)}</h2><p class="nota">${t(desc)}</p><div class="paso">${cuerpo}</div></div>
    <div class="nav-ob"><button data-n="atras"${paso === 1 ? " hidden" : ""}>${t("ob.atras")}</button><span class="esp"></span><button class="primario" data-n="siguiente">${siguiente}</button></div>`;
  if (motor) botonesAccion(bienvenida, motor);
  bienvenida.querySelectorAll<HTMLElement>("[data-i]").forEach((b) => b.addEventListener("click", () => {
    aplicarIdioma(b.dataset.i!); post({ t: "idioma", idioma: b.dataset.i });
  }));
  bienvenida.querySelectorAll<HTMLElement>("[data-n]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.n === "atras") paso--;
    else if (paso < 4) paso++;
    else { bienvenida.hidden = true; post({ t: "bienvenidaLista" }); if (hilo.querySelector(".vacio")) vacio(); caja.focus(); return; }
    pintarBienvenida();
  }));
}

// ---------- caja de entrada ----------
function crecer() { caja.style.height = "auto"; caja.style.height = `${Math.min(caja.scrollHeight, 240)}px`; }
// "/": primero los de Lucas; después los reales de Claude (supportedCommands del SDK, skills incluidas), que van tal cual al orquestador.
type Sugerencia = { texto: string; grupo?: string; desc?: string };
const COMANDOS: Sugerencia[] = ["/nuevo", "/historial", "/parar", "/renombrar ", "/agente "].map((texto) => ({ texto, grupo: "Lucas" }));
let comandosClaude: { nombre: string; descripcion: string }[] = [];
let sugeridas: Sugerencia[] = [], elegida = 0, token = "";

function actualizarSugerencias() {
  const antes = caja.value.slice(0, caja.selectionStart);
  const m = antes.match(/(?:^|\s)(@[\w-]*)$/) ?? antes.match(/^(\/[\w:.-]*)$/);
  token = m?.[1] ?? "";
  const q = token.slice(1).toLowerCase();  // buscador: filtra por nombre y descripción mientras se escribe
  sugeridas = !token ? [] : token[0] === "@"
    ? agentes.map((a) => ({ texto: `@${a} ` })).filter((a) => a.texto.startsWith(token))
    : [...COMANDOS.filter((c) => c.texto.startsWith(token)),
      ...comandosClaude.filter((c) => `${c.nombre} ${c.descripcion}`.toLowerCase().includes(q))
        .sort((a, b) => +!a.nombre.toLowerCase().includes(q) - +!b.nombre.toLowerCase().includes(q)).map((c) => ({ texto: `/${c.nombre} `, grupo: "Claude", desc: c.descripcion }))].slice(0, 60);
  elegida = 0; pintarSugerencias();
}
function pintarSugerencias() {
  sug.hidden = !sugeridas.length;
  sug.innerHTML = "";
  sugeridas.forEach((o, i) => { const li = h("li", i === elegida ? "activa" : "", `<b></b><span class="desc"></span><span class="tag"></span>`);
    li.querySelector("b")!.textContent = o.texto.trim(); li.querySelector(".desc")!.textContent = o.desc ?? ""; li.querySelector(".tag")!.textContent = o.grupo ?? "";
    li.addEventListener("mousedown", (ev) => { ev.preventDefault(); elegida = i; completar(); }); sug.append(li); });
}
function completar() {
  const fin = caja.selectionStart;
  caja.setRangeText(sugeridas[elegida].texto, fin - token.length, fin, "end");
  sugeridas = []; pintarSugerencias(); caja.focus();
}

function enviar() {
  const texto = caja.value.trim();
  if (!texto && !imagenes.length) return;
  const [cmd, ...resto] = texto.split(" ");
  const conocido = (c: string) => COMANDOS.some((x) => x.texto.trim() === c) || comandosClaude.some((x) => `/${x.nombre}` === c);
  if (cmd === "/parar") { if (trabajando) parar(); }
  else if (cmd === "/nuevo" || cmd === "/historial") post({ t: cmd.slice(1) });
  else if (/^\/\S/.test(cmd) && !conocido(cmd)) {  // un /x que no existe no gasta un turno: se avisa con los parecidos y el texto se queda
    const q = cmd.slice(1, 4).toLowerCase(), cerca = [...COMANDOS.map((c) => c.texto.trim()), ...comandosClaude.map((c) => `/${c.nombre}`)].filter((c) => c.toLowerCase().includes(q)).slice(0, 5);
    return pintar({ t: "error", de: "Lucas", texto: `${t("cmd.desconocido", { c: cmd })}${cerca.length ? t("cmd.quisiste", { l: cerca.join(", ") }) : ""}`, ts: Date.now() });
  }
  else if (cmd === "/agente") post({ t: "agente", nombre: resto.join(" ").trim() });
  else if (cmd === "/renombrar") { if (resto.join(" ").trim()) post({ t: "renombrar", texto: resto.join(" ").trim() }); }
  else {
    if (trabajando) return;
    post({ t: "enviar", texto, imagenes: imagenes.map(({ tipo, datos }) => ({ tipo, datos })) });
    imagenes = []; pintarMiniaturas(); pegado = true; ponerTrabajando(true);
  }
  caja.value = ""; crecer(); actualizarSugerencias();
}

caja.addEventListener("input", () => { crecer(); actualizarSugerencias(); });
caja.addEventListener("keydown", (ev) => {
  if (sugeridas.length) {
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault();
      elegida = (elegida + (ev.key === "ArrowDown" ? 1 : sugeridas.length - 1)) % sugeridas.length; pintarSugerencias(); return; }
    if (ev.key === "Tab" || (ev.key === "Enter" && !ev.shiftKey)) { ev.preventDefault(); completar(); return; }
    if (ev.key === "Escape") { sugeridas = []; pintarSugerencias(); return; }
  }
  if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); enviar(); }
});
/** Parar tarda unos segundos en cerrar el turno: el botón lo dice al instante. */
function parar() {
  post({ t: "parar" });
  bEnviar.classList.add("parando"); bEnviar.disabled = true; bEnviar.title = t("parando"); bEnviar.textContent = t("parando");
  if (pensando.isConnected) pensando.querySelector("span")!.textContent = t("parando");
}
bEnviar.addEventListener("click", () => (trabajando ? parar() : enviar()));
const menuMas = $("menuMas");
$("bMas").addEventListener("click", () => (menuMas.hidden = !menuMas.hidden));
menuMas.addEventListener("click", async (ev) => {
  const a = (ev.target as HTMLElement).dataset.a;
  menuMas.hidden = true;
  if (a === "pegar") {
    try {
      for (const item of await navigator.clipboard.read()) {
        const tipo = item.types.find((t) => t.startsWith("image/"));
        if (tipo) agregarImagen(new File([await item.getType(tipo)], "pegada", { type: tipo }));
      }
    } catch { pintar({ t: "error", de: "Lucas", texto: t("err.portapapeles"), ts: Date.now() }); }
  } else if (a === "adjuntarArchivo" && web) archivo.click();
  else if (a) post({ t: a });
});
$("bSlash").addEventListener("click", () => { caja.value = "/"; caja.focus(); caja.setSelectionRange(1, 1); actualizarSugerencias(); });
const archivo = $("archivo") as HTMLInputElement;
archivo.addEventListener("change", () => { [...archivo.files ?? []].forEach(agregarImagen); archivo.value = ""; });
if (web) { $("bRemoto").hidden = true; menuMas.querySelector<HTMLElement>('[data-a="adjuntarSeleccion"]')!.hidden = true; }
$("bRemoto").addEventListener("click", () => post({ t: "remoto" }));
$("bNuevo").addEventListener("click", () => post({ t: "nuevo" }));
$("bHist").addEventListener("click", () => (lista.hidden ? post({ t: "historial" }) : (lista.hidden = true)));

// ---------- imágenes y archivos: pegar y arrastrar ----------
const TIPOS_IMAGEN = ["image/png", "image/jpeg", "image/gif", "image/webp"], MAX_IMAGENES = 10, MAX_MB = 5;
function agregarImagen(f: File) {
  if (!f.type.startsWith("image/")) return;
  const no = !TIPOS_IMAGEN.includes(f.type) ? t("img.tipo", { x: f.type })
    : f.size > MAX_MB * 1024 * 1024 ? t("img.mb", { n: MAX_MB }) : imagenes.length >= MAX_IMAGENES ? t("img.max", { n: MAX_IMAGENES }) : "";
  if (no) return pintar({ t: "error", de: "Lucas", texto: no, ts: Date.now() });
  const r = new FileReader();
  r.onload = () => { const url = r.result as string;
    imagenes.push({ tipo: f.type, datos: url.slice(url.indexOf(",") + 1), url }); pintarMiniaturas(); };
  r.readAsDataURL(f);
}
function pintarMiniaturas() {
  minis.innerHTML = "";
  imagenes.forEach((img, i) => {
    const d = h("div", "mini", `<img alt=""><button title="${t("quitar")}" aria-label="${t("quitar")}">×</button>`);
    d.querySelector("img")!.src = img.url;
    d.querySelector("button")!.addEventListener("click", () => { imagenes.splice(i, 1); pintarMiniaturas(); });
    minis.append(d);
  });
}
caja.addEventListener("paste", (ev) => {
  const files = [...(ev.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
  if (files.length) { ev.preventDefault(); files.forEach(agregarImagen); }
});
// VS Code solo deja soltar dentro de un webview con Shift presionado; sin Shift el arrastre se lo queda el editor.
const aviso = $("soltar");
let dentro = 0;
document.addEventListener("dragenter", (ev) => { ev.preventDefault(); dentro++; aviso.hidden = false; });
document.addEventListener("dragleave", () => { if (--dentro <= 0) { dentro = 0; aviso.hidden = true; } });
document.addEventListener("dragover", (ev) => ev.preventDefault());
document.addEventListener("drop", (ev) => {
  ev.preventDefault(); dentro = 0; aviso.hidden = true;
  const dt = ev.dataTransfer;
  if (!dt) return;
  const uris = (dt.getData("application/vnd.code.uri-list") || dt.getData("text/uri-list")).split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
  if (uris.length) return post({ t: "soltar", uris });
  const files = [...dt.files];
  files.forEach(agregarImagen);
  if (files.some((f) => !f.type.startsWith("image/")))
    pintar({ t: "error", de: "Lucas", texto: t("solo.imagenes"), ts: Date.now() });
});

// ---------- Squads: Lucas, squads y agentes sueltos con beats ----------
const panel = $("agentes");
let beats: InfoAgenteBeat[] | null | undefined, formAbierto = false, equipos: Equipo[] = [], lucas: AgenteLucas[] = [],
  estadoCuentas: Record<string, { ok: boolean }> | undefined, extrasAg: Record<string, Extras> = {};
function verAgentes(v: boolean) {
  document.body.classList.toggle("modo-agentes", v); panel.hidden = !v;
  $("bAgentes").setAttribute("aria-pressed", String(v));
  if (v && beats === undefined) post({ t: "listarBeats" });
  if (v) post({ t: "equipos" });
  if (v) pintarAgentes();
}
$("bAgentes").addEventListener("click", () => verAgentes(panel.hidden));

function ultimo(r?: ResultadoBeat) {
  if (!r) return `<div class="ultimo nada">${t("nunca.corrio")}</div>`;
  return `<button class="ultimo ${r.estado}" data-hilo="${escapar(r.hilo)}" title="${t("abrir.hilo")}"><span class="cabeza">${ICONO_ESTADO[r.estado]}
    ${r.estado === "corriendo" ? t("corriendo") : escapar(haceCuanto(r.fin ?? r.inicio))}</span><span class="resumen-beat">${escapar(r.resumen)}</span></button>`;
}
function pintarAgentes() {
  if (formAbierto) return;
  if (beats === null) { panel.innerHTML = `<div class="vacio">${robot(4)}<p>${t("beats.no")}</p></div>`; return; }
  if (!beats) { panel.innerHTML = `<p class="nota">${t("cargando")}</p>`; return; }
  const tarjetas = new Map<string, HTMLElement>();
  for (const a of beats) {
    const c = a.config, corriendo = a.ultimo?.estado === "corriendo";
    const proximo = c.pausado ? t("pausado") : a.proximo ? enCuanto(a.proximo) : c.frecuencia.tipo === "despues" ? t("cuando.termine", { n: c.frecuencia.de }) : "—";
    const card = h("div", `agente-beat${c.pausado ? " pausado" : ""}${corriendo ? " corriendo" : ""}`, `
      <div class="quien">${avatar(a.nombre, corriendo ? "anima" : "")}<b>${escapar(a.nombre)}</b><span class="motor">${a.motor === "codex" ? "GPT" : "Claude"}${a.modelo ? ` · ${escapar(a.modelo)}` : ""}</span>
        <span class="esp"></span><span class="hoy" title="${t("beats.hoy")}">${a.hoy}/${c.maxPorDia}</span></div>
      <div class="cuando"><span>⏰ ${escapar(frecuencia(c.frecuencia))}</span><span>${escapar(t("proximo", { x: proximo }))}</span></div>
      ${ultimo(a.ultimo)}
      <div class="botones"><button class="primario" data-a="correr"${corriendo ? " disabled" : ""}>${t("correr.ya")}</button>
        <button data-a="pausar">${t(c.pausado ? "reanudar" : "pausar")}</button><button data-a="editar">${t("editar")}</button><button data-a="despedir">${t("despedir")}</button></div>
      ${extrasHtml(a.nombre, extrasAg[a.nombre])}`);
    card.dataset.nombre = a.nombre;
    card.addEventListener("click", (ev) => {
      if ((ev.target as HTMLElement).closest(".quien .avatar, .quien b")) return popups.abrir(a.nombre);
      if (clicExtra(ev, post)) return;
      const b = (ev.target as HTMLElement).closest<HTMLElement>("button");
      if (b?.dataset.a === "despedir") post({ t: "despedir", nombre: a.nombre });
      if (b?.dataset.hilo) post({ t: "abrirHiloBeat", hilo: b.dataset.hilo });
      if (b?.dataset.a === "correr") { post({ t: "correrYa", nombre: a.nombre }); b.setAttribute("disabled", ""); }
      if (b?.dataset.a === "pausar") post({ t: "pausar", nombre: a.nombre, pausado: !c.pausado });
      if (b?.dataset.a === "editar") post({ t: "editarAgente", nombre: a.nombre });
    });
    tarjetas.set(a.nombre, card);
  }
  pintarSquads(panel, { equipos, lucas, tarjetas, trabajando, cuentas: estadoCuentas, post, abrir: (n) => popups.abrir(n), nuevoSuelto: formulario,
    nuevoSquad: formSquad });
  if (Date.now() - armando < 90_000) panel.prepend(h("p", "aviso-suave", t("fe.armando")));  // recién creado: el Manager corre su primer beat
}
let armando = 0;
function formSquad() {
  formAbierto = true;
  formularioEquipo(panel, (modelos.length ? modelos : MODELOS_FIJOS).filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName]),
    post, () => { formAbierto = false; pintarAgentes(); });
}
setInterval(() => { if (!panel.hidden) pintarAgentes(); }, 30000);

function formulario() {
  formAbierto = true;
  const nombres = [...new Set([...(beats ?? []).map((a) => a.nombre), ...agentes])];
  panel.innerHTML = `<form class="nuevo-agente" novalidate><b>${t("f.titulo")}</b>
    <p class="nota">${t("f.nota")}</p>
    <label>${t("f.nombre")}<input name="nombre" autocomplete="off" placeholder="seo"><span class="aviso-campo"></span></label>
    <label>${t("f.rol")}<textarea name="rol" rows="3" placeholder="${t("f.rol.ph")}"></textarea></label>
    <div class="dos"><label>${t("f.motor")}<select name="motor"><option value="claude">Claude</option><option value="codex">GPT (Codex)</option></select></label>
      <label>${t("f.modelo")}<select name="modelo"></select></label></div>
    <label>${t("f.heartbeat")}<textarea name="tarea" rows="3" placeholder="${t("f.heartbeat.ph")}"></textarea></label>
    <label>${t("f.alma")}<textarea name="alma" rows="2" placeholder="${t("f.alma.ph")}"></textarea></label>
    <label>${t("f.cuando")}<select name="tipo"><option value="manual">${t("f.manual")}</option><option value="cada">${t("f.cada")}</option>
      <option value="diario">${t("f.diario")}</option><option value="despues"${nombres.length ? "" : " disabled"}>${t("f.despues")}</option></select></label>
    <label data-si="cada">${t("f.horas")}<input name="horas" type="number" min="1" value="4"></label>
    <label data-si="diario">${t("f.hora")}<input name="hora" type="time" value="09:00"></label>
    <label data-si="despues">${t("f.de")}<select name="de">${nombres.map((n) => `<option>${escapar(n)}</option>`).join("")}</select></label>
    <label>${t("f.max")}<input name="max" type="number" min="1" value="6"></label>
    <p class="error" id="errorCrear" hidden></p>
    <div class="botones"><button class="primario" type="submit">${t("crear")}</button><button type="button" data-a="cancelar">${t("cancelar")}</button></div></form>`;
  const f = panel.querySelector("form")!, campo = <T extends HTMLElement>(n: string) => f.elements.namedItem(n) as unknown as T;
  const cortos = [contador(campo("rol"), 500), contador(campo("tarea"), 500), contador(campo("alma"), 300)];
  const modelosDe = () => {
    const lista: [string, string][] = campo<HTMLSelectElement>("motor").value === "codex"
      ? (codexModelos ?? []).map((m): [string, string] => [m.slug, m.nombre])
      : (modelos.length ? modelos : MODELOS_FIJOS).filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName]);
    opciones(campo("modelo"), [["", t("por.defecto")], ...lista]);
  };
  const revisar = () => {
    const nombre = campo<HTMLInputElement>("nombre").value.trim();
    f.querySelector(".aviso-campo")!.textContent = nombre ? validarNombre(nombre, nombres) ?? "" : "";
    f.querySelectorAll<HTMLElement>("[data-si]").forEach((l) => (l.hidden = l.dataset.si !== campo<HTMLSelectElement>("tipo").value));
    const ok = !validarNombre(nombre, nombres) && !!campo<HTMLTextAreaElement>("tarea").value.trim() && cortos.every((c) => c())
      && +campo<HTMLInputElement>("max").value >= 1 && (campo<HTMLSelectElement>("tipo").value !== "cada" || +campo<HTMLInputElement>("horas").value >= 1);
    f.querySelector<HTMLButtonElement>("[type=submit]")!.disabled = !ok;
  };
  modelosDe(); revisar();
  f.addEventListener("input", (ev) => { if ((ev.target as HTMLElement).getAttribute("name") === "motor") modelosDe(); revisar(); });
  f.querySelector("[data-a=cancelar]")!.addEventListener("click", () => { formAbierto = false; pintarAgentes(); });
  f.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const v = (n: string) => campo<HTMLInputElement>(n).value.trim(), tipo = v("tipo");
    const frec: Frecuencia = tipo === "cada" ? { tipo, horas: +v("horas") } : tipo === "diario" ? { tipo, hora: v("hora") }
      : tipo === "despues" ? { tipo, de: v("de") } : { tipo: "manual" };
    post({ t: "crear", o: { nombre: v("nombre"), motor: v("motor"), modelo: v("modelo") || undefined, rol: v("rol"), tarea: v("tarea"), alma: v("alma") || undefined, frecuencia: frec, maxPorDia: +v("max") } });
    f.querySelector<HTMLButtonElement>("[type=submit]")!.disabled = true;
  });
}

window.addEventListener("message", ({ data: m }) => {
  if (m.t === "beats") { beats = m.lista; agentes = [...new Set([...agentes, ...(beats ?? []).map((a) => a.nombre)])]; pintarAgentes(); }
  if (m.t === "equipos") { equipos = m.lista; lucas = m.lucas ?? []; extrasAg = m.extras ?? {}; pintarAgentes(); }
  if (m.t === "reporte") {  // el Manager informó: aviso en el chat que abre su hilo
    const r = m.r as Reporte, el = agregar(h("button", "aviso-beat reporte", `${avatar(r.de)}<span></span>`));
    el.querySelector("span")!.textContent = t("reporte", { e: r.equipo, x: r.texto.split("\n")[0] });
    el.addEventListener("click", () => popups.abrir(r.de));
  }
  if (m.t === "verAgentes") verAgentes(true);
  if (m.t === "verChat") verAgentes(false);
  if (m.t === "creado") { formAbierto = false; pintarAgentes();
    if (String(m.nombre).startsWith("manager-")) { armando = Date.now(); pintarAgentes(); } }
  if (m.t === "crearError") { const e = $("errorCrear"); e.textContent = m.texto; e.hidden = false; }
  if (m.t === "beat") {  // aviso en el chat (y en el celular) al terminar un beat
    const r = m.r as ResultadoBeat;
    const el = agregar(h("button", `aviso-beat ${r.estado}`, `${avatar(r.agente)}<span></span>`));
    el.querySelector("span")!.textContent = `${ICONO_ESTADO[r.estado]} ${r.agente} ${t(r.estado === "saltado-tope" ? "beat.tope" : "beat.termino")}: ${r.resumen.split("\n")[0]}`;
    el.title = t("abrir.su.hilo");
    el.addEventListener("click", () => post({ t: "abrirHiloBeat", hilo: r.hilo }));
  }
});

/** Cambia el idioma sin recargar: textos fijos, chips, estado vacío, resúmenes de herramientas y paneles abiertos. */
function aplicarIdioma(i: string) {
  ponerIdioma(i); idiomaActual = i; document.documentElement.lang = i;
  traducir(); pintarPrefs(); bEnviar.title = t(trabajando ? "parar" : "enviar");
  if (!caja.disabled) { caja.placeholder = t("caja.ph", { n: orquestador }); if (hilo.querySelector(".vacio")) vacio(); }
  hilo.querySelectorAll<HTMLElement>(".herrs").forEach(resumen);
  if (formAbierto) {  // el formulario abierto se vuelve a pintar en el idioma nuevo, con lo que ya escribiste
    const f = panel.querySelector("form")!, valores = [...f.elements].flatMap((e) => (e as HTMLInputElement).name ? [[(e as HTMLInputElement).name, (e as HTMLInputElement).value]] : []);
    if (f.elements.namedItem("equipo")) formSquad(); else formulario();
    const nuevo = panel.querySelector("form")!;
    for (const [n, v] of valores) { const e = nuevo.elements.namedItem(n) as HTMLInputElement | null; if (e) { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); } }
  } else if (!panel.hidden) pintarAgentes();
  popups.repintar();
  if (!cuentas.hidden && ultimasCuentas) pintarCuentas(ultimasCuentas);
  if (!bienvenida.hidden) pintarBienvenida();
}

vacio();
post({ t: "listo" });
