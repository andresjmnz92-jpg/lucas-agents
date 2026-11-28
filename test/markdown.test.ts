// test/markdown.test.ts
import { it, expect } from "vitest";
import { markdown } from "../media/markdown";

it("escapa el HTML crudo", () => {
  const html = markdown('hola <script>alert(1)</script> <img src=x onerror="x()">\n\n<div>bloque</div>');
  expect(html).not.toMatch(/<script|<img|<div/);
  expect(html).toContain("&lt;script&gt;");
});

it("no deja enlaces javascript: ni imágenes", () => {
  const html = markdown("[clic](javascript:alert(1)) ![x](http://a/b.png)");
  expect(html).not.toMatch(/javascript:|<img/);
});

it("pinta markdown normal y bloques de código", () => {
  const html = markdown("**negrita** [doc](https://x.dev)\n\n```ts\nconst a = 1 < 2;\n```");
  expect(html).toContain("<strong>negrita</strong>");
  expect(html).toContain('href="https://x.dev"');
  expect(html).toContain("<pre><code");
  expect(html).toContain("1 &lt; 2");
});
