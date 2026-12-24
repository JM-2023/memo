// The MCP server as people download it from the site: one file for any MCP
// client (dist/mcp/memo-mcp.mjs), and the same file packed as an extension
// for Claude Desktop (dist/mcp/memo.mcpb).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
import { strToU8, zipSync } from "fflate";

const root = resolve(import.meta.dirname, "..");
const outDir = resolve(root, process.argv[2] ?? "dist", "mcp");
const { version } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const icon = readFileSync(resolve(root, "mcp/icon.png"));

mkdirSync(outDir, { recursive: true });
const serverPath = resolve(outDir, "memo-mcp.mjs");
await build({
  entryPoints: [resolve(root, "mcp/main.ts")],
  outfile: serverPath,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  // CommonJS dependencies inside an ES module still ask for require().
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  legalComments: "none",
  logLevel: "warning"
});

const manifest = {
  manifest_version: "0.3",
  name: "memo",
  display_name: "MEMO",
  version,
  description: "Read and write your MEMO notebook, within what its access key allows.",
  author: { name: "MEMO" },
  icon: "icon.png",
  server: {
    type: "node",
    entry_point: "server/memo-mcp.mjs",
    mcp_config: { command: "node", args: ["${__dirname}/server/memo-mcp.mjs"], env: { MEMO_ACCESS_KEY: "${user_config.access_key}" } }
  },
  tools: [{ name: "memo_access_info", description: "What the access key allows. The other tools follow from it." }],
  tools_generated: true,
  user_config: {
    access_key: {
      type: "string",
      title: "Access key",
      description: "From MEMO: menu → AI access → New access key.",
      sensitive: true,
      required: true
    }
  },
  compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=20" } }
};
// A fixed date, so the same source packs to the same file.
const file = (bytes) => [bytes, { mtime: "2026-01-01T00:00:00", level: 9 }];
writeFileSync(
  resolve(outDir, "memo.mcpb"),
  zipSync({
    "manifest.json": file(strToU8(JSON.stringify(manifest, null, 2))),
    "icon.png": file(new Uint8Array(icon)),
    "server/memo-mcp.mjs": file(new Uint8Array(readFileSync(serverPath)))
  })
);
console.log(`Built the MCP server in ${outDir}`);
