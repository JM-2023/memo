import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
// One build serves both ways of deploying: Pages takes dist/ and compiles
// functions/ itself, a Worker takes dist/ and dist-worker/ (wrangler.example.toml).
const dist = resolve(root, "dist");

/** Cloudflare rejects any single asset at or above 25 MiB, on Pages and Workers alike. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function assertFile(path, description) {
  try {
    if (!statSync(path).isFile()) throw new Error();
  } catch {
    throw new Error(`The build is missing ${description}: ${path}`);
  }
}

const indexPath = resolve(dist, "index.html");
const asset404Path = resolve(dist, "assets", "404.html");
const routesPath = resolve(dist, "_routes.json");
const headersPath = resolve(dist, "_headers");

assertFile(indexPath, "the SPA entry");
assertFile(asset404Path, "the nested asset 404");
assertFile(routesPath, "the Functions route manifest");
assertFile(headersPath, "the static header manifest");
assertFile(resolve(root, "dist-worker", "index.js"), "the compiled Worker");

try {
  if (statSync(resolve(dist, "404.html")).isFile()) {
    throw new Error("The build must not contain a root 404.html because it disables the SPA fallback on Pages.");
  }
} catch (error) {
  if (error instanceof Error && error.message.includes("must not contain")) throw error;
}

const routes = JSON.parse(readFileSync(routesPath, "utf8"));
if (!Array.isArray(routes.exclude) || !routes.exclude.includes("/assets/*")) {
  throw new Error("Pages _routes.json must keep /assets/* outside Functions.");
}

// Pages keeps its own manifest to itself; Workers would publish it.
const ignored = readFileSync(resolve(dist, ".assetsignore"), "utf8");
if (!/^\/_routes\.json$/m.test(ignored)) {
  throw new Error("Workers .assetsignore must list /_routes.json.");
}

const headers = readFileSync(headersPath, "utf8");
if (/^\s*cache-control\s*:/im.test(headers)) {
  throw new Error("_headers must not override Cloudflare's status-specific Cache-Control defaults.");
}

// The app-shell worker must list exactly this build's files: one it misses
// fails offline, and one it has too many keeps it from ever installing.
const worker = resolve(dist, "sw.js");
assertFile(worker, "the app-shell worker");
if (process.env.VITE_OFFLINE !== "0") {
  const listed = new Set(readFileSync(worker, "utf8").match(/\/assets\/[\w./-]+\.\w+/g));
  const built = [...readdirSync(resolve(dist, "assets")), ...readdirSync(resolve(dist, "assets/icons")).map((name) => `icons/${name}`)]
    .filter((name) => /\.\w+$/.test(name) && name !== "404.html")
    .map((name) => `/assets/${name}`);
  const wrong = [...built.filter((path) => !listed.has(path)), ...[...listed].filter((path) => !built.includes(path))];
  if (wrong.length > 0) throw new Error(`The app-shell worker does not match the build: ${wrong.join(", ")}`);
}
assertFile(resolve(dist, "manifest.webmanifest"), "the web app manifest");

// What the AI access panel links to.
for (const file of ["memo-mcp.mjs", "memo.mcpb"]) assertFile(resolve(dist, "mcp", file), "the MCP server");

// The semantic model's ONNX runtime must ship with the app (same origin, no
// CDN), versioned by the installed onnxruntime-web so cached WASM can never
// go stale against newer JS. The model itself must never ship — it lives in
// release assets and IndexedDB, not in this bundle.
const ortVersion = JSON.parse(readFileSync(resolve(root, "node_modules/onnxruntime-web/package.json"), "utf8")).version;
for (const variant of ["", ".asyncify", ".jspi"]) {
  for (const extension of [".mjs", ".wasm"]) {
    assertFile(
      resolve(dist, "assets", "ort", ortVersion, `ort-wasm-simd-threaded${variant}${extension}`),
      "the self-hosted ONNX runtime"
    );
  }
}

for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  if (entry.name.endsWith(".onnx")) {
    throw new Error(`The build must not contain model weights (found ${path}); the model is distributed via release assets.`);
  }
  if (/ort-wasm/.test(entry.name) && !path.startsWith(join(dist, "assets", "ort") + "/")) {
    throw new Error(`The build contains a stray ORT artifact outside assets/ort/ (${path}); the copy plugin should have pruned it.`);
  }
  const { size } = statSync(path);
  if (size >= MAX_FILE_BYTES) {
    throw new Error(`The build contains ${path} at ${size} bytes, at or above the 25 MiB per-file limit.`);
  }
}

console.log("Verified the SPA, static-asset fallback, app-shell worker, compiled Worker, MCP server, and ONNX runtime output.");
