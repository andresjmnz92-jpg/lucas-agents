// media/main.ts — la UI del chat (corre en el webview, sin frameworks)
import { markdown, escapar } from "./markdown";
import { etiqueta, COMPLETO } from "./etiqueta";
import { robot, avatar, wordmark } from "./pixel";
import type { Evento } from "../src/hilo";
import type { InfoAgenteBeat, ResultadoBeat, Frecuencia } from "../src/beats-tipos";
import { frecuencia, enCuanto, ICONO_ESTADO, validarNombre } from "./beats";
import { crearPopups, menciones } from "./popup";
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
const SUGERENCIAS = ["Explícame cómo está organizado este proyecto", "Busca bugs en los últimos cambios", "@codex escribe pruebas para lo que cambié"];
const TIPS = ["Escribe @codex para hablarle directo a Codex.", "Usa # para adjuntar un archivo: #src/app.ts",
  "Arrastra archivos con Shift presionado para soltarlos aquí.", "Clic en el título para renombrar la conversación.", "/historial te muestra las conversaciones viejas."];

document.body.innerHTML = `
<header>${robot(1)}${wordmark(2)}<span id="titulo" title="Clic para renombrar">Conversación nueva</span>
<button class="icono" id="bAgentes" title="Squads" aria-pressed="false">${ICONO.agentes}</button><button class="icono" id="bHist" title="Historial">${ICONO.hist}</button><button class="icono" id="bNuevo" title="Conversación nueva">${ICONO.nuevo}</button><button class="icono" id="bRemoto" title="Acceso desde el celular">${ICONO.movil}</button><button class="icono" id="bCfg" title="Cuentas">${ICONO.cfg}</button></header>
<div id="cuentas" hidden></div>
<div id="aviso" hidden>Tu orquestador es de la plantilla vieja (solo lectura). La nueva le deja editar; el selector de permisos sigue mandando.
<div class="botones"><button class="primario" data-a="actualizarPlantilla">Actualizar a la plantilla nueva</button><button>Cerrar</button></div></div>
<div id="lista" hidden></div>
<section id="agentes" hidden></section>
<main id="hilo"></main>
<button id="bAbajo" title="Ir al final" hidden>↓</button>
<div id="soltar" hidden>Mantén Shift para soltar aquí</div>
<footer><ul id="sugerencias" hidden></ul><div id="menuMas" hidden><button data-a="adjuntarArchivo">Adjuntar archivo</button><button data-a="adjuntarSeleccion">Adjuntar selección</button><button data-a="pegar">Pegar imagen</button><input type="file" id="archivo" accept="image/*" multiple hidden></div>
<div class="caja"><div id="miniaturas"></div><textarea id="caja" rows="1" placeholder="Escríbele a Lucas… (@agente, /comando)"></textarea>
<div class="fila"><button class="icono" id="bMas" title="Adjuntar">+</button><button class="icono" id="bSlash" title="Comandos">/</button>
<span class="grupo" title="Claude">${avatar("claude")}<select id="sEleccion" class="chip" title="Elección de modelo por tarea">
<option value="lucas">Lucas decide</option><option value="preguntar">Preguntarme</option><option value="fijo">Fijo</option></select><select id="sModelo" class="chip" title="Modelo del orquestador"></select><select id="sEsfuerzo" class="chip" title="Esfuerzo"></select>
<select id="sPermisos" class="chip" title="Permisos de los agentes Claude">
<option value="default">⚡ Preguntar</option><option value="acceptEdits">⚡ Aceptar ediciones</option><option value="auto">⚡ Auto</option><option value="bypassPermissions">⚠ Sin preguntar</option></select></span>
<span class="grupo" id="chipsCodex" title="Codex (GPT)" hidden>${avatar("codex")}<select id="sCodexModelo" class="chip" title="Modelo de Codex"></select><select id="sCodexEsfuerzo" class="chip" title="Razonamiento de Codex"></select>
<select id="sCodexSandbox" class="chip" title="Sandbox de Codex (codex exec -s)"><option value="read-only">Solo leer</option><option value="workspace-write">Escribir en el proyecto</option><option value="danger-full-access">⚠ Acceso total</option></select></span>
<button id="bEnviar" title="Enviar">${ICONO.enviar}</button></div></div></footer>`;
const $ = (id: string) => document.getElementById(id)!;
const popups = crearPopups(post);  // después de pintar el body: si no, el innerHTML de arriba la borra
const hilo = $("hilo"), caja = $("caja") as HTMLTextAreaElement, bEnviar = $("bEnviar") as HTMLButtonElement, lista = $("lista"),
  sug = $("sugerencias"), minis = $("miniaturas"), titulo = $("titulo"), bAbajo = $("bAbajo");
const sel = (id: string) => $(id) as HTMLSelectElement;

let agentes: string[] = [], orquestador = "claude", trabajando = false;
let imagenes: { tipo: string; datos: string; url: string }[] = [];
const vivo = new Map<string, { el: HTMLElement; texto: string }>();

// ---------- estado vacío ----------
function vacio(texto = `¡Hola! Soy Lucas. Escríbele a ${escapar(orquestador)}, o usa @ para hablarle a otro agente.`) {
  hilo.innerHTML = `<div class="vacio">${robot(6, "parpadea")}${wordmark(4)}<p>${texto}</p>
    <div class="ideas">${SUGERENCIAS.map((s) => `<button class="idea">${escapar(s)}</button>`).join("")}</div>
    <p class="tip"></p><p class="tip">Para soltar archivos aquí, arrástralos con Shift presionado.</p></div>`;
  hilo.querySelectorAll<HTMLButtonElement>(".idea").forEach((b) => b.addEventListener("click", () => { caja.value = b.textContent!; crecer(); caja.focus(); }));
  ponerTip();
}
let nTip = Math.floor(Math.random() * TIPS.length);
function ponerTip() { const t = hilo.querySelector(".tip"); if (t) t.textContent = `Tip: ${TIPS[nTip++ % TIPS.length]}`; }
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
  if (v) { pensando.innerHTML = `${avatar(orquestador, "anima")}<span>Lucas está pensando…</span>`; hilo.append(pensando); abajo(); }
  else if (pensando.isConnected) { pensando.innerHTML = `${avatar(orquestador)}<span>Listo.</span>`; setTimeout(() => !trabajando && pensando.remove(), 1500); }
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
  el.querySelectorAll("pre").forEach((pre) => pre.prepend(h("button", "copiar", "Copiar")));
}

// Herramientas seguidas de un mismo agente: una sola fila plegada.
function resumen(g: HTMLElement) {
  const n = g.querySelector(".items")!.childElementCount, abierto = !g.querySelector<HTMLElement>(".items")!.hidden;
  g.querySelector(".resumen")!.innerHTML = g.classList.contains("activo")
    ? `${avatar(g.dataset.de!, "anima")}<span>${escapar(g.dataset.ultima!)}…</span>`
    : `<span class="flechita">${abierto ? "▾" : "▸"}</span><span>Usó ${n} herramienta${n === 1 ? "" : "s"}</span>`;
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
  if (e.t === "titulo") { titulo.textContent = e.texto; return; }
  if (e.t === "delta") {
    let v = vivo.get(e.de);
    if (!v) { v = { el: burbuja(e.de), texto: "" }; vivo.set(e.de, v); }
    v.texto += e.texto;
    conCopiar(v.el.querySelector(".cuerpo")!, v.texto); abajo();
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
    const card = agregar(h("div", "tarjeta permiso", `<div class="quien">Lucas quiere usar <b>${escapar(nombre(e.propuesto!))}</b> para <span class="detalle"></span></div>
      <div class="botones"><button class="primario" data-usar="propuesto">Usar ${escapar(nombre(e.propuesto!))}</button>
      <select class="chip">${e.opciones.filter((o) => o.value !== e.propuesto).map((o) => `<option value="${escapar(o.value)}">${escapar(o.nombre)}</option>`).join("")}</select><button data-usar="otro">Usar</button></div>`));
    card.querySelector(".detalle")!.textContent = e.detalle; card.dataset.id = e.id;
    card.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.addEventListener("click", () => {
      const valor = b.dataset.usar === "otro" ? card.querySelector("select")!.value : e.propuesto!;
      post({ t: "permiso", id: e.id, ok: true, valor });
      card.querySelector(".botones")!.textContent = `Usando ${nombre(valor)}`;
    }, { once: true }));
  } else if (e.t === "permiso") {
    const card = agregar(h("div", "tarjeta permiso", `<div class="quien">${quien(e.de)} quiere usar <code>${escapar(e.herramienta)}</code></div>
      <div class="detalle"></div><div class="botones"><button class="primario" data-ok="1">Permitir</button><button data-ok="0">Denegar</button></div>`));
    card.querySelector(".detalle")!.textContent = etiqueta(e.herramienta, e.detalle)[0]; card.dataset.id = e.id;
    card.querySelector<HTMLElement>(".detalle")!.title = e.detalle;
    if (COMPLETO.has(e.herramienta)) card.querySelector(".detalle")!.classList.add("completo");  // diff o código: se ve entero
    card.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
      const ok = b.dataset.ok === "1";
      post({ t: "permiso", id: e.id, ok });
      card.querySelector(".botones")!.innerHTML = ok ? "Permitido" : "Denegado";
    }, { once: true }));
  } else if (e.t === "cambios") {
    const card = agregar(h("div", "tarjeta cambios", "<b>Archivos cambiados</b>"));
    for (const f of e.archivos) {
      const fila = h("div", "fila", `<code></code><span class="esp"></span><button data-a="diff">Ver diff</button><button data-a="aceptar">Aceptar</button><button data-a="rechazar">Rechazar</button>`);
      fila.querySelector("code")!.textContent = f;
      fila.addEventListener("click", (ev) => {
        const a = (ev.target as HTMLElement).dataset.a;
        if (a === "diff") post({ t: "diff", archivo: f });
        if (a === "rechazar") post({ t: "rechazar", archivo: f });
        if (a === "aceptar" || a === "rechazar") fila.remove();
        if (!card.querySelector(".fila")) card.remove();
      });
      card.append(fila);
    }
  } else if (e.t === "error") {
    const el = agregar(h("div", "error")); el.textContent = `✗ ${e.de}: ${e.texto}`;
  }
}

hilo.addEventListener("click", (ev) => {
  const t = ev.target as HTMLElement;
  if (t.classList.contains("copiar")) {
    void navigator.clipboard.writeText(t.parentElement!.querySelector("code")?.textContent ?? "");
    t.textContent = "Copiado"; setTimeout(() => (t.textContent = "Copiar"), 1200);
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
  opciones(sel("sModelo"), [["", sel("sEleccion").value !== "lucas" ? "Por defecto" : auto ? `Auto → ${auto}` : "Auto"], ...lm.filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName])], prefs.modelo);
  const niveles = lm.find((m) => m.value === prefs.modelo)?.supportedEffortLevels ?? ["low", "medium", "high", "xhigh", "max"];
  const NOMBRE: Record<string, string> = { minimal: "Mínimo", low: "Bajo", medium: "Medio", high: "Alto", xhigh: "Muy alto", max: "Máximo", ultra: "Ultra" };
  opciones(sel("sEsfuerzo"), [["", "Esfuerzo: normal"], ...niveles.map((n): [string, string] => [n, `Esfuerzo: ${NOMBRE[n] ?? n}`])], prefs.esfuerzo);
  sel("sPermisos").value = prefs.permisos ?? "default";
  if (codexModelos) {
    opciones(sel("sCodexModelo"), [["", "GPT: por defecto"], ...codexModelos.map((m): [string, string] => [m.slug, `GPT: ${m.nombre}`])], prefs.codexModelo);
    const nc = codexModelos.find((m) => m.slug === prefs.codexModelo)?.niveles ?? [...new Set(codexModelos.flatMap((m) => m.niveles))];
    opciones(sel("sCodexEsfuerzo"), [["", "Razonamiento: normal"], ...nc.map((n): [string, string] => [n, `Razonamiento: ${NOMBRE[n] ?? n}`])], prefs.codexEsfuerzo);
    sel("sCodexSandbox").value = prefs.codexSandbox ?? "workspace-write";
  }
  $("chipsCodex").hidden = !codexModelos;
  peligro();
}
function peligro() {
  sel("sPermisos").classList.toggle("peligro", sel("sPermisos").value === "bypassPermissions");
  sel("sCodexSandbox").classList.toggle("peligro", sel("sCodexSandbox").value === "danger-full-access");
}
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
  trabajando = v; bEnviar.innerHTML = v ? ICONO.parar : ICONO.enviar; bEnviar.title = v ? "Parar" : "Enviar";
  bEnviar.classList.toggle("parar", v); bEnviar.classList.remove("parando"); bEnviar.disabled = false;
  if (!v) cerrarGrupos();
}
window.addEventListener("message", ({ data: m }) => {
  if (popups.recibir(m)) return;
  if (m.t === "evento") pintar(m.e);
  if (m.t === "permisoCerrado")  // el turno se paró: la tarjeta (chat o pop-up) ya no espera respuesta
    document.querySelectorAll<HTMLElement>(`.tarjeta.permiso[data-id="${CSS.escape(m.id)}"] .botones`).forEach((b) => (b.textContent = "Cancelado: se paró el turno"));
  if (m.t === "estado") {
    agentes = m.agentes; orquestador = m.orquestador; prefs = m.prefs ?? {}; modelos = m.modelos ?? []; comandosClaude = m.comandos ?? [];
    codexModelos = m.codex; pintarPrefs(); ponerTrabajando(m.trabajando);
    caja.placeholder = `Escríbele a ${orquestador}… (@agente, /comando)`;
    if (!hilo.childElementCount) vacio();
    if (m.plantillaVieja) $("aviso").hidden = false;
  }
  if (m.t === "reset") { vivo.clear(); pensando.remove(); titulo.textContent = "Conversación nueva";
    if (m.eventos.length) { hilo.innerHTML = ""; m.eventos.forEach(pintar); } else vacio(); }
  if (m.t === "insertar") { caja.setRangeText(m.texto, caja.selectionStart, caja.selectionEnd, "end"); crecer(); caja.focus(); }
  if (m.t === "imagen") { imagenes.push({ tipo: m.tipo, datos: m.datos, url: `data:${m.tipo};base64,${m.datos}` }); pintarMiniaturas(); }
  if (m.t === "sinCarpeta") { vacio("Abre una carpeta para empezar."); caja.disabled = true; }
  if (m.t === "cuentas") { estadoCuentas = m.cuentas; pintarCuentas(m.cuentas); }
  if (m.t === "diffTexto") conCopiar(agregar(h("div", "tarjeta md")), `**${m.archivo}**\n\n\`\`\`diff\n${m.texto || "(sin diferencias)"}\n\`\`\``);
  if (m.t === "hilos") {
    lista.innerHTML = m.lista.length ? "" : "<p>Todavía no hay conversaciones.</p>";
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
  return min < 1 ? "ahora" : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} d`;
}

// ---------- cuentas (API key o suscripción, por motor) ----------
const cuentas = $("cuentas");
const AVISO_CLAUDE = "Usa tu Claude Code instalado con tu propio login. Anthropic pide API key para apps de terceros; esta opción puede dejar de funcionar si cambian sus reglas.";
function pintarCuentas(c: Record<string, { modo: string; ok: boolean; texto: string }>) {
  cuentas.innerHTML = "";
  for (const [motor, nombre] of [["claude", "Claude"], ["codex", "Codex"]]) {
    const { modo, ok, texto } = c[motor];
    const b = h("div", "cuenta", `<div><b>${nombre}</b> <span class="${ok ? "ok" : "falta"}">${ok ? "✔ listo" : "✗ falta"}</span>
      <span class="modo"></span></div><div class="texto"></div>
      <div class="botones"><button data-a="apikey">Usar API key</button><button data-a="suscripcion">Usar mi suscripción</button><button data-a="borrar">Borrar key</button></div>
      ${motor === "claude" ? `<p class="aviso">${escapar(AVISO_CLAUDE)}</p>` : ""}`);
    b.querySelector(".modo")!.textContent = `(${modo === "apikey" ? "API key" : "suscripción"})`;
    b.querySelector(".texto")!.textContent = texto;
    b.querySelectorAll("button").forEach((x) => x.addEventListener("click", () => post({ t: "cuenta", motor, accion: x.dataset.a })));
    cuentas.append(b);
  }
  const cerrar = h("button", "", "Cerrar"); cerrar.addEventListener("click", () => (cuentas.hidden = true));
  cuentas.append(cerrar);
  cuentas.hidden = false;
}
$("bCfg").addEventListener("click", () => (cuentas.hidden ? post({ t: "configurar" }) : (cuentas.hidden = true)));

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
    return pintar({ t: "error", de: "Lucas", texto: `Comando desconocido: ${cmd}.${cerca.length ? ` ¿Quisiste decir ${cerca.join(", ")}?` : ""}`, ts: Date.now() });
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
  bEnviar.classList.add("parando"); bEnviar.disabled = true; bEnviar.title = "Parando…"; bEnviar.textContent = "Parando…";
  if (pensando.isConnected) pensando.querySelector("span")!.textContent = "Parando…";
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
    } catch { pintar({ t: "error", de: "Lucas", texto: "No pude leer el portapapeles. Pega con Ctrl+V en la caja.", ts: Date.now() }); }
  } else if (a === "adjuntarArchivo" && web) archivo.click();
  else if (a) post({ t: a });
});
$("bSlash").addEventListener("click", () => { caja.value = "/"; caja.focus(); caja.setSelectionRange(1, 1); actualizarSugerencias(); });
const archivo = $("archivo") as HTMLInputElement;
archivo.addEventListener("change", () => { [...archivo.files ?? []].forEach(agregarImagen); archivo.value = ""; });
if (web) { $("bRemoto").hidden = true; menuMas.querySelector<HTMLElement>('[data-a="adjuntarSeleccion"]')!.hidden = true; }
$("aviso").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  if (b.dataset.a) post({ t: b.dataset.a });
  $("aviso").hidden = true;
});
$("bRemoto").addEventListener("click", () => post({ t: "remoto" }));
$("bNuevo").addEventListener("click", () => post({ t: "nuevo" }));
$("bHist").addEventListener("click", () => (lista.hidden ? post({ t: "historial" }) : (lista.hidden = true)));

// ---------- imágenes y archivos: pegar y arrastrar ----------
const TIPOS_IMAGEN = ["image/png", "image/jpeg", "image/gif", "image/webp"], MAX_IMAGENES = 10, MAX_MB = 5;
function agregarImagen(f: File) {
  if (!f.type.startsWith("image/")) return;
  const no = !TIPOS_IMAGEN.includes(f.type) ? `${f.type} no se puede adjuntar (solo png, jpg, gif o webp).`
    : f.size > MAX_MB * 1024 * 1024 ? `La imagen pasa de ${MAX_MB} MB.` : imagenes.length >= MAX_IMAGENES ? `Máximo ${MAX_IMAGENES} imágenes por mensaje.` : "";
  if (no) return pintar({ t: "error", de: "Lucas", texto: no, ts: Date.now() });
  const r = new FileReader();
  r.onload = () => { const url = r.result as string;
    imagenes.push({ tipo: f.type, datos: url.slice(url.indexOf(",") + 1), url }); pintarMiniaturas(); };
  r.readAsDataURL(f);
}
function pintarMiniaturas() {
  minis.innerHTML = "";
  imagenes.forEach((img, i) => {
    const d = h("div", "mini", `<img alt=""><button title="Quitar" aria-label="Quitar">×</button>`);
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
    pintar({ t: "error", de: "Lucas", texto: "Desde fuera de VS Code solo puedo recibir imágenes. Para otros archivos, arrástralos desde el Explorador de VS Code (con Shift).", ts: Date.now() });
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
  if (!r) return `<div class="ultimo nada">Todavía no ha corrido.</div>`;
  return `<button class="ultimo ${r.estado}" data-hilo="${escapar(r.hilo)}" title="Abrir su hilo en el chat"><span class="cabeza">${ICONO_ESTADO[r.estado]}
    ${r.estado === "corriendo" ? "corriendo" : escapar(haceCuanto(r.fin ?? r.inicio))}</span><span class="resumen-beat">${escapar(r.resumen)}</span></button>`;
}
function pintarAgentes() {
  if (formAbierto) return;
  if (beats === null) { panel.innerHTML = `<div class="vacio">${robot(4)}<p>Motor de beats no disponible.</p></div>`; return; }
  if (!beats) { panel.innerHTML = `<p class="nota">Cargando squads…</p>`; return; }
  const tarjetas = new Map<string, HTMLElement>();
  for (const a of beats) {
    const c = a.config, corriendo = a.ultimo?.estado === "corriendo";
    const proximo = c.pausado ? "pausado" : a.proximo ? enCuanto(a.proximo) : c.frecuencia.tipo === "despues" ? `cuando termine ${c.frecuencia.de}` : "—";
    const card = h("div", `agente-beat${c.pausado ? " pausado" : ""}${corriendo ? " corriendo" : ""}`, `
      <div class="quien">${avatar(a.nombre, corriendo ? "anima" : "")}<b>${escapar(a.nombre)}</b><span class="motor">${a.motor === "codex" ? "GPT" : "Claude"}${a.modelo ? ` · ${escapar(a.modelo)}` : ""}</span>
        <span class="esp"></span><span class="hoy" title="Beats de hoy / máximo por día">${a.hoy}/${c.maxPorDia}</span></div>
      <div class="cuando"><span>⏰ ${escapar(frecuencia(c.frecuencia))}</span><span>Próximo: ${escapar(proximo)}</span></div>
      ${ultimo(a.ultimo)}
      <div class="botones"><button class="primario" data-a="correr"${corriendo ? " disabled" : ""}>▶ Correr ya</button>
        <button data-a="pausar">${c.pausado ? "▶ Reanudar" : "⏸ Pausar"}</button><button data-a="editar">Editar</button><button data-a="despedir">Despedir</button></div>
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
    nuevoSquad: () => { formAbierto = true;
      formularioEquipo(panel, (modelos.length ? modelos : MODELOS_FIJOS).filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName]),
        post, () => { formAbierto = false; pintarAgentes(); }); } });
}
setInterval(() => { if (!panel.hidden) pintarAgentes(); }, 30000);

function formulario() {
  formAbierto = true;
  const nombres = [...new Set([...(beats ?? []).map((a) => a.nombre), ...agentes])];
  panel.innerHTML = `<form class="nuevo-agente" novalidate><b>Nuevo agente suelto</b>
    <p class="nota">Un agente con beat, sin squad. Corto: quién es, para qué está y qué entrega.</p>
    <label>Nombre<input name="nombre" autocomplete="off" placeholder="seo"><span class="aviso-campo"></span></label>
    <label>Rol<textarea name="rol" rows="3" placeholder="Eres el encargado de SEO del sitio y entregas una lista de arreglos."></textarea></label>
    <div class="dos"><label>Motor<select name="motor"><option value="claude">Claude</option><option value="codex">GPT (Codex)</option></select></label>
      <label>Modelo<select name="modelo"></select></label></div>
    <label>Heartbeat (qué hace cada vez que despierta)<textarea name="tarea" rows="3" placeholder="Revisa las páginas nuevas y deja una lista de arreglos."></textarea></label>
    <label>Alma (opcional, 2-3 líneas de personalidad)<textarea name="alma" rows="2" placeholder="Directo y curioso."></textarea></label>
    <label>Cuándo se despierta<select name="tipo"><option value="manual">A mano</option><option value="cada">Cada N horas</option>
      <option value="diario">Todos los días a las…</option><option value="despues"${nombres.length ? "" : " disabled"}>Después de otro agente</option></select></label>
    <label data-si="cada">Cada cuántas horas<input name="horas" type="number" min="1" value="4"></label>
    <label data-si="diario">Hora<input name="hora" type="time" value="09:00"></label>
    <label data-si="despues">Después de<select name="de">${nombres.map((n) => `<option>${escapar(n)}</option>`).join("")}</select></label>
    <label>Máximo de beats por día<input name="max" type="number" min="1" value="6"></label>
    <p class="error" id="errorCrear" hidden></p>
    <div class="botones"><button class="primario" type="submit">Crear</button><button type="button" data-a="cancelar">Cancelar</button></div></form>`;
  const f = panel.querySelector("form")!, campo = <T extends HTMLElement>(n: string) => f.elements.namedItem(n) as unknown as T;
  const cortos = [contador(campo("rol"), 500), contador(campo("tarea"), 500), contador(campo("alma"), 300)];
  const modelosDe = () => {
    const lista: [string, string][] = campo<HTMLSelectElement>("motor").value === "codex"
      ? (codexModelos ?? []).map((m): [string, string] => [m.slug, m.nombre])
      : (modelos.length ? modelos : MODELOS_FIJOS).filter((m) => m.value !== "default").map((m): [string, string] => [m.value, m.displayName]);
    opciones(campo("modelo"), [["", "Por defecto"], ...lista]);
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
    el.querySelector("span")!.textContent = `📋 ${r.equipo}: ${r.texto.split("\n")[0]}`;
    el.addEventListener("click", () => popups.abrir(r.de));
  }
  if (m.t === "verAgentes") verAgentes(true);
  if (m.t === "verChat") verAgentes(false);
  if (m.t === "creado") { formAbierto = false; pintarAgentes(); }
  if (m.t === "crearError") { const e = $("errorCrear"); e.textContent = m.texto; e.hidden = false; }
  if (m.t === "beat") {  // aviso en el chat (y en el celular) al terminar un beat
    const r = m.r as ResultadoBeat;
    const el = agregar(h("button", `aviso-beat ${r.estado}`, `${avatar(r.agente)}<span></span>`));
    el.querySelector("span")!.textContent = `${ICONO_ESTADO[r.estado]} ${r.agente} ${r.estado === "saltado-tope" ? "llegó a su tope de hoy" : "terminó su beat"}: ${r.resumen.split("\n")[0]}`;
    el.title = "Abrir su hilo";
    el.addEventListener("click", () => post({ t: "abrirHiloBeat", hilo: r.hilo }));
  }
});

vacio();
post({ t: "listo" });
