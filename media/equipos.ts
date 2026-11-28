// media/equipos.ts — vista Squads: arriba Lucas (Claude + Codex), debajo cada squad plegable (Manager arriba, su gente,
// Inbox, plan y botones del squad) y al final los agentes sueltos. Las tarjetas de agente las pinta main.ts.
import { escapar } from "./markdown";
import { avatar, avatarJefe, robot } from "./pixel";
import { medirCorto } from "./beats";
import { t } from "./i18n";

export interface Reporte { equipo: string; de: string; texto: string; ts: number }
export interface Equipo { nombre: string; mision: string; manager?: string; miembros: string[]; inbox: Reporte[]; aviso?: string }
export interface AgenteLucas { nombre: string; motor: "claude" | "codex"; modelo?: string; orquestador?: boolean }

export function haceCuanto(ts: number, ahora = Date.now()) {
  const min = Math.round((ahora - ts) / 60000);
  return min < 1 ? t("ahora") : min < 60 ? t("hace.min", { n: min }) : min < 1440 ? t("hace.h", { n: Math.round(min / 60) }) : t("hace.d", { n: Math.round(min / 1440) });
}

/** Qué tarjetas van en cada squad (Manager primero) y cuáles quedan sueltas. */
export function agrupar(nombres: string[], equipos: Equipo[]) {
  const usados = new Set<string>();
  const grupos = equipos.map((e) => {
    const n = [e.manager, ...e.miembros].filter((x): x is string => !!x && nombres.includes(x));
    n.forEach((x) => usados.add(x));
    return { equipo: e, nombres: n };
  });
  return { grupos, sueltos: nombres.filter((n) => !usados.has(n)) };
}

const plegados = new Set<string>();  // squads que el usuario cerró: siguen cerrados al repintar

export function pintarSquads(panel: HTMLElement, o: { equipos: Equipo[]; lucas: AgenteLucas[]; tarjetas: Map<string, HTMLElement>;
  trabajando: boolean; cuentas?: Record<string, { ok: boolean }>; post: (m: unknown) => void; abrir: (n: string) => void;
  nuevoSquad: () => void; nuevoSuelto: () => void }) {
  panel.innerHTML = `<div class="barra-agentes"><b>Squads</b><span class="esp"></span><button class="primario" data-a="nuevoSquad">${t("sq.nuevo")}</button>
    <button data-a="nuevoSuelto">${t("sq.suelto")}</button></div>`;
  panel.querySelector("[data-a=nuevoSquad]")!.addEventListener("click", o.nuevoSquad);
  panel.querySelector("[data-a=nuevoSuelto]")!.addEventListener("click", o.nuevoSuelto);

  const lucas = document.createElement("section"); lucas.className = "lucas-card";
  const chip = (a: AgenteLucas) => {
    const falta = o.cuentas && !o.cuentas[a.motor]?.ok, ocupado = o.trabajando && a.orquestador;
    const estado = falta ? ["falta", t("sq.sincuenta")] : ocupado ? ["trabajando", t("sq.trabajando")] : ["ok", t("sq.listo")];
    return `<button class="motor-chip" data-agente="${escapar(a.nombre)}" title="${escapar(t("sq.hablar", { n: a.nombre }))}">${avatar(a.nombre, ocupado ? "anima" : "")}
      <span class="que"><b>${escapar(a.nombre)}</b><span>${a.motor === "codex" ? "Codex" : "Claude"}${a.modelo ? ` · ${escapar(a.modelo)}` : ""}</span></span>
      <span class="estado ${estado[0]}">${estado[1]}</span></button>`;
  };
  lucas.innerHTML = `<div class="cabeza-lucas">${robot(2)}<div><b>Lucas</b><p class="nota">${t("sq.lucas")}</p></div></div>
    <div class="motores">${o.lucas.map(chip).join("")}</div>`;
  lucas.addEventListener("click", (ev) => { const n = (ev.target as HTMLElement).closest<HTMLElement>("[data-agente]")?.dataset.agente; if (n) o.abrir(n); });
  panel.append(lucas);

  const { grupos, sueltos } = agrupar([...o.tarjetas.keys()], o.equipos);
  if (!grupos.length) panel.append(Object.assign(document.createElement("p"), { className: "nota",
    textContent: t("sq.vacio") }));
  for (const { equipo: e, nombres } of grupos) {
    const s = document.createElement("details"); s.className = "equipo"; s.open = !plegados.has(e.nombre);
    const m = e.manager && o.tarjetas.get(e.manager), pausado = !!m && m.classList.contains("pausado");
    s.innerHTML = `<summary class="cabeza-equipo">${avatarJefe(e.manager ?? e.nombre)}<b>${escapar(e.nombre)}</b>
      <span class="cuantos">${t(nombres.length === 1 ? "sq.agentes.1" : "sq.agentes.n", { n: nombres.length })}${e.inbox.length ? ` · 📋 ${e.inbox.length}` : ""}</span></summary>
      <p class="mision">${escapar(e.mision)}</p>${e.aviso ? `<p class="aviso-squad">⚠ ${escapar(e.aviso)}</p>` : ""}
      <div class="acciones-squad"><button data-a="plan">${t("sq.plan")}</button><button data-a="inbox">${t("sq.inbox", { n: e.inbox.length })}</button>
        ${e.manager ? `<button data-a="correr">${t("sq.correr")}</button><button data-a="pausar">${t(pausado ? "sq.reanudar" : "sq.pausar")}</button>` : ""}
        <button data-a="archivar">${t("sq.archivar")}</button></div>
      <div class="inbox" hidden></div><div class="organigrama"></div>`;
    s.addEventListener("toggle", () => { if (s.open) plegados.delete(e.nombre); else plegados.add(e.nombre); });
    const org = s.querySelector(".organigrama")!;
    for (const n of nombres) {
      const t = o.tarjetas.get(n)!; t.classList.toggle("es-manager", n === e.manager);
      if (n === e.manager) { const c = document.createElement("span"); c.innerHTML = avatarJefe(n); t.querySelector(".quien .avatar")?.replaceWith(c.firstChild!); }
      org.append(t);
    }
    if (nombres.length > 1) org.classList.add("con-gente");
    const inbox = s.querySelector<HTMLElement>(".inbox")!;
    inbox.innerHTML = e.inbox.length ? e.inbox.map((r) => `<button class="reporte"><span class="cuando">${escapar(haceCuanto(r.ts))}</span><span>${escapar(r.texto)}</span></button>`).join("")
      : `<p class="nota">${t("sq.sinreportes")}</p>`;
    s.querySelector(".acciones-squad")!.addEventListener("click", (ev) => {
      const a = (ev.target as HTMLElement).closest<HTMLElement>("button")?.dataset.a;
      if (a === "plan") o.post({ t: "verPlan", equipo: e.nombre });
      if (a === "inbox") inbox.hidden = !inbox.hidden;
      if (a === "correr" && e.manager) o.post({ t: "correrYa", nombre: e.manager });
      if (a === "pausar" && e.manager) o.post({ t: "pausar", nombre: e.manager, pausado: !pausado });
      if (a === "archivar") o.post({ t: "archivarSquad", equipo: e.nombre });
    });
    inbox.addEventListener("click", (ev) => { if ((ev.target as HTMLElement).closest(".reporte") && e.manager) o.abrir(e.manager); });
    panel.append(s);
  }
  if (sueltos.length) {
    const s = document.createElement("details"); s.className = "equipo sin-equipo"; s.open = !plegados.has("_sueltos");
    s.innerHTML = `<summary class="cabeza-equipo"><b>${t("sq.sueltos")}</b><span class="cuantos">${t("sq.sueltos.n", { n: sueltos.length })}</span></summary>`;
    s.addEventListener("toggle", () => { if (s.open) plegados.delete("_sueltos"); else plegados.add("_sueltos"); });
    sueltos.forEach((n) => s.append(o.tarjetas.get(n)!));
    panel.append(s);
  }
}

/** Contador "120/500 · 2/5 líneas" debajo de un campo corto; marca en rojo si se pasa. */
export function contador(campo: HTMLTextAreaElement, max: number) {
  const c = document.createElement("span"); c.className = "contador";
  const medir = () => { const m = medirCorto(campo.value, max); c.textContent = m.texto; c.classList.toggle("pasado", !m.ok); return m.ok; };
  campo.after(c); medir(); campo.addEventListener("input", medir);
  return medir;
}

export function formularioEquipo(panel: HTMLElement, modelos: [string, string][], post: (m: unknown) => void, cancelar: () => void) {
  panel.innerHTML = `<form class="nuevo-agente" novalidate><b>${t("fe.titulo")}</b>
    <p class="nota">${t("fe.nota")}</p>
    <label>${t("fe.nombre")}<input name="equipo" autocomplete="off" placeholder="contenido-blog"><span class="ayuda">${t("fe.nombre.ayuda")}</span></label>
    <label>${t("fe.mision")}<textarea name="mision" rows="8" placeholder="${t("fe.mision.ph")}"></textarea><span class="ayuda">${t("fe.mision.ayuda")}</span></label>
    <label>${t("fe.frecuencia")}<select name="tipo"><option value="manual">${t("f.manual")}</option><option value="cada">${t("f.cada")}</option>
      <option value="diario" selected>${t("f.diario")}</option></select></label>
    <label data-si="cada">${t("f.horas")}<input name="horas" type="number" min="1" value="4"></label>
    <label data-si="diario">${t("f.hora")}<input name="hora" type="time" value="09:00"></label>
    <label>${t("fe.modelo")}<select name="modelo">${[["", t("sel.lucas")], ...modelos].map(([v, t]) => `<option value="${escapar(v)}">${escapar(t)}</option>`).join("")}</select></label>
    <details class="presupuesto"><summary>${t("fe.presupuesto")}</summary><div class="dos">
      <label>${t("fe.maxagentes")}<input name="maxAgentes" type="number" min="1" max="20" value="6"></label>
      <label>${t("fe.maxbeats")}<input name="maxPorDia" type="number" min="1" value="6"></label></div></details>
    <p class="error" id="errorCrear" hidden></p>
    <div class="botones"><button class="primario" type="submit">${t("fe.contratar")}</button><button type="button" data-a="cancelar">${t("cancelar")}</button></div></form>`;
  const f = panel.querySelector("form")!, v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value.trim();
  const campo = f.elements.namedItem("mision") as HTMLTextAreaElement, cuenta = document.createElement("span");
  cuenta.className = "contador"; campo.after(cuenta);
  const mision = () => { const n = v("mision").length; cuenta.textContent = `${n}/2000`; cuenta.classList.toggle("pasado", n > 2000); return n > 0 && n <= 2000; };
  const revisar = () => {
    f.querySelectorAll<HTMLElement>("[data-si]").forEach((l) => (l.hidden = l.dataset.si !== v("tipo")));
    const agentes = +v("maxAgentes"), beats = +v("maxPorDia");
    f.querySelector<HTMLButtonElement>("[type=submit]")!.disabled = !/^[\w-]+$/.test(v("equipo")) || v("equipo") === "_sueltos" || !mision()
      || !(agentes >= 1 && agentes <= 20) || !(beats >= 1) || (v("tipo") === "cada" && !(+v("horas") >= 1)) || (v("tipo") === "diario" && !v("hora"));
  };
  revisar(); f.addEventListener("input", revisar);
  f.querySelector("[data-a=cancelar]")!.addEventListener("click", cancelar);
  f.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const frecuencia = v("tipo") === "cada" ? `cada ${+v("horas")}h` : v("tipo") === "diario" ? `diario ${v("hora")}` : "manual";
    post({ t: "crearEquipo", equipo: v("equipo"), mision: v("mision"), frecuencia, modelo: v("modelo") || undefined, maxAgentes: +v("maxAgentes"), maxPorDia: +v("maxPorDia") });
    f.querySelector<HTMLButtonElement>("[type=submit]")!.disabled = true;
  });
}

export interface Extras { tools: { nombre: string; descripcion: string }[]; hooks: { nombre: string; descripcion: string }[] }
/** Secciones "Herramientas (N)" y "Hooks (N)" de un agente: clic en el nombre abre el archivo, "archivar" lo mueve a archivados/. */
export function extrasHtml(agente: string, x: Extras = { tools: [], hooks: [] }) {
  const sec = (tipo: string, titulo: string, l: Extras["tools"]) => `<details class="extras"><summary>${titulo} (${l.length})</summary>${l.map((i) =>
    `<div class="extra"><button class="enlace" data-extra="abrir" data-tipo="${tipo}" data-nombre="${escapar(i.nombre)}" title="${t("ex.abrir")}">${escapar(i.nombre)}</button>
      <span class="nota">${escapar(i.descripcion)}</span><button data-extra="archivar" data-tipo="${tipo}" data-nombre="${escapar(i.nombre)}">${t("ex.archivar")}</button></div>`).join("")}</details>`;
  return `<div class="extras-agente" data-agente="${escapar(agente)}">${sec("tool", t("ex.herramientas"), x.tools)}${sec("hook", "Hooks", x.hooks)}</div>`;
}
/** true si el clic era en una herramienta o un hook. */
export function clicExtra(ev: Event, post: (m: unknown) => void) {
  const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-extra]");
  if (!b) return false;
  post({ t: b.dataset.extra === "abrir" ? "abrirExtra" : "archivarExtra", agente: b.closest<HTMLElement>(".extras-agente")!.dataset.agente, tipo: b.dataset.tipo, nombre: b.dataset.nombre });
  return true;
}
