// The MCP server an assistant starts on the user's computer: the tools of
// tools.ts, spoken by the SDK over a connection that lasts, so tools can appear
// and go as the owner changes the key. Over HTTP it is http.ts.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { version } from "../package.json";
import type { AgentPolicy } from "../src/lib/accessPolicy";
import type { AgentNotebook, Session } from "./notebook";
import { ALWAYS, callTool, INSTRUCTIONS, memoTools } from "./tools";

export interface MemoServer {
  server: McpServer;
  /** Learns what the key may do and offers the tools that go with it. */
  prepare: () => Promise<void>;
}

export function createServer(notebook: AgentNotebook): MemoServer {
  const server = new McpServer({ name: "memo", title: "MEMO", version }, { instructions: INSTRUCTIONS });

  const offered = memoTools(notebook, "computer").map((tool) => {
    const { name, title, description, input, annotations, allowed } = tool;
    const registered = server.registerTool(name, { title, description, inputSchema: input, annotations }, (args) => callTool(tool, args, open));
    if (allowed !== ALWAYS) registered.disable();
    return { registered, allowed };
  });

  function offer(policy: AgentPolicy): void {
    for (const { registered, allowed } of offered) {
      const enabled = allowed(policy);
      if (enabled !== registered.enabled) registered.update({ enabled });
    }
  }

  async function open(): Promise<Session> {
    const session = await notebook.session();
    offer(session.policy);
    return session;
  }

  return { server, prepare: async () => void (await open()) };
}
