/// <reference lib="webworker" />
/**
 * The public demo's backend: the real Pages Functions in functions/, run
 * inside this service worker against an in-browser SQLite database (sql.js
 * behind a D1 shim). Every visitor gets a private notebook, seeded from
 * docs/demo/notebook.json and kept in IndexedDB; nothing they write ever
 * leaves their browser, so the public site holds no visitor content at all.
 *
 * Sessions: a browser drops Set-Cookie from responses a worker builds, so the
 * worker cannot keep the handlers' cookie. It keeps "signed in" itself and
 * mints the cookie with the app's own createSessionCookie for every request,
 * at the passcode generation the database holds — log out, a passcode change
 * and log in behave as they do on a real deployment.
 */
import type { Database, SqlJsStatic } from "sql.js";
import initSqlJs from "sql.js/dist/sql-wasm-browser.js";
import notebook from "../docs/demo/notebook.json";
import { onRequest as middleware } from "../functions/_middleware";
import { configuredAuthState, createSessionCookie, hashPassword } from "../functions/api/_utils/auth";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";
import * as changePassword from "../functions/api/auth/change-password";
import * as login from "../functions/api/auth/login";
import * as logout from "../functions/api/auth/logout";
import * as setup from "../functions/api/auth/setup";
import * as status from "../functions/api/auth/status";
import * as verify from "../functions/api/auth/verify";
import * as bootstrap from "../functions/api/bootstrap";
import * as exportData from "../functions/api/export";
import * as image from "../functions/api/images/[id]";
import * as importData from "../functions/api/import";
import * as memo from "../functions/api/memos/[id]";
import * as memoBatch from "../functions/api/memos/batch";
import * as memoCreate from "../functions/api/memos/index";
import * as storage from "../functions/api/storage";
import * as sync from "../functions/api/sync";
import * as tagPin from "../functions/api/tags/pin";
import * as tagRemove from "../functions/api/tags/remove";
import * as tagRename from "../functions/api/tags/rename";
import * as trash from "../functions/api/trash";
import { ShimDatabase } from "./d1";
import { DEMO_PASSCODE, DEMO_RESET_PATH } from "./shared";
import m0001 from "../migrations/0001_initial.sql";
import m0002 from "../migrations/0002_sync_trash.sql";
import m0003 from "../migrations/0003_tag_meta.sql";
import m0004 from "../migrations/0004_sync_integrity.sql";
import m0005 from "../migrations/0005_auth_state.sql";
import m0006 from "../migrations/0006_image_thumbs.sql";
import m0007 from "../migrations/0007_bootstrap_created_order.sql";

declare const self: ServiceWorkerGlobalScope;
/** Set by scripts/build-demo.mjs: the hashed URL of sql.js's WebAssembly. */
declare const SQL_WASM_URL: string;

const MIGRATIONS = [m0001, m0002, m0003, m0004, m0005, m0006, m0007];

type Handler = (context: AppContext) => Promise<Response> | Response;
type Module = Partial<Record<"onRequest" | "onRequestGet" | "onRequestPost" | "onRequestPut" | "onRequestDelete", Handler>>;

// Pages' file routes, most specific first (memos/batch before memos/[id]).
const ROUTES: Array<[RegExp, Module]> = [
  [/^\/api\/auth\/change-password$/, changePassword],
  [/^\/api\/auth\/login$/, login],
  [/^\/api\/auth\/logout$/, logout],
  [/^\/api\/auth\/setup$/, setup],
  [/^\/api\/auth\/status$/, status],
  [/^\/api\/auth\/verify$/, verify],
  [/^\/api\/bootstrap$/, bootstrap],
  [/^\/api\/export$/, exportData],
  [/^\/api\/images\/(?<id>[^/]+)$/, image],
  [/^\/api\/import$/, importData],
  [/^\/api\/memos\/batch$/, memoBatch],
  [/^\/api\/memos$/, memoCreate],
  [/^\/api\/memos\/(?<id>[^/]+)$/, memo],
  [/^\/api\/storage$/, storage],
  [/^\/api\/sync$/, sync],
  [/^\/api\/tags\/pin$/, tagPin],
  [/^\/api\/tags\/remove$/, tagRemove],
  [/^\/api\/tags\/rename$/, tagRename],
  [/^\/api\/trash$/, trash]
];

// ---------------------------------------------------------------------------
// Persistence: one IndexedDB record holds the database file and whether the
// visitor is signed in.

interface Saved {
  file: Uint8Array;
  signedIn: boolean;
  secret: string;
}

const STORE = "sandbox";
const KEY = "notebook";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("memo-demo", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function readSaved(): Promise<Saved | null> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const get = db.transaction(STORE).objectStore(STORE).get(KEY);
    get.onsuccess = () => resolve((get.result as Saved | undefined) ?? null);
    get.onerror = () => reject(get.error);
  });
}

async function writeSaved(saved: Saved): Promise<void> {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(saved, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------------------
// The sandbox

interface Sandbox {
  sqlite: Database;
  env: AppEnv;
  signedIn: boolean;
}

let sqlJs: Promise<SqlJsStatic> | null = null;
let sandbox: Promise<Sandbox> | null = null;
let saving: Promise<void> = Promise.resolve();
let dirty = false;

function loadSqlJs(): Promise<SqlJsStatic> {
  sqlJs ??= initSqlJs({ locateFile: () => SQL_WASM_URL });
  return sqlJs;
}

function randomSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function persist(box: Sandbox): Promise<void> {
  dirty = false;
  // export() reopens the database, which resets per-connection pragmas.
  const file = box.sqlite.export();
  saving = saving.then(() => writeSaved({ file, signedIn: box.signedIn, secret: box.env.SESSION_SECRET ?? "" })).catch(() => undefined);
  return saving;
}

function open(SQL: SqlJsStatic, file: Uint8Array | null, secret: string, signedIn: boolean): Sandbox {
  const sqlite = new SQL.Database(file ?? undefined);
  const box: Sandbox = { sqlite, signedIn, env: {} as AppEnv };
  box.env = {
    DB: new ShimDatabase(sqlite, () => {
      dirty = true;
    }) as unknown as D1Database,
    SESSION_SECRET: secret
  };
  return box;
}

/** The demo notebook, moved forward so its last day is today and its weeks lead up to now. */
function shiftedNotebook(): typeof notebook {
  const stamps = notebook.memos.map((entry) => Date.parse(entry.createdAt)).filter(Number.isFinite);
  const last = Math.max(...stamps);
  const day = 86_400_000;
  const shift = Math.max(0, Math.floor((Date.now() - last) / day)) * day;
  const move = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? new Date(Date.parse(value) + shift).toISOString() : value);
  const moveDates = <T extends Record<string, unknown>>(record: T): T =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [key, key.endsWith("At") ? move(value) : value])) as T;
  return { ...notebook, memos: notebook.memos.map(moveDates), tags: (notebook.tags ?? []).map(moveDates) } as typeof notebook;
}

function context(box: Sandbox, request: Request, params: Record<string, string>, waitUntil: (promise: Promise<unknown>) => void): AppContext {
  return {
    request,
    env: box.env,
    params,
    data: {},
    waitUntil,
    passThroughOnException() {},
    functionPath: new URL(request.url).pathname,
    next: async () => new Response(null, { status: 404 })
  } as unknown as AppContext;
}

async function sessionCookie(box: Sandbox): Promise<string | null> {
  if (!box.signedIn) return null;
  const state = await configuredAuthState(box.env);
  if (!state) return null;
  const setCookie = await createSessionCookie(box.env, state.sessionGeneration);
  return setCookie.split(";")[0];
}

/** The request as the handlers expect it, with the session cookie a browser would have sent. */
async function withSession(box: Sandbox, request: Request): Promise<Request> {
  const cookie = await sessionCookie(box);
  if (!cookie) return request;
  // A standalone Headers may carry Cookie; a Request's own may not.
  const headers = new Headers(request.headers);
  headers.set("Cookie", cookie);
  Object.defineProperty(request, "headers", { value: headers });
  return request;
}

async function seed(SQL: SqlJsStatic): Promise<Sandbox> {
  const box = open(SQL, null, randomSecret(), true);
  for (const migration of MIGRATIONS) box.sqlite.exec(migration);
  // The passcode row is seeded from APP_PASSWORD_HASH on its first read.
  box.env.APP_PASSWORD_HASH = await hashPassword(DEMO_PASSCODE);
  await configuredAuthState(box.env);
  delete box.env.APP_PASSWORD_HASH;
  const request = await withSession(
    box,
    new Request(new URL("/api/import", self.location.origin), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(shiftedNotebook())
    })
  );
  const response = await importData.onRequestPost(context(box, request, {}, () => undefined));
  if (!response.ok) throw new Error(`The demo notebook did not import (${response.status})`);
  await persist(box);
  return box;
}

async function load(): Promise<Sandbox> {
  const SQL = await loadSqlJs();
  const saved = await readSaved().catch(() => null);
  if (saved?.file && saved.secret) return open(SQL, saved.file, saved.secret, saved.signedIn);
  return seed(SQL);
}

function ready(): Promise<Sandbox> {
  sandbox ??= load().catch((error) => {
    sandbox = null;
    throw error;
  });
  return sandbox;
}

// ---------------------------------------------------------------------------
// Requests

/** The handlers' own error shape (functions/api/_utils/response.ts apiError). */
function failure(status: number, code: string, error: string): Response {
  return new Response(JSON.stringify({ code, error }), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function handle(event: FetchEvent, url: URL): Promise<Response> {
  if (url.pathname === DEMO_RESET_PATH && event.request.method === "POST") {
    const SQL = await loadSqlJs();
    sandbox = seed(SQL);
    await sandbox;
    return new Response(null, { status: 204 });
  }
  const box = await ready();
  const route = ROUTES.find(([pattern]) => pattern.test(url.pathname));
  const params = (route ? url.pathname.match(route[0])?.groups : undefined) ?? {};
  const request = await withSession(box, event.request);
  const waits: Promise<unknown>[] = [];
  const ctx = context(box, request, { ...params }, (promise) => waits.push(promise.catch(() => undefined)));
  ctx.next = async () => {
    if (!route) return failure(404, "NOT_FOUND", "Not found");
    const module = route[1];
    const method = request.method.charAt(0) + request.method.slice(1).toLowerCase();
    const handler = module[`onRequest${method}` as keyof Module] ?? module.onRequest;
    if (!handler) return failure(405, "METHOD_NOT_ALLOWED", "Method not allowed");
    return handler(ctx);
  };
  const response = await middleware(ctx);

  // What the handlers' cookie would have done.
  if (response.ok) {
    if (url.pathname === "/api/auth/login") box.signedIn = true;
    if (url.pathname === "/api/auth/logout") box.signedIn = false;
  }
  if (response.ok && (url.pathname === "/api/auth/login" || url.pathname === "/api/auth/logout")) dirty = true;
  event.waitUntil(Promise.all(waits).then(() => (dirty ? persist(box) : saving)));
  return response;
}

self.addEventListener("install", (event) => {
  // Seeds (or opens) the notebook before the first page asks for it.
  event.waitUntil(ready().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  // A hard reload leaves its page uncontrolled; the page asks to be claimed.
  if (event.data === "claim") event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith("/api/")) return;
  event.respondWith(
    handle(event, url).catch((error) => {
      console.error("Demo sandbox error", error);
      return failure(500, "INTERNAL_ERROR", "The demo sandbox hit an error. Reset the demo to start over.");
    })
  );
});
