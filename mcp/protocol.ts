// As much of MCP's JSON-RPC as a server needs that answers each request whole
// and remembers none. server.ts has the SDK for this; here, half a megabyte of
// it would weigh on every request to the site, and starting it takes several
// times the 10 ms of CPU a request gets on Cloudflare's free plan.
// tests/mcp.test.ts holds this to the SDK's own client.

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod/mini";
import { version } from "../package.json";
import type { AgentNotebook, Session } from "./notebook";
import { ALWAYS, callTool, INSTRUCTIONS, memoTools } from "./tools";

/** Newest first. What this server does is the same in all of them. */
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

interface Message {
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

const fault = (id: Message["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** `session` is asked once per message, and may fail: the tools then say why. */
export async function answerMessages(body: string, versionHeader: string | null, notebook: AgentNotebook, session: () => Promise<Session>): Promise<Response> {
  if (versionHeader !== null && !PROTOCOL_VERSIONS.includes(versionHeader)) return reply(fault(null, -32000, `Unsupported protocol version. This server speaks ${PROTOCOL_VERSIONS.join(", ")}.`), 400);
  let given: unknown;
  try {
    given = JSON.parse(body);
  } catch {
    return reply(fault(null, -32700, "This is not JSON."), 400);
  }
  const messages = (Array.isArray(given) ? given : [given]) as unknown[];
  if (messages.length === 0 || messages.length > 20 || messages.some((message) => typeof message !== "object" || message === null)) {
    return reply(fault(null, -32600, "This is not a JSON-RPC message."), 400);
  }
  const answers: unknown[] = [];
  for (const message of messages as Message[]) {
    // Notifications and answers want none.
    if (typeof message.method === "string" && message.id !== undefined && message.id !== null) answers.push(await answer(message, notebook, session));
  }
  if (answers.length === 0) return new Response(null, { status: 202 });
  return reply(Array.isArray(given) ? answers : answers[0]);
}

async function answer({ id, method, params = {} }: Message, notebook: AgentNotebook, session: () => Promise<Session>): Promise<unknown> {
  const result = (value: unknown) => ({ jsonrpc: "2.0", id, result: value });
  switch (method) {
    case "initialize": {
      const asked = PROTOCOL_VERSIONS.find((known) => known === params.protocolVersion);
      return result({ protocolVersion: asked ?? PROTOCOL_VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "memo", title: "MEMO", version }, instructions: INSTRUCTIONS });
    }
    case "ping":
      return result({});
    case "tools/list": {
      const policy = await session().then(
        (open) => open.policy,
        () => null
      );
      const tools = memoTools(notebook, "remote").filter(({ allowed }) => (policy === null ? allowed === ALWAYS : allowed(policy)));
      return result({
        tools: tools.map(({ name, title, description, input, annotations }) => ({ name, title, description, inputSchema: z.toJSONSchema(input, { io: "input" }), annotations }))
      });
    }
    case "tools/call": {
      const tool = memoTools(notebook, "remote").find(({ name }) => name === params.name);
      if (!tool) return fault(id, -32602, "There is no such tool.");
      const input = tool.input.safeParse(params.arguments ?? {});
      const refused = (): CallToolResult => ({ content: [{ type: "text", text: `This input doesn't fit ${tool.name}:\n${z.prettifyError(input.error!)}` }], isError: true });
      return result(input.success ? await callTool(tool, input.data, session) : refused());
    }
    default:
      return fault(id, -32601, "This server doesn't do that.");
  }
}
