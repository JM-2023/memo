// MCP over HTTP, for assistants that can't start a program on the user's
// computer: Claude and ChatGPT in the browser or on a phone. The same code
// answers on the MEMO site itself (functions/api/mcp/) and on any other
// machine (`memo-mcp.mjs --http`, mcp/main.ts).
//
// Nothing here is kept. Each request brings its access key, the memos that key
// opens are read in memory, and the answer goes back. Whoever runs this can
// therefore see what the key opens, while it is being used.
//
// An app either sends the key itself (`Authorization: Bearer memokey1_…`) or,
// where it can only sign in with OAuth, sends the user to a page of ours that
// asks for the key and hands it over as the OAuth token. There is no account
// and no list of clients to store: a client id spells out its registration, and
// an authorization code is the key, sealed for a minute.

import { readRequestBody } from "@modelcontextprotocol/sdk/server/requestBody.js";
import { parseAccessKey, type AccessKeyParts } from "../src/lib/accessPolicy";
import { fromBase64Url, openText, sealText, toBase64Url } from "../src/lib/e2ee";
import { MemoError, type AgentNotebook } from "./notebook";
import { answerMessages } from "./protocol";
import { errorPage, signedInPage, signInPage, type Asking } from "./signIn";

export interface RemoteOptions {
  /** The path of the MCP endpoint. */
  path: string;
  open: (key: AccessKeyParts) => AgentNotebook;
  /** Seals authorization codes, so only the server that made one can use it. */
  codeKey: () => Promise<CryptoKey>;
}

const CODE_PURPOSE = "memo/v1/mcp/authorization-code";
const CODE_LIFE_MS = 60_000;
const MAX_FORM_BYTES = 20_000;

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/**
 * The address the outside world uses: what a request says, over HTTPS even
 * where that ends in front of this server. Only a test on one's own computer
 * goes without, so no key is ever asked for on a page that isn't encrypted.
 */
function publicOrigin({ hostname, host, origin }: URL): string {
  return LOOPBACK.includes(hostname) ? origin : `https://${host}`;
}

/** The access key as a request header brings it, with or without the word Bearer. */
function keyIn(request: Request): { text: string; key: AccessKeyParts } | null {
  const text = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const key = parseAccessKey(text);
  return key ? { text, key } : null;
}

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

/** What a form or a registration says; one too long to be either says nothing. */
async function bodyOf(request: Request): Promise<string> {
  const body = await readRequestBody(request, MAX_FORM_BYTES);
  return body.tooLarge ? "" : body.text;
}

const oauthError = (error: string, error_description: string, status = 400) => json({ error, error_description }, status);

// ---- Clients ----

interface Client {
  name: string;
  redirects: string[];
}

/** Where a key may be sent: a site over https, or a program on the user's own computer. */
export function validRedirect(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 500 || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username || url.password || url.hash) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.includes(url.hostname));
}

/** Anyone may register, so there is nothing to vouch for: the id is the registration, spelled out. */
function clientId(client: Client): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify([client.name, client.redirects])));
}

function readClientId(id: string): Client | null {
  try {
    const [name, redirects] = JSON.parse(new TextDecoder().decode(fromBase64Url(id))) as [unknown, unknown];
    return typeof name === "string" && Array.isArray(redirects) && redirects.every(validRedirect) ? { name, redirects } : null;
  } catch {
    return null;
  }
}

async function register(request: Request): Promise<Response> {
  let body: { redirect_uris?: unknown; client_name?: unknown } = {};
  try {
    body = (JSON.parse(await bodyOf(request)) as typeof body | null) ?? {};
  } catch {
    // Answered below like any other registration without addresses.
  }
  const redirects = body.redirect_uris;
  if (!Array.isArray(redirects) || redirects.length === 0 || redirects.length > 10 || !redirects.every(validRedirect)) {
    return oauthError("invalid_redirect_uri", "redirect_uris must be https addresses, or http on localhost.");
  }
  const name = typeof body.client_name === "string" ? body.client_name.trim().slice(0, 80) : "";
  return json(
    {
      client_id: clientId({ name, redirects }),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: redirects,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"]
    },
    201
  );
}

// ---- Signing in ----

interface Code {
  key: string;
  client: string;
  redirect: string;
  challenge: string;
  until: number;
}

async function sha256Url(text: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

function backTo(redirect: string, params: Record<string, string | null>): string {
  const url = new URL(redirect);
  for (const [name, value] of Object.entries(params)) if (value !== null) url.searchParams.set(name, value);
  return url.toString();
}

const ZH: Record<string, string> = {
  ACCESS_KEY_INVALID: "这个访问密钥不存在，或者已被撤销。",
  ACCESS_KEY_PAUSED: "这个访问密钥已暂停。请先在 MEMO 的“AI 访问”里恢复。",
  ACCESS_KEY_EXPIRED: "这个访问密钥已过期。可以在 MEMO 的“AI 访问”里延长。"
};

/** The page that asks for an access key, and what happens to the one it gets. */
async function authorize(request: Request, options: RemoteOptions, origin: string): Promise<Response> {
  const url = new URL(request.url);
  const query = url.searchParams;
  const zh = /^zh\b/i.test(request.headers.get("Accept-Language") ?? "");
  const id = query.get("client_id") ?? "";
  const redirect = query.get("redirect_uri") ?? "";
  const client = readClientId(id);
  // Nothing goes to an address this client never registered, not even an error.
  if (!client?.redirects.includes(redirect)) return errorPage(zh);
  const state = query.get("state");
  const challenge = query.get("code_challenge") ?? "";
  const refuse = (error: string) => backTo(redirect, { error, state, iss: origin });
  if (query.get("response_type") !== "code" || query.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) {
    return Response.redirect(refuse("invalid_request"), 302);
  }
  const asking: Asking = { zh, name: client.name, redirect, action: `${url.pathname}${url.search}`, cancel: refuse("access_denied") };
  if (request.method === "GET") return signInPage(asking);

  const from = request.headers.get("Origin");
  if (from !== null && from !== origin) return errorPage(zh);
  const form = new URLSearchParams(await bodyOf(request));
  const text = (form.get("key") ?? "").replace(/\s+/g, "");
  const key = parseAccessKey(text);
  if (!key) return signInPage(asking, zh ? "这不是完整的访问密钥。请从 MEMO 的“AI 访问”里重新复制。" : "That is not a complete access key. Copy it again from AI access in MEMO.");
  try {
    await options.open(key).session();
  } catch (cause) {
    return signInPage(asking, (zh && cause instanceof MemoError && ZH[cause.code]) || (cause instanceof Error ? cause.message : String(cause)));
  }
  const code: Code = { key: text, client: await sha256Url(id), redirect, challenge, until: Date.now() + CODE_LIFE_MS };
  const sealed = await sealText(await options.codeKey(), CODE_PURPOSE, JSON.stringify(code));
  return signedInPage(asking, backTo(redirect, { code: sealed, state, iss: origin }));
}

/**
 * The access token is the access key itself: the endpoint needs all of it to
 * open anything, and keeps nothing it could look a stand-in up in. It is also
 * the refresh token, for apps that insist on renewing. Used twice, a code gives
 * the same key to the app that proved it asked (PKCE), so uses aren't counted.
 */
async function token(request: Request, options: RemoteOptions): Promise<Response> {
  const form = new URLSearchParams(await bodyOf(request));
  const grant = (key: string) => json({ access_token: key, token_type: "Bearer", refresh_token: key });
  if (form.get("grant_type") === "refresh_token") {
    const text = form.get("refresh_token") ?? "";
    const key = parseAccessKey(text);
    if (!key) return oauthError("invalid_grant", "This is not an access key.");
    try {
      await options.open(key).session();
    } catch (cause) {
      if (cause instanceof MemoError && cause.code === "ACCESS_KEY_INVALID") return oauthError("invalid_grant", cause.message);
      // Paused or out of reach may pass: only a key that is gone ends the connection.
    }
    return grant(text);
  }
  if (form.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  let code: Code;
  try {
    code = JSON.parse(await openText(await options.codeKey(), CODE_PURPOSE, form.get("code"))) as Code;
  } catch {
    return oauthError("invalid_grant", "This authorization code is not valid.");
  }
  const redirect = form.get("redirect_uri");
  const proven = (await sha256Url(form.get("code_verifier") ?? "")) === code.challenge;
  if (code.until < Date.now() || !proven || code.client !== (await sha256Url(form.get("client_id") ?? "")) || (redirect !== null && redirect !== code.redirect)) {
    return oauthError("invalid_grant", "This authorization code is not valid.");
  }
  return grant(code.key);
}

// ---- The endpoint ----

async function serve(request: Request, options: RemoteOptions, origin: string): Promise<Response> {
  const unauthorized = (error?: string) =>
    json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Bring an access key from MEMO (Settings → AI access)." } }, 401, {
      "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${options.path}"${error ? `, error="${error}"` : ""}`
    });
  const given = keyIn(request);
  if (!given) return unauthorized(request.headers.has("Authorization") ? "invalid_token" : undefined);
  const notebook = options.open(given.key);
  const session = notebook.session();
  try {
    await session;
  } catch (cause) {
    if (cause instanceof MemoError && cause.code === "ACCESS_KEY_INVALID") return unauthorized("invalid_token");
    // Paused, expired or out of reach: the tools say so in words.
  }
  const body = await readRequestBody(request);
  if (body.tooLarge) return new Response(null, { status: 413 });
  return answerMessages(body.text, request.headers.get("MCP-Protocol-Version"), notebook, () => session);
}

/**
 * Answers the endpoint, its sign-in and the documents that describe them;
 * null for any other path.
 */
export async function answerRemote(request: Request, options: RemoteOptions): Promise<Response | null> {
  const url = new URL(request.url);
  const { pathname } = url;
  const origin = publicOrigin(url);
  const { path } = options;
  const only = (methods: string[], work: () => Promise<Response> | Response) =>
    methods.includes(request.method) ? work() : new Response(null, { status: 405, headers: { Allow: methods.join(", ") } });
  switch (pathname) {
    case path:
      // No stream to listen on and no session to end: every answer is whole.
      return only(["POST"], () => serve(request, options, origin));
    case `${path}/authorize`:
      return only(["GET", "POST"], () => authorize(request, options, origin));
    case `${path}/token`:
      return only(["POST"], () => token(request, options));
    case `${path}/register`:
      return only(["POST"], () => register(request));
    case "/.well-known/oauth-protected-resource":
    case `/.well-known/oauth-protected-resource${path}`:
      return only(["GET"], () => json({ resource: `${origin}${path}`, resource_name: "MEMO", authorization_servers: [origin], bearer_methods_supported: ["header"] }));
    case "/.well-known/oauth-authorization-server":
    case `/.well-known/oauth-authorization-server${path}`:
      return only(["GET"], () =>
        json({
          issuer: origin,
          authorization_endpoint: `${origin}${path}/authorize`,
          token_endpoint: `${origin}${path}/token`,
          registration_endpoint: `${origin}${path}/register`,
          response_types_supported: ["code"],
          grant_types_supported: ["authorization_code", "refresh_token"],
          token_endpoint_auth_methods_supported: ["none"],
          code_challenge_methods_supported: ["S256"],
          authorization_response_iss_parameter_supported: true
        })
      );
    default:
      return null;
  }
}
