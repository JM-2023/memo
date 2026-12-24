// The MCP server on the MEMO site itself, for assistants that run without the
// owner's computer. This is the one place where the site can read memos: the
// assistant's request brings an access key, and what that key opens is
// decrypted here, in memory, for the length of the request. Neither the key
// nor any text is stored or logged, and without a key there is nothing to open.

import { purposeKey } from "../../../src/lib/e2ee";
import * as image from "../agent/images/[id]";
import * as memo from "../agent/memos/[id]";
import * as fetchMemos from "../agent/memos/fetch";
import * as memos from "../agent/memos/index";
import * as session from "../agent/session";
import { failureResponse } from "./failure";
import { apiError } from "./response";
import type { AppContext } from "./types";

type Handler = (context: AppContext) => Promise<Response>;

const AGENT_API: [method: string, path: RegExp, handler: Handler][] = [
  ["GET", /^\/api\/agent\/session$/, session.onRequestGet],
  ["GET", /^\/api\/agent\/memos$/, memos.onRequestGet],
  ["POST", /^\/api\/agent\/memos$/, memos.onRequestPost],
  ["POST", /^\/api\/agent\/memos\/fetch$/, fetchMemos.onRequestPost],
  ["PUT", /^\/api\/agent\/memos\/(?<id>[^/]+)$/, memo.onRequestPut],
  ["DELETE", /^\/api\/agent\/memos\/(?<id>[^/]+)$/, memo.onRequestDelete],
  ["GET", /^\/api\/agent\/images\/(?<id>[^/]+)$/, image.onRequestGet]
];

/** The API an access key calls, asked without leaving the Worker. It checks the key like any other caller's. */
async function askAgentApi(context: AppContext, url: string, init: RequestInit): Promise<Response> {
  const { pathname } = new URL(url);
  const method = init.method ?? "GET";
  const [, path, handler] = AGENT_API.find((route) => route[0] === method && route[1].test(pathname))!;
  try {
    return await handler({
      request: new Request(url, init as ConstructorParameters<typeof Request>[1]),
      env: context.env,
      params: { ...path.exec(pathname)?.groups },
      data: {},
      waitUntil: (promise: Promise<unknown>) => context.waitUntil(promise)
    } as unknown as AppContext);
  } catch (error) {
    return failureResponse(error);
  }
}

export async function remoteMcp(context: AppContext): Promise<Response> {
  const { SESSION_SECRET } = context.env;
  if (!SESSION_SECRET) return apiError(500, "SERVER_MISCONFIGURED", "SESSION_SECRET is missing.");
  // Loaded when first asked for: no other request should pay for it.
  const [{ answerRemote }, { AgentNotebook }] = await Promise.all([import("../../../mcp/http"), import("../../../mcp/notebook")]);
  const { origin } = new URL(context.request.url);
  const answer = await answerRemote(context.request as unknown as Request, {
    path: "/api/mcp",
    // The key's own address is not followed: it can only ever open this notebook.
    open: (key) => new AgentNotebook(key, origin, (url, init) => askAgentApi(context, url, init)),
    codeKey: () => purposeKey(new TextEncoder().encode(SESSION_SECRET), "memo/v1/mcp/code-key")
  });
  return answer ?? apiError(404, "INVALID_REQUEST_BODY", "There is nothing here.");
}
