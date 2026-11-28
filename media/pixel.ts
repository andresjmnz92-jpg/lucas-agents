// media/pixel.ts — la identidad de Lucas en pixel art: robot, avatares y wordmark, como SVG en línea
const MARCA = { o: "#e8743b", g: "#19b6a4", y: "#ffd23f", k: "#1b1b2f", w: "#ffffff" };

// El robot de logo/lucas.svg: o = mitad Claude, g = mitad Codex, y = antena, p = pupila.
const ROBOT = ["................", ".......yy.......", ".......kk.......", "..kkkkkkkkkkkk..", ".kooooooggggggk.",
  ".kowwooogggwwgk.", ".kowpooogggwpgk.", ".kooooooggggggk.", ".kooooooggggggk.", ".kookoooggggkgk.",
  ".koookkkkkkkggk.", ".kooooooggggggk.", "..kkkkkkkkkkkk..", "....kk....kk....", "...kkk....kkk...", "................"];
const CARA = ["...yy...", ".kkkkkk.", "kaaaaaak", "kawaawak", "kapaapak", "kaakkaak", "kaaaaaak", ".kkkkkk."];
const OTROS = ["#ffd23f", "#9b7bf0", "#e0559a", "#4a9eff"];
export const colorAgente = (n: string) => n === "claude" ? MARCA.o : n === "codex" ? MARCA.g
  : OTROS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % OTROS.length];

function svg(filas: string[], colores: Record<string, string>, tam: number, clase: string) {
  let r = "";
  filas.forEach((f, y) => [...f].forEach((c, x) => {
    if (!colores[c]) return;
    const cls = c === "y" ? "antena" : c === "p" ? "ojo" : "";
    r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${colores[c]}"${cls ? ` class="${cls}"` : ""}/>`;
  }));
  return `<svg class="pixel ${clase}" viewBox="0 0 ${filas[0].length} ${filas.length}" width="${filas[0].length * tam}" height="${filas.length * tam}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
}
export const robot = (tam: number, clase = "") => svg(ROBOT, { ...MARCA, p: MARCA.k }, tam, clase);
export const avatar = (agente: string, clase = "") => svg(CARA, { ...MARCA, a: colorAgente(agente), p: MARCA.k }, 2, `avatar ${clase}`);

// El Manager lleva una corona pixel encima de la cara.
const CORONA = ["y..yy..y", "yyyyyyyy"];
export const avatarJefe = (agente: string, clase = "") => svg([...CORONA, ...CARA.slice(1)], { ...MARCA, a: colorAgente(agente), p: MARCA.k }, 2, `avatar jefe ${clase}`);

// Letras de 4x5; LU en naranja, C en amarillo, AS en verde.
const LETRAS: Record<string, string[]> = {
  L: ["X...", "X...", "X...", "X...", "XXXX"], U: ["X..X", "X..X", "X..X", "X..X", ".XX."],
  C: [".XXX", "X...", "X...", "X...", ".XXX"], A: [".XX.", "X..X", "XXXX", "X..X", "X..X"],
  S: [".XXX", "X...", ".XX.", "...X", "XXX."] };
export function wordmark(tam: number) {
  const filas = Array.from({ length: 5 }, (_, y) => [..."LUCAS"].map((l, i) =>
    LETRAS[l][y].replace(/X/g, "ooygg"[i])).join("."));
  return svg(filas, MARCA, tam, "wordmark");
}
