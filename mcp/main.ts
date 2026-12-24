#!/usr/bin/env node
// MEMO's MCP server: `node memo-mcp.mjs`, with the access key from MEMO
// (menu → AI access) in MEMO_ACCESS_KEY. It speaks MCP over stdio.
//
// MEMO_URL, optional: the notebook's address, if it moved since the key was made.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { parseAccessKey } from "../src/lib/accessPolicy";
import { AgentNotebook } from "./notebook";
import { createServer } from "./server";

function fail(message: string): never {
  console.error(`memo: ${message}`);
  process.exit(1);
}

const given = process.env.MEMO_ACCESS_KEY?.trim();
if (!given) fail("Set MEMO_ACCESS_KEY to an access key from MEMO (menu → AI access).");
const key = parseAccessKey(given);
if (!key) fail("MEMO_ACCESS_KEY is not a complete access key. Copy the whole key again from MEMO (menu → AI access).");

try {
  const { server, prepare } = createServer(new AgentNotebook(key, process.env.MEMO_URL?.trim() || key.url));
  // Offline or paused right now: start anyway. memo_access_info says what is
  // wrong, and the other tools appear once a call gets through.
  await prepare().catch((cause: unknown) => console.error(`memo: ${cause instanceof Error ? cause.message : String(cause)}`));
  await server.connect(new StdioServerTransport());
} catch (cause) {
  fail(cause instanceof Error ? cause.message : String(cause));
}
