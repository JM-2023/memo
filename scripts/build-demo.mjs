// The public demo build: the app with VITE_DEMO=1 in dist-demo/, plus the
// service worker that runs functions/ in the browser (demo/sw.ts) and the
// sql.js WebAssembly it opens the notebook with. Deploy it from demo/pages/
// (see docs/development.md, "Public demo"), whose only Function is the demo middleware.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, "dist-demo");

process.env.VITE_DEMO = "1";
await viteBuild({ root, mode: "production", build: { outDir, emptyOutDir: true } });

// The tab and a home-screen icon say which MEMO this is.
const indexPath = resolve(outDir, "index.html");
writeFileSync(
  indexPath,
  readFileSync(indexPath, "utf8")
    .replace("<title>MEMO</title>", "<title>MEMO Demo</title>")
    .replace('name="apple-mobile-web-app-title" content="MEMO"', 'name="apple-mobile-web-app-title" content="MEMO Demo"')
);

const manifestPath = resolve(outDir, "manifest.webmanifest");
writeFileSync(manifestPath, JSON.stringify({ ...JSON.parse(readFileSync(manifestPath, "utf8")), name: "MEMO Demo", short_name: "MEMO Demo" }));

const wasmSource = resolve(root, "node_modules/sql.js/dist/sql-wasm-browser.wasm");
const wasmHash = createHash("sha256").update(readFileSync(wasmSource)).digest("hex").slice(0, 10);
const wasmPath = `/assets/sql/sql-wasm-${wasmHash}.wasm`;
mkdirSync(resolve(outDir, "assets/sql"), { recursive: true });
copyFileSync(wasmSource, resolve(outDir, `.${wasmPath}`));

await esbuild({
  entryPoints: [resolve(root, "demo/sw.ts")],
  outfile: resolve(outDir, "demo-sw.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  loader: { ".sql": "text" },
  define: { SQL_WASM_URL: JSON.stringify(wasmPath) },
  logLevel: "warning"
});

// The AI access panel's downloads, as on a real deployment.
execFileSync(process.execPath, [resolve(root, "scripts/build-mcp.mjs"), "dist-demo"], { stdio: "inherit" });

for (const file of ["index.html", "demo-sw.js", "_headers", "_routes.json", wasmPath.slice(1)]) {
  if (!existsSync(resolve(outDir, file))) throw new Error(`Demo build is missing ${file}`);
}
console.log(`Built the public demo in dist-demo/ (worker + ${wasmPath}).`);
