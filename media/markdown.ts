// media/markdown.ts — markdown sin HTML crudo
import { Marked } from "marked";

const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ENT[c]);
const md = new Marked({ gfm: true, breaks: true, hooks: {
  // Tablas anchas: dentro de un contenedor con scroll horizontal, para que se lean en un panel angosto.
  postprocess: (html) => html.replace(/<table>/g, '<div class="tabla"><table>').replace(/<\/table>/g, "</table></div>"),
}, renderer: {
  html: ({ text }) => escapar(text),
  image: ({ text }) => escapar(text),
  link({ href, tokens }) {
    const texto = this.parser.parseInline(tokens);
    return /^(https?:|mailto:)/i.test(href) ? `<a href="${escapar(href)}">${texto}</a>` : texto;
  },
} });

export const markdown = (texto: string) => md.parse(texto ?? "", { async: false }) as string;
