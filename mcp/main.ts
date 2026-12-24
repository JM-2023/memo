#!/usr/bin/env node
// MEMO's MCP server, one file for two uses:
//
// `node memo-mcp.mjs`, started by an assistant on the user's computer: MCP over
// stdio, with the access key from MEMO (Settings → AI access) in
// MEMO_ACCESS_KEY. MEMO_URL, optional: the notebook's address, if it moved
// since the key was made.
//
// `node memo-mcp.mjs --http 8787`, on a server of the user's own: MCP over HTTP
// for assistants elsewhere, with the notebook's address in MEMO_URL. It holds
// no key; each assistant brings one. It listens on this machine only, so that
// something in front of it adds HTTPS; `--http 0.0.0.0:8787` listens everywhere.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parseAccessKey } from "../src/lib/accessPolicy";
import { listen } from "./listen";
import { AgentNotebook, serverUrl } from "./notebook";
import { createServer } from "./server";

function fail(message: string): never {
  console.error(`memo: ${message}`);
  process.exit(1);
}

async function stdio(): Promise<void> {
  const given = process.env.MEMO_ACCESS_KEY?.trim();
  if (!given) fail("Set MEMO_ACCESS_KEY to an access key from MEMO (Settings → AI access).");
  const key = parseAccessKey(given);
  if (!key) fail("MEMO_ACCESS_KEY is not a complete access key. Copy the whole key again from MEMO (Settings → AI access).");
  const { server, prepare } = createServer(new AgentNotebook(key, process.env.MEMO_URL?.trim() || key.url));
  // Offline or paused right now: start anyway. memo_access_info says what is
  // wrong, and the other tools appear once a call gets through.
  await prepare().catch((cause: unknown) => console.error(`memo: ${cause instanceof Error ? cause.message : String(cause)}`));
  await server.connect(new StdioServerTransport());
}

async function http(where: string): Promise<void> {
  const [, host = "127.0.0.1", port] = /^(?:(.+):)?(\d{1,5})$/.exec(where) ?? [];
  if (!port) fail("Say which port to listen on: --http 8787");
  const notebook = process.env.MEMO_URL?.trim();
  if (!notebook) fail("Set MEMO_URL to the notebook's address, such as https://notes.example.");
  console.error(`memo: MCP for ${serverUrl(notebook)} at ${await listen(serverUrl(notebook), host, Number(port))}`);
}

try {
  const at = process.argv.indexOf("--http");
  await (at < 0 ? stdio() : http(process.argv[at + 1] ?? "8787"));
} catch (cause) {
  fail(cause instanceof Error ? cause.message : String(cause));
}
