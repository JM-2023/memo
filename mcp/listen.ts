// mcp/http.ts behind Node's web server, for a machine of the user's own.

import { createServer as createHttpServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { importMemoKey, randomBytes, toBase64Url } from "../src/lib/e2ee";
import { answerRemote, type RemoteOptions } from "./http";
import { AgentNotebook } from "./notebook";

const PATH = "/mcp";
/** What a key opened stays in memory this long after its last use, so a conversation doesn't load it on every call. */
const KEEP_MS = 10 * 60_000;
const MAX_KEPT = 50;

function keepNotebooks(url: string): RemoteOptions["open"] {
  const kept = new Map<string, { notebook: AgentNotebook; timer: NodeJS.Timeout }>();
  return (key) => {
    const id = `${key.id}.${toBase64Url(key.secret)}`;
    const notebook = kept.get(id)?.notebook ?? new AgentNotebook(key, url);
    clearTimeout(kept.get(id)?.timer);
    kept.delete(id);
    kept.set(id, { notebook, timer: setTimeout(() => kept.delete(id), KEEP_MS).unref() });
    for (const [oldest, { timer }] of kept) {
      if (kept.size <= MAX_KEPT) break;
      clearTimeout(timer);
      kept.delete(oldest);
    }
    return notebook;
  };
}

/** With the host the assistant used: whatever adds HTTPS in front passes the Host header on. */
function webRequest(incoming: IncomingMessage): Request {
  const { method = "GET", url = "/", headers } = incoming;
  const init: RequestInit & { duplex?: "half" } = { method, headers: Object.entries(headers).map(([name, value]) => [name, String(value)] as [string, string]) };
  if (method !== "GET" && method !== "HEAD") Object.assign(init, { body: Readable.toWeb(incoming), duplex: "half" });
  return new Request(new URL(url, `http://${headers.host ?? "localhost"}`), init);
}

/** Resolves to the endpoint's address on this machine. */
export async function listen(notebookUrl: string, host: string, port: number): Promise<string> {
  // A new key per start: a sign-in under way during a restart begins again, nothing else notices.
  const codeKey = importMemoKey(randomBytes(32));
  const options: RemoteOptions = { path: PATH, open: keepNotebooks(notebookUrl), codeKey: () => codeKey };
  const server = createHttpServer(async (incoming, outgoing) => {
    let response: Response;
    try {
      response = (await answerRemote(webRequest(incoming), options)) ?? new Response("Not found\n", { status: 404 });
    } catch (cause) {
      console.error(`memo: ${cause instanceof Error ? cause.message : String(cause)}`);
      response = new Response("Bad request\n", { status: 400 });
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, host.replace(/^\[|\]$/g, ""), resolve));
  return `http://${host}:${(server.address() as AddressInfo).port}${PATH}`;
}
