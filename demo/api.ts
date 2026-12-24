/**
 * The real Pages Functions in functions/, routed as Pages routes them, over
 * a D1 shim. The demo's service worker answers with them, and so do the
 * tests that run the app, the server and the MCP server together.
 */
import { onRequest as middleware } from "../functions/_middleware";
import { configuredAuthState, createSessionCookie } from "../functions/api/_utils/auth";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";
import * as accessKey from "../functions/api/access/[id]";
import * as accessShares from "../functions/api/access/[id]/shares";
import * as accessKeys from "../functions/api/access/index";
import * as agentImage from "../functions/api/agent/images/[id]";
import * as agentMemo from "../functions/api/agent/memos/[id]";
import * as agentFetch from "../functions/api/agent/memos/fetch";
import * as agentMemos from "../functions/api/agent/memos/index";
import * as agentSession from "../functions/api/agent/session";
import * as changePassword from "../functions/api/auth/change-password";
import * as login from "../functions/api/auth/login";
import * as loginProof from "../functions/api/auth/login-proof";
import * as logout from "../functions/api/auth/logout";
import * as recover from "../functions/api/auth/recover";
import * as recoveryCode from "../functions/api/auth/recovery-code";
import * as setup from "../functions/api/auth/setup";
import * as status from "../functions/api/auth/status";
import * as verify from "../functions/api/auth/verify";
import * as bootstrap from "../functions/api/bootstrap";
import * as upgradeBackup from "../functions/api/e2ee/backup";
import * as upgradeBegin from "../functions/api/e2ee/begin";
import * as upgradeComplete from "../functions/api/e2ee/complete";
import * as upgradeImage from "../functions/api/e2ee/image/[id]";
import * as upgradeMemos from "../functions/api/e2ee/memos";
import * as upgradePending from "../functions/api/e2ee/pending";
import * as upgradeState from "../functions/api/e2ee/state";
import * as exportData from "../functions/api/export";
import * as image from "../functions/api/images/[id]";
import * as importData from "../functions/api/import";
import * as memo from "../functions/api/memos/[id]";
import * as memoBatch from "../functions/api/memos/batch";
import * as memoCreate from "../functions/api/memos/index";
import * as storage from "../functions/api/storage";
import * as sync from "../functions/api/sync";
import * as tagPin from "../functions/api/tags/pin";
import * as trash from "../functions/api/trash";

type Handler = (context: AppContext) => Promise<Response> | Response;
type Module = Partial<Record<"onRequest" | "onRequestGet" | "onRequestPost" | "onRequestPut" | "onRequestDelete", Handler>>;

// Pages' file routes, most specific first (memos/batch before memos/[id]).
const ROUTES: Array<[RegExp, Module]> = [
  [/^\/api\/access$/, accessKeys],
  [/^\/api\/access\/(?<id>[^/]+)\/shares$/, accessShares],
  [/^\/api\/access\/(?<id>[^/]+)$/, accessKey],
  [/^\/api\/agent\/images\/(?<id>[^/]+)$/, agentImage],
  [/^\/api\/agent\/memos$/, agentMemos],
  [/^\/api\/agent\/memos\/fetch$/, agentFetch],
  [/^\/api\/agent\/memos\/(?<id>[^/]+)$/, agentMemo],
  [/^\/api\/agent\/session$/, agentSession],
  [/^\/api\/auth\/change-password$/, changePassword],
  [/^\/api\/auth\/login$/, login],
  [/^\/api\/auth\/login-proof$/, loginProof],
  [/^\/api\/auth\/logout$/, logout],
  [/^\/api\/auth\/recover$/, recover],
  [/^\/api\/auth\/recovery-code$/, recoveryCode],
  [/^\/api\/auth\/setup$/, setup],
  [/^\/api\/auth\/status$/, status],
  [/^\/api\/auth\/verify$/, verify],
  [/^\/api\/bootstrap$/, bootstrap],
  [/^\/api\/e2ee\/backup$/, upgradeBackup],
  [/^\/api\/e2ee\/begin$/, upgradeBegin],
  [/^\/api\/e2ee\/complete$/, upgradeComplete],
  [/^\/api\/e2ee\/image\/(?<id>[^/]+)$/, upgradeImage],
  [/^\/api\/e2ee\/memos$/, upgradeMemos],
  [/^\/api\/e2ee\/pending$/, upgradePending],
  [/^\/api\/e2ee\/state$/, upgradeState],
  [/^\/api\/export$/, exportData],
  [/^\/api\/images\/(?<id>[^/]+)$/, image],
  [/^\/api\/import$/, importData],
  [/^\/api\/memos\/batch$/, memoBatch],
  [/^\/api\/memos$/, memoCreate],
  [/^\/api\/memos\/(?<id>[^/]+)$/, memo],
  [/^\/api\/storage$/, storage],
  [/^\/api\/sync$/, sync],
  [/^\/api\/tags\/pin$/, tagPin],
  [/^\/api\/trash$/, trash]
];

/** The handlers' own error shape (functions/api/_utils/response.ts apiError). */
export function failure(status: number, code: string, error: string): Response {
  return new Response(JSON.stringify({ code, error }), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

/** The cookie a signed-in browser would send, at the passcode generation the database holds. */
async function sessionCookie(env: AppEnv): Promise<string | null> {
  const state = await configuredAuthState(env);
  return state ? (await createSessionCookie(env, state.sessionGeneration)).split(";")[0] : null;
}

/** Answers one /api request; `signedIn` stands for the session cookie. */
export async function answer(env: AppEnv, request: Request, signedIn: boolean, waitUntil: (promise: Promise<unknown>) => void): Promise<Response> {
  const { pathname } = new URL(request.url);
  const cookie = signedIn ? await sessionCookie(env) : null;
  if (cookie) {
    // A standalone Headers may carry Cookie; a Request's own may not.
    const headers = new Headers(request.headers);
    headers.set("Cookie", cookie);
    Object.defineProperty(request, "headers", { value: headers });
  }
  const route = ROUTES.find(([pattern]) => pattern.test(pathname));
  const context = {
    request,
    env,
    params: { ...route?.[0].exec(pathname)?.groups },
    data: {},
    waitUntil,
    passThroughOnException() {},
    functionPath: pathname,
    next: async () => {
      if (!route) return failure(404, "NOT_FOUND", "Not found");
      const method = request.method.charAt(0) + request.method.slice(1).toLowerCase();
      const handler = route[1][`onRequest${method}` as keyof Module] ?? route[1].onRequest;
      if (!handler) return failure(405, "METHOD_NOT_ALLOWED", "Method not allowed");
      return handler(context);
    }
  } as unknown as AppContext;
  return middleware(context);
}
