// test/imagenes.test.ts
import { it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extraerImagenes } from "../src/imagenes";

const dir = mkdtempSync(join(tmpdir(), "img-"));
const png = join(dir, "con espacio.png"), jpg = join(dir, "foto.JPG");
writeFileSync(png, ""); writeFileSync(jpg, "");

it("saca rutas de imagen con comillas simples, dobles y & de PowerShell", () => {
  expect(extraerImagenes(`mira "${png}" y '${jpg}'`)).toEqual({ texto: "mira y", imagenes: [png, jpg] });
  expect(extraerImagenes(`& '${png}' qué ves`)).toEqual({ texto: "qué ves", imagenes: [png] });
  expect(extraerImagenes(`${jpg} esto`)).toEqual({ texto: "esto", imagenes: [jpg] });
});

it("ignora rutas inexistentes y deja el texto igual", () => {
  const linea = `mira "${join(dir, "no.png")}" y   src/x.ts & otra`;
  expect(extraerImagenes(linea)).toEqual({ texto: linea, imagenes: [] });
});
