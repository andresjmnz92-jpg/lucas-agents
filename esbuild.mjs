// esbuild.mjs
import { build } from "esbuild";
await build({
  entryPoints: ["src/cli.ts"], bundle: true, platform: "node", format: "esm",
  target: "node22", outfile: "dist/cli.js", packages: "external",
  banner: { js: "#!/usr/bin/env node" },
});
// La extensión va en CJS (.cjs porque el package.json es "type": "module").
// El SDK de Claude usa import.meta.url para encontrar su ejecutable: en CJS se lo damos a mano.
await build({
  entryPoints: ["src/extension.ts"], bundle: true, platform: "node", format: "cjs",
  target: "node20", outfile: "dist/extension.cjs", external: ["vscode"],
  define: { "import.meta.url": "importMetaUrl" },
  banner: { js: 'const importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
});
await build({
  entryPoints: ["media/main.ts"], bundle: true, platform: "browser", format: "iife",
  target: "es2022", outfile: "dist/webview.js",
});
