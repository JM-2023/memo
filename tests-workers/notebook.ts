import { env } from "cloudflare:workers";
import { claimNotebook, createSessionCookie, hashProof } from "../functions/api/_utils/auth";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";
import {
  createNotebook,
  keysFromRecoveryCode,
  memoKeyOf,
  newRecoveryCode,
  openMemoText,
  openNotebook,
  sealImage,
  sealImageMeta,
  sealMemoText,
  toBase64,
  toBase64Url,
  randomBytes,
  wrapNotebookKey,
  type NotebookKeys,
  type UnlockKeys
} from "../src/lib/e2ee";
import type { KdfParams, NotebookSetup, PasscodeRecord } from "../src/lib/sealed";

export const appEnv: AppEnv = env;
export const ORIGIN = "https://memo.example";

/**
 * workerd refuses to compile WebAssembly at run time, so Argon2id (tested in
 * tests/e2ee.test.ts) cannot run here. The server never sees the difference:
 * these are the same two values a passcode would give.
 */
export function passcodeStandIn(): Promise<UnlockKeys> {
  return keysFromRecoveryCode(newRecoveryCode());
}

export function testKdf(): KdfParams {
  return { alg: "argon2id", salt: toBase64(randomBytes(16)), m: 19_456, t: 2, p: 1 };
}

export async function passcodeRecord(notebookKey: Uint8Array<ArrayBuffer>): Promise<PasscodeRecord & { unlock: UnlockKeys }> {
  const unlock = await passcodeStandIn();
  return { kdf: testKdf(), proof: unlock.proof, wrappedKey: await wrapNotebookKey(unlock.wrap, "passcode", notebookKey), unlock };
}

export interface TestNotebook {
  setup: NotebookSetup;
  keys: NotebookKeys;
  notebookKey: Uint8Array<ArrayBuffer>;
  recoveryCode: string;
  passcode: UnlockKeys;
}

export async function newNotebook(): Promise<TestNotebook> {
  const { notebookKey, inboxPublic, sealedInbox } = await createNotebook();
  const { unlock, ...record } = await passcodeRecord(notebookKey);
  const recoveryCode = newRecoveryCode();
  const recovery = await keysFromRecoveryCode(recoveryCode);
  return {
    setup: {
      ...record,
      recoveryProof: recovery.proof,
      recoveryWrappedKey: await wrapNotebookKey(recovery.wrap, "recovery", notebookKey),
      inboxPublic,
      sealedInbox
    },
    keys: await openNotebook(notebookKey, sealedInbox),
    notebookKey,
    recoveryCode,
    passcode: unlock
  };
}

/** Everything a test could have left behind, except the schema. */
export async function clearDatabase(): Promise<void> {
  await env.DB.batch(
    [
      "memo_images",
      "memos",
      "tombstones",
      "tag_meta",
      "access_shares",
      "access_keys",
      "e2ee_state",
      "auth_state",
      "app_settings",
      "tag_operation_lock"
    ].map((table) => env.DB.prepare(`DELETE FROM ${table}`))
  );
}

/** An encrypted notebook with a signed-in device: its cookie, ready to send. */
export async function signedInNotebook(): Promise<TestNotebook & { cookie: string }> {
  const notebook = await newNotebook();
  const claimed = await claimNotebook(appEnv, {
    ...notebook.setup,
    authHash: await hashProof(notebook.setup.proof),
    recoveryHash: await hashProof(notebook.setup.recoveryProof)
  });
  if (!claimed) throw new Error("Test authentication state was not created");
  return { ...notebook, cookie: cookieHeader(await createSessionCookie(appEnv, claimed.sessionGeneration)) };
}

export function cookieHeader(setCookie: string): string {
  return setCookie.split(";", 1)[0];
}

/** `after` collects what the handler leaves for after its answer. */
export function context(
  request: Request,
  params: Record<string, string> = {},
  bindings: AppEnv = appEnv,
  after: Promise<unknown>[] = []
): AppContext {
  return {
    request,
    env: bindings,
    functionPath: new URL(request.url).pathname,
    params,
    data: {},
    waitUntil(promise: Promise<unknown>) {
      after.push(promise);
    },
    passThroughOnException() {},
    async next() {
      return new Response(null, { status: 404 });
    }
  } as AppContext;
}

export interface CallOptions {
  method?: string;
  cookie?: string;
  bearer?: string;
  body?: unknown;
  params?: Record<string, string>;
  origin?: string;
  after?: Promise<unknown>[];
}

/** Run one handler as a browser (cookie, same origin) or an assistant (bearer) would call it. */
export function call(handler: (context: AppContext) => Promise<Response>, path: string, options: CallOptions = {}): Promise<Response> {
  const { method = options.body === undefined ? "GET" : "POST", cookie, bearer, body, params, origin = ORIGIN, after } = options;
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (method !== "GET" && !bearer) headers.Origin = origin;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const request = new Request(`${origin}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return handler(context(request, params, appEnv, after));
}

export async function sealText(keys: NotebookKeys, memoId: string, text: string, sealedKey?: string | null): Promise<string> {
  return sealMemoText(await memoKeyOf(keys, memoId, sealedKey), memoId, text);
}

export async function openText(keys: NotebookKeys, memo: { id: string; content: string; sealedKey?: string | null }): Promise<string> {
  return openMemoText(await memoKeyOf(keys, memo.id, memo.sealedKey), memo.id, memo.content);
}

/** Sealed-looking text of a given length, where a test only cares about the size. */
export function fakeSealed(chars = 45): string {
  return `e2e1:${"A".repeat(Math.max(40, Math.ceil((chars - 5) / 4) * 4))}`;
}

export async function sealedImage(keys: NotebookKeys, memoId: string, id: string, bytes: number[], thumb?: number[]) {
  const key = await memoKeyOf(keys, memoId);
  return {
    id,
    data: await sealImage(key, id, "full", "image/png", new Uint8Array(bytes)),
    meta: await sealImageMeta(key, id, { mime: "image/png", width: 1, height: 1, bytes: bytes.length }),
    ...(thumb ? { thumb: await sealImage(key, id, "thumb", "image/webp", new Uint8Array(thumb)) } : {})
  };
}

/** Put an uploaded image's row back into the form releases before binary columns wrote. */
export async function storeAsBase64(image: { id: string; data: string; thumb?: string }): Promise<void> {
  await env.DB
    .prepare("UPDATE memo_images SET data_base64 = ?, thumb_base64 = ?, data = NULL, thumb = NULL WHERE id = ?")
    .bind(image.data, image.thumb ?? null, image.id)
    .run();
}

export async function syncCounter(): Promise<number> {
  return (await env.DB.prepare("SELECT n FROM sync_counter WHERE id = 1").first<{ n: number }>())!.n;
}

export { toBase64Url };
