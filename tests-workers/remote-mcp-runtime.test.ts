import { beforeEach, describe, expect, it } from "vitest";
import { remoteMcp } from "../functions/api/_utils/remoteMcp";
import { onRequestPost as createAccess } from "../functions/api/access/index";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { DEFAULT_POLICY, agentPolicy, formatAccessKey, serverRules, type AgentPolicy } from "../src/lib/accessPolicy";
import { accessSecret, everythingKeys, randomBytes, sealAccessRecord, sealBundle } from "../src/lib/e2ee";
import { appEnv, call, clearDatabase, context, ORIGIN, sealText, signedInNotebook, type TestNotebook } from "./notebook";

// The MCP server inside the runtime the site runs on, which has no eval and
// ties what a request starts to that request. What it answers is covered in
// tests/mcp.test.ts.

let notebook: TestNotebook & { cookie: string };

beforeEach(async () => {
  await clearDatabase();
  notebook = await signedInNotebook();
});

/** A key that reads and edits everything, as the owner would paste it. */
async function accessKey(id = "assistant"): Promise<string> {
  const secret = randomBytes(32);
  const { token, open } = await accessSecret(secret);
  const policy = { ...DEFAULT_POLICY, read: "all", edit: "readable" } as const;
  const response = await call(createAccess, "/api/access", {
    cookie: notebook.cookie,
    body: {
      id,
      token,
      rules: serverRules(policy),
      record: await sealAccessRecord(notebook.keys, id, { name: "Phone" }),
      bundle: await sealBundle<AgentPolicy>(open, id, {
        v: 1,
        name: "Phone",
        policy: agentPolicy(policy),
        inbox: notebook.keys.inboxPublic,
        timeZone: "Asia/Shanghai",
        everything: await everythingKeys(notebook.keys, notebook.setup.sealedInbox)
      })
    }
  });
  expect(response.status).toBe(200);
  return formatAccessKey({ url: ORIGIN, id, secret });
}

async function write(id: string, text: string): Promise<void> {
  const response = await call(createMemo, "/api/memos", { cookie: notebook.cookie, body: { id, content: await sealText(notebook.keys, id, text), images: [] } });
  expect(response.status).toBe(200);
}

async function rpc(key: string, method: string, params: unknown = {}): Promise<{ status: number; result?: Record<string, unknown> }> {
  const request = new Request(`${ORIGIN}/api/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const response = await remoteMcp(context(request));
  return { status: response.status, ...((await response.json()) as object) };
}

async function tool(key: string, name: string, args: unknown = {}): Promise<string> {
  const { result } = await rpc(key, "tools/call", { name, arguments: args });
  return (result?.content as { text: string }[])[0].text;
}

describe("the MCP server on the site", () => {
  it("introduces itself, lists its tools, and reads and edits for its key", async () => {
    await write("m", "plan the launch #work");
    const key = await accessKey();
    const hello = await rpc(key, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(hello).toMatchObject({ status: 200, result: { serverInfo: { name: "memo" } } });
    const { result } = await rpc(key, "tools/list");
    expect((result?.tools as { name: string }[]).map(({ name }) => name).sort()).toEqual(["create_memo", "edit_memo", "get_memos", "list_tags", "memo_access_info", "search_memos"]);
    expect(await tool(key, "search_memos", { query: "launch" })).toContain("plan the launch #work");
    expect(await tool(key, "edit_memo", { id: "m", append: "next week" })).toContain("plan the launch #work\nnext week");
    expect(await tool(key, "create_memo", { content: "from a phone" })).toContain("Added memo");
    expect(await tool(key, "search_memos")).toContain("2 memos found");
    expect(await tool(key, "memo_access_info")).toContain("time zone Asia/Shanghai");
  });

  it("answers requests that arrive together, each for its own key", async () => {
    await write("m", "one memo");
    const [first, second] = [await accessKey("first"), await accessKey("second")];
    const answers = await Promise.all([first, second, first, second].map((key) => tool(key, "search_memos")));
    for (const answer of answers) expect(answer).toContain("1 memo found");
    expect((await rpc(formatAccessKey({ url: ORIGIN, id: "first", secret: randomBytes(32) }), "tools/list")).status).toBe(401);
  });

  it("signs in through the page, with the site's own secret sealing the code", async () => {
    const ask = async (path: string, init?: RequestInit) => remoteMcp(context(new Request(`${ORIGIN}${path}`, init as RequestInit<RequestInitCfProperties>)));
    const key = await accessKey();
    const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
    const { client_id } = (await (await ask("/api/mcp/register", { method: "POST", body: JSON.stringify({ client_name: "ChatGPT", redirect_uris: [redirect] }) })).json()) as { client_id: string };
    const verifier = "v".repeat(64);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    const challenge = btoa(String.fromCharCode(...digest)).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");
    const query = new URLSearchParams({ response_type: "code", client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "s" });
    const page = await (await ask(`/api/mcp/authorize?${query}`, { method: "POST", headers: { Origin: ORIGIN }, body: new URLSearchParams({ key }).toString() })).text();
    const next = new URL(/content="0;url=([^"]+)"/.exec(page)![1].replaceAll("&#38;", "&"));
    const token = (code: string) => ask("/api/mcp/token", { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id, code, code_verifier: verifier }).toString() });
    expect(await (await token(next.searchParams.get("code")!)).json()).toMatchObject({ access_token: key });
    const other = await remoteMcp({
      ...context(new Request(`${ORIGIN}/api/mcp/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id, code: next.searchParams.get("code")!, code_verifier: verifier }).toString() })),
      env: { ...appEnv, SESSION_SECRET: "another site's secret" }
    });
    expect(other.status).toBe(400);
  });
});
