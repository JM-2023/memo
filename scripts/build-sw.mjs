// The app-shell worker (sw/worker.ts), built into dist/sw.js with the list of
// what this build consists of. Run after `vite build`, which names the files.
// With VITE_OFFLINE=0 it is the one that removes itself instead (sw/retire.ts).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "dist");
const retire = process.env.VITE_OFFLINE === "0";

/** Files directly inside a folder of dist/, as the paths they are served at. */
function filesIn(folder) {
  return readdirSync(resolve(dist, folder), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${folder}/${entry.name}`);
}

// Not the folders under /assets/ but the icons: ort/ is the semantic model's
// runtime, tens of megabytes that only an activated model needs.
const paths = [
  "/theme-init.js",
  "/favicon.svg",
  "/manifest.webmanifest",
  ...filesIn("assets").filter((path) => path !== "/assets/404.html"),
  ...filesIn("assets/icons")
].sort();

const sha256 = (path, encoding) => createHash("sha256").update(readFileSync(resolve(dist, `.${path}`))).digest(encoding);
const files = [
  // The page is checked by what it names, and an image by its type: a zone
  // may add a tag to one or recompress the other.
  { path: "/" },
  ...paths.map((path) => (/\.(?:js|css|woff2?|ttf)$/.test(path) ? { path, integrity: `sha256-${sha256(path, "base64")}` } : { path }))
];
const everything = createHash("sha256");
for (const path of ["/index.html", ...paths]) everything.update(`${path}\0${sha256(path, "hex")}\0`);
const shellBuild = everything.digest("hex").slice(0, 16);

await build({
  entryPoints: [resolve(root, retire ? "sw/retire.ts" : "sw/worker.ts")],
  outfile: resolve(dist, "sw.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "none",
  define: { SHELL_BUILD: JSON.stringify(shellBuild), SHELL_FILES: JSON.stringify(files) },
  logLevel: "warning"
});

if (retire) {
  console.log("Built the worker that removes the app's offline copy from every device (VITE_OFFLINE=0).");
} else {
  const bytes = ["/index.html", ...paths].reduce((sum, path) => sum + statSync(resolve(dist, `.${path}`)).size, 0);
  console.log(`Built the app-shell worker: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB, build ${shellBuild}.`);
}
