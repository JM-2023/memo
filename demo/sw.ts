/// <reference lib="webworker" />
/**
 * The public demo's backend: the real Pages Functions in functions/, run
 * inside this service worker against an in-browser SQLite database (sql.js
 * behind a D1 shim). Every visitor gets a private notebook, seeded from
 * docs/demo/notebook.json and kept in IndexedDB; nothing they write ever
 * leaves their browser, so the public site holds no visitor content at all.
 * A notebook an earlier demo left behind (never encrypted) is replaced.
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
import type { AppEnv } from "../functions/api/_utils/types";
import { importDataInChunks, setupPassword } from "../src/lib/api";
import { readBackupItems } from "../src/lib/backupFile";
import { newRecoveryCode } from "../src/lib/e2ee";
import { answer, failure } from "./api";
import { ShimDatabase } from "./d1";
import { DEMO_PASSCODE, DEMO_RESET_PATH } from "./shared";
import m0001 from "../migrations/0001_initial.sql";
import m0002 from "../migrations/0002_sync_trash.sql";
import m0003 from "../migrations/0003_tag_meta.sql";
import m0004 from "../migrations/0004_sync_integrity.sql";
import m0005 from "../migrations/0005_auth_state.sql";
import m0006 from "../migrations/0006_image_thumbs.sql";
import m0007 from "../migrations/0007_bootstrap_created_order.sql";
import m0008 from "../migrations/0008_end_to_end_encryption.sql";
import m0009 from "../migrations/0009_binary_images.sql";

declare const self: ServiceWorkerGlobalScope;
/** Set by scripts/build-demo.mjs: the hashed URL of sql.js's WebAssembly. */
declare const SQL_WASM_URL: string;

const MIGRATIONS = [m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009];
/** The schema of a notebook saved before the demo wrote its version down. */
const UNVERSIONED_SCHEMA = 8;

// ---------------------------------------------------------------------------
// Persistence: one IndexedDB record holds the database file and whether the
// visitor is signed in.

interface Saved {
  file: Uint8Array;
  signedIn: boolean;
  secret: string;
}

const STORE = "sandbox";
const KEY = "encrypted-notebook";
/** Where the demo kept its notebook before it was encrypted. */
const OLD_KEY = "notebook";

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
    tx.objectStore(STORE).delete(OLD_KEY);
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

/** Bring the schema up to date; the database file remembers in user_version how far it got. */
function migrate(sqlite: Database, from: number): void {
  for (const migration of MIGRATIONS.slice(from)) sqlite.exec(migration);
  sqlite.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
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

/** One request's answer, with what the handlers' cookie would have done to the session. */
async function respond(box: Sandbox, request: Request, waitUntil: (promise: Promise<unknown>) => void): Promise<Response> {
  const { pathname } = new URL(request.url);
  const response = await answer(box.env, request, box.signedIn, waitUntil);
  if (response.ok) {
    const before = box.signedIn;
    if (pathname === "/api/auth/login" || pathname === "/api/auth/login-proof" || pathname === "/api/auth/setup") box.signedIn = true;
    if (pathname === "/api/auth/logout") box.signedIn = false;
    if (box.signedIn !== before) dirty = true;
  }
  return response;
}

/**
 * A new notebook, made as the app makes one: its own client code sets the
 * passcode and imports the demo's memos, encrypting both, with the requests
 * answered right here. That also leaves the visitor's browser holding the
 * notebook's key (src/lib/vault.ts), so the page opens it without a passcode.
 */
async function seed(SQL: SqlJsStatic): Promise<Sandbox> {
  const box = open(SQL, null, randomSecret(), false);
  migrate(box.sqlite, 0);
  const outside = self.fetch;
  // A host name that may set a passcode in the app (functions/api/auth/setup.ts).
  self.fetch = (input, init) => respond(box, new Request(new URL(String(input), "http://localhost"), init), () => undefined);
  try {
    await setupPassword(DEMO_PASSCODE, newRecoveryCode());
    await importDataInChunks(readBackupItems(new Blob([JSON.stringify(shiftedNotebook())])));
  } finally {
    self.fetch = outside;
  }
  await persist(box);
  return box;
}

async function load(): Promise<Sandbox> {
  const SQL = await loadSqlJs();
  const saved = await readSaved().catch(() => null);
  if (!saved?.file || !saved.secret) return seed(SQL);
  const box = open(SQL, saved.file, saved.secret, saved.signedIn);
  const schema = Number(box.sqlite.exec("PRAGMA user_version")[0].values[0][0]) || UNVERSIONED_SCHEMA;
  if (schema < MIGRATIONS.length) {
    migrate(box.sqlite, schema);
    await persist(box);
  }
  return box;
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

async function handle(event: FetchEvent, url: URL): Promise<Response> {
  if (url.pathname === DEMO_RESET_PATH && event.request.method === "POST") {
    const SQL = await loadSqlJs();
    sandbox = seed(SQL);
    await sandbox;
    return new Response(null, { status: 204 });
  }
  const box = await ready();
  const waits: Promise<unknown>[] = [];
  const response = await respond(box, event.request, (promise) => waits.push(promise.catch(() => undefined)));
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
