// media/popup.ts — hablar directo con un agente: ventana flotante sobre el chat, minimizable a burbuja.
import { markdown, escapar } from "./markdown";
import { etiqueta, COMPLETO } from "./etiqueta";
import { avatar, avatarJefe } from "./pixel";
import { clicExtra, extrasHtml, type Extras } from "./equipos";
import type { Evento } from "../src/hilo";

interface Ventana { nombre: string; el: HTMLElement; cuerpo: HTMLElement; caja: HTMLTextAreaElement; vivo?: { el: HTMLElement; texto: string };
  hilo?: string; jefe: boolean; minimizada: boolean; trabajando: boolean }

const h = (tag: string, clase: string, html = "") => { const e = document.createElement(tag); e.className = clase; e.innerHTML = html; return e; };

/** Envuelve los @nombre conocidos para que abran el pop-up. */
export function menciones(el: HTMLElement, nombres: string[]) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodos: Text[] = [];
  while (walker.nextNode()) { const t = walker.currentNode as Text; if (!t.parentElement?.closest("code, pre, .mencion") && /@[\w-]/.test(t.data)) nodos.push(t); }
  for (const t of nodos) {
    const html = escapar(t.data).replace(/@([\w-]+)/g, (m, n) => nombres.includes(n) ? `<a class="mencion" data-agente="${n}">${m}</a>` : m);
    if (html === escapar(t.data)) continue;
    const span = document.createElement("span"); span.innerHTML = html; t.replaceWith(...span.childNodes);
  }
}

export function crearPopups(post: (m: unknown) => void) {
  const capa = h("div", "popups"), burbujas = h("div", "burbujas");
  document.body.append(capa, burbujas);
  const ventanas = new Map<string, Ventana>();
  const cara = (v: Ventana, clase = "") => (v.jefe ? avatarJefe : avatar)(v.nombre, clase);

  function pintarBurbujas() {
    burbujas.innerHTML = "";
    for (const v of ventanas.values()) if (v.minimizada) {
      const b = h("button", `burbuja${v.el.dataset.aviso ? " aviso" : ""}`, `${cara(v)}`);
      b.title = `Abrir chat con ${v.nombre}`;
      b.addEventListener("click", () => mostrar(v));
      burbujas.append(b);
    }
  }
  function mostrar(v: Ventana) {
    for (const o of ventanas.values()) if (o !== v && !o.minimizada) o.minimizada = true;  // una abierta a la vez; las demás quedan en burbuja
    v.minimizada = false; delete v.el.dataset.aviso;
    for (const o of ventanas.values()) o.el.hidden = o.minimizada;
    pintarBurbujas(); v.caja.focus(); v.cuerpo.scrollTop = v.cuerpo.scrollHeight;
  }
  function cerrar(v: Ventana) { v.el.remove(); ventanas.delete(v.nombre); pintarBurbujas(); }

  function ventana(nombre: string): Ventana {
    let v = ventanas.get(nombre);
    if (v) return v;
    const el = h("div", "popup", `<div class="barra-popup"><button class="icono atras" data-a="cerrar" title="Atrás">←</button><span class="cara"></span><b>${escapar(nombre)}</b>
      <span class="esp"></span><button class="icono enlace-memoria" data-a="memoria" title="Abrir su memoria de hoy (memory/AAAA-MM-DD.md)" hidden>memoria</button><button class="icono" data-a="grande" title="Abrir en grande">⤢</button><button class="icono" data-a="min" title="Minimizar">–</button>
      <button class="icono" data-a="cerrar" title="Cerrar">×</button></div><div class="extras-popup"></div><div class="cuerpo-popup"></div>
      <div class="caja-popup"><textarea rows="1" placeholder="Escríbele a ${escapar(nombre)}…"></textarea><button class="primario" data-a="enviar">Enviar</button></div>`);
    v = { nombre, el, cuerpo: el.querySelector(".cuerpo-popup")!, caja: el.querySelector("textarea")!, jefe: false, minimizada: false, trabajando: false };
    const w = v;
    el.addEventListener("click", (ev) => {
      if (clicExtra(ev, post)) return;
      const t = ev.target as HTMLElement, a = t.closest<HTMLElement>("button")?.dataset.a;
      if (a === "cerrar") cerrar(w);
      if (a === "min") { w.minimizada = true; el.hidden = true; pintarBurbujas(); }
      if (a === "grande" && w.hilo) { post({ t: "abrirHiloBeat", hilo: w.hilo }); cerrar(w); }
      if (a === "enviar") enviar(w);
      if (a === "memoria") post({ t: "abrirMemoria", nombre: w.nombre });
      if (t.closest(".resumen")) { const i = t.closest(".herrs")!.querySelector<HTMLElement>(".items")!; i.hidden = !i.hidden; }
      const ok = t.closest<HTMLElement>("[data-ok]");
      if (ok) { post({ t: "permiso", id: ok.closest<HTMLElement>(".permiso")!.dataset.id, ok: ok.dataset.ok === "1" });
        ok.parentElement!.textContent = ok.dataset.ok === "1" ? "Permitido" : "Denegado"; }
    });
    v.caja.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); enviar(w); } });
    capa.append(el); ventanas.set(nombre, v);
    return v;
  }
  function enviar(v: Ventana) {
    const texto = v.caja.value.trim();
    if (!texto) return;
    if (v.trabajando) return void post({ t: "pararDirecto", nombre: v.nombre });
    post({ t: "enviarDirecto", nombre: v.nombre, texto }); v.caja.value = ""; trabajar(v, true);
  }
  function trabajar(v: Ventana, si: boolean) {
    v.trabajando = si; v.el.querySelector<HTMLElement>("[data-a=enviar]")!.textContent = si ? "Parar" : "Enviar";
  }
  function agregar(v: Ventana, el: HTMLElement) { v.cuerpo.append(el); v.cuerpo.scrollTop = v.cuerpo.scrollHeight; return el; }
  function pintar(v: Ventana, e: Evento) {
    if (e.t === "delta") {
      if (!v.vivo) v.vivo = { el: agregar(v, h("div", "msg agente", `<div class="cuerpo md"></div>`)), texto: "" };
      v.vivo.texto += e.texto; v.vivo.el.querySelector(".cuerpo")!.innerHTML = markdown(v.vivo.texto); v.cuerpo.scrollTop = v.cuerpo.scrollHeight;
    } else if (e.t === "mensaje") {
      const mio = e.de === "usuario", el = !mio && e.de === v.nombre && v.vivo ? v.vivo.el : agregar(v, h("div", `msg ${mio ? "yo" : "agente"}`, `<div class="cuerpo md"></div>`));
      if (!mio && e.de !== v.nombre) el.prepend(h("div", "quien", `${avatar(e.de)}<b>${escapar(e.de)}</b>`));
      el.querySelector(".cuerpo")!.innerHTML = markdown(e.texto); v.vivo = undefined;
      if (e.de === v.nombre && e.para === "usuario") trabajar(v, false);
      if (!mio && v.minimizada) { v.el.dataset.aviso = "1"; pintarBurbujas(); }
    } else if (e.t === "herramienta") {
      let g = v.cuerpo.lastElementChild as HTMLElement | null;
      if (!g?.classList.contains("herrs")) g = agregar(v, h("div", "herrs", `<button class="resumen"></button><div class="items" hidden></div>`));
      const it = h("div", "herr"); it.textContent = etiqueta(e.nombre, e.detalle)[0]; it.title = e.detalle;
      g.querySelector(".items")!.append(it);
      const n = g.querySelector(".items")!.childElementCount;
      g.querySelector(".resumen")!.textContent = `▸ Usó ${n} herramienta${n === 1 ? "" : "s"}`;
    } else if (e.t === "permiso") {
      const c = agregar(v, h("div", "tarjeta permiso", `<div class="quien">${avatar(e.de)}<b>${escapar(e.de)}</b> quiere usar <code>${escapar(e.herramienta)}</code></div>
        <div class="detalle"></div><div class="botones"><button class="primario" data-ok="1">Permitir</button><button data-ok="0">Denegar</button></div>`));
      c.dataset.id = e.id; c.querySelector(".detalle")!.textContent = etiqueta(e.herramienta, e.detalle)[0];
      if (COMPLETO.has(e.herramienta)) c.querySelector(".detalle")!.classList.add("completo");
      if (v.minimizada) { v.el.dataset.aviso = "1"; pintarBurbujas(); }
    } else if (e.t === "error") {
      agregar(v, h("div", "error")).textContent = `✗ ${e.de}: ${e.texto}`; trabajar(v, false);
    }
  }

  return {
    abrir(nombre: string) { const v = ventana(nombre); mostrar(v); post({ t: "abrirDirecto", nombre }); },
    /** true si el mensaje del host era del pop-up. */
    recibir(m: { t: string; [k: string]: unknown }): boolean {
      if (m.t === "directo") {
        const v = ventana(m.nombre as string);
        if (m.error) { v.cuerpo.textContent = m.error as string; return true; }
        v.jefe = !!m.manager; v.hilo = m.hilo as string; v.el.querySelector<HTMLElement>("[data-a=memoria]")!.hidden = !m.memoria; v.el.querySelector(".cara")!.innerHTML = cara(v);
        v.el.querySelector(".extras-popup")!.innerHTML = extrasHtml(v.nombre, m.extras as Extras | undefined);
        v.cuerpo.innerHTML = (m.eventos as Evento[]).length ? "" : `<p class="nota">Aquí hablas solo con ${escapar(v.nombre)}. El chat principal sigue abajo.</p>`;
        (m.eventos as Evento[]).forEach((e) => pintar(v, e)); v.vivo = undefined; trabajar(v, !!m.trabajando);
        return true;
      }
      if (m.t === "eventoDirecto") { const v = ventanas.get(m.agente as string); if (v) pintar(v, m.e as Evento); return true; }
      if (m.t === "eventoHilo") {  // un beat corriendo solo: va a la ventana de ese hilo, nunca al chat principal
        const v = [...ventanas.values()].find((x) => x.hilo === m.hilo);
        if (v) pintar(v, m.e as Evento);
        return true;
      }
      return false;
    },
  };
}
