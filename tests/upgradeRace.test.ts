// The upgrade with the app's own client code against the real handlers
// (demo/api.ts) over sql.js: two devices at once, and what is sent when.

import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import initSqlJs, { type Database } from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answer } from "../demo/api";
import { ShimDatabase } from "../demo/d1";
import type { AppEnv } from "../functions/api/_utils/types";
import { bootstrap, login, prepareRecoveryCode, recoverNotebook } from "../src/lib/api";
import { newRecoveryCode } from "../src/lib/e2ee";
import { backupBeforeUpgrade, beginUpgrade, getUpgradeState, resumeUpgrade, runUpgrade } from "../src/lib/upgrade";
import { lockVault } from "../src/lib/vault";

/** The passcode "2468", as the old version stored it. */
const OLD_HASH = "pbkdf2_sha256$100000$TVh2XScglI00FfAJLGo8hQ$JXYxwXBPyeBTRFnYTnPTNjgqCsgmJR770BqqETkAqQE";
const DATE = "2026-07-13T00:00:00.000Z";
const migrations = resolve(import.meta.dirname, "../migrations");

let sqlite: Database;
let sent: { path: string; body: string }[];
/** Runs before a request reaches the server, and may hold it up. */
let before: ((path: string, method: string) => Promise<void> | undefined) | null;
/** Loses the answer to a request the server has carried out. */
let loseAnswer: string | null;
/** Runs once, as the server prepares the first statement that matches: after its checks, before its write. */
let betweenCheckAndWrite: { sql: RegExp; run: () => void } | null;

beforeEach(async () => {
  const SQL = await initSqlJs();
  sqlite = new SQL.Database();
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(resolve(migrations, file), "utf8"));
  sqlite.run("INSERT INTO auth_state (id, password_hash, session_generation, updated_at) VALUES (1, ?, 1, ?)", [OLD_HASH, DATE]);
  const db = new ShimDatabase(sqlite, () => undefined);
  const prepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    if (betweenCheckAndWrite?.sql.test(sql)) {
      const { run } = betweenCheckAndWrite;
      betweenCheckAndWrite = null;
      run();
    }
    return prepare(sql);
  };
  const env = { DB: db as unknown as D1Database, SESSION_SECRET: "test-secret-test-secret-test-secret" } as AppEnv;
  sent = [];
  before = null;
  loseAnswer = null;
  betweenCheckAndWrite = null;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init as RequestInit);
    const path = new URL(request.url).pathname;
    sent.push({ path, body: String(init?.body ?? "") });
    await before?.(path, request.method);
    const response = await answer(env, request, true, () => undefined);
    if (path !== loseAnswer) return response;
    loseAnswer = null;
    throw new TypeError("Failed to fetch");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  lockVault();
  sqlite.close();
});

function oldMemos(count: number): void {
  for (let index = 0; index < count; index += 1) {
    sqlite.run("INSERT INTO memos (id, content, content_format, created_at, updated_at, seq) VALUES (?, ?, 'plain', ?, ?, ?)", [`m${index}`, `text ${index}`, DATE, DATE, index + 1]);
  }
  sqlite.run("UPDATE sync_counter SET n = ?", [count]);
}

const oldImage = (memoId: string) =>
  sqlite.run("INSERT INTO memo_images (id, memo_id, mime, width, height, bytes, data_base64, created_at) VALUES (?, ?, 'image/png', 1, 1, 3, 'AQID', ?)", [`i-${memoId}`, memoId, DATE]);

/** Holds the first request to `path` until `release`; `reached` resolves once it is held. */
function holdFirst(path: string) {
  let release!: () => void;
  let arrive!: () => void;
  const gate = new Promise<void>((go) => (release = go));
  const reached = new Promise<void>((go) => (arrive = go));
  let held = false;
  before = (at) => {
    if (at !== path || held) return undefined;
    held = true;
    arrive();
    return gate;
  };
  return { reached, release };
}

const texts = async () => (await bootstrap()).memos.map((memo) => (memo.unreadable ? "UNREADABLE" : memo.content)).sort();

describe("two devices starting the upgrade at once", () => {
  it("never seals a memo with keys that were replaced", async () => {
    oldMemos(5);
    oldImage("m1");
    const hold = holdFirst("/api/e2ee/memos");
    const first = await beginUpgrade("2468", "Passcode-of-A", newRecoveryCode());
    const running = runUpgrade(first);
    await hold.reached;
    // Nothing is sealed yet, so the second device may begin with keys of its own.
    const code = newRecoveryCode();
    const second = await beginUpgrade("2468", "Passcode-of-B", code);
    hold.release();
    await expect(running).rejects.toMatchObject({ code: "E2EE_REPLACED" });
    expect((await getUpgradeState()).sealed).toEqual({ memos: 0, images: 0 });

    await runUpgrade(second);
    lockVault();
    await expect(login("Passcode-of-A")).rejects.toMatchObject({ code: "INVALID_LOGIN" });
    await login("Passcode-of-B");
    expect(await texts()).toEqual(["text 0", "text 1", "text 2", "text 3", "text 4"]);
    await recoverNotebook(code, "Passcode-of-C");
    expect(await texts()).toHaveLength(5);
  }, 60_000);

  it("holds for images, and for a notebook with nothing in it", async () => {
    oldMemos(1);
    oldImage("m0");
    const hold = holdFirst("/api/e2ee/image/i-m0");
    const first = await beginUpgrade("2468", "Passcode-of-A", newRecoveryCode());
    const images = runUpgrade(first);
    await hold.reached;
    sqlite.run("DELETE FROM memos");
    sqlite.run("DELETE FROM memo_images");
    const second = await beginUpgrade("2468", "Passcode-of-B", newRecoveryCode());
    hold.release();
    await expect(images).rejects.toMatchObject({ code: "E2EE_REPLACED" });
    await expect(runUpgrade(first)).rejects.toMatchObject({ code: "E2EE_REPLACED" });
    await runUpgrade(second);
    lockVault();
    await expect(login("Passcode-of-B")).resolves.toEqual({ mode: "active" });
  }, 60_000);

  it.each([
    ["memos", /^\s*UPDATE memos SET content/],
    ["images", /^\s*UPDATE memo_images/],
    ["the last step", /^\s*UPDATE e2ee_state SET status = 'active'/]
  ])("writes nothing when the keys change between the server's check and its write (%s)", async (step, sql) => {
    if (step !== "the last step") oldMemos(1);
    if (step === "images") oldImage("m0");
    const job = await beginUpgrade("2468", "Passcode-of-A", newRecoveryCode());
    betweenCheckAndWrite = { sql, run: () => sqlite.run("UPDATE e2ee_state SET sealed_inbox = 'theirs'") };
    await expect(runUpgrade(job)).rejects.toBeInstanceOf(Error);
    expect(betweenCheckAndWrite).toBeNull();
    expect(await getUpgradeState()).toMatchObject({ mode: "migrating", sealed: { memos: step === "images" ? 1 : 0, images: 0 } });
  });

  it("lets both work on it when they hold the same keys", async () => {
    oldMemos(5);
    const first = await beginUpgrade("2468", "Passcode-of-A", newRecoveryCode());
    const again = await resumeUpgrade((await getUpgradeState()).keys!, "Passcode-of-A");
    await Promise.allSettled([runUpgrade(first), runUpgrade(again)]);
    lockVault();
    await login("Passcode-of-A");
    expect(await texts()).toHaveLength(5);
  }, 60_000);
});

describe("signing in while the upgrade is under way", () => {
  it("proves the new passcode without sending it, and sends only one said to be the old one", async () => {
    oldMemos(1);
    await beginUpgrade("2468", "Brand-New-Passcode", newRecoveryCode());
    sent = [];
    await expect(login("Brand-New-Passcode")).resolves.toEqual({ mode: "migrating" });
    await expect(login("Mistyped-Passcode")).rejects.toMatchObject({ code: "INVALID_LOGIN" });
    await expect(login("2468")).rejects.toMatchObject({ code: "INVALID_LOGIN" });
    expect(JSON.stringify(sent)).not.toMatch(/Passcode|2468/);
    await expect(login("2468", "previous")).resolves.toMatchObject({ mode: "migrating" });
    expect(sent.filter(({ path }) => path === "/api/auth/login-proof")).toHaveLength(3);
    expect(sent.filter(({ path }) => path === "/api/auth/login")).toHaveLength(1);
  }, 60_000);

  it("can resume after a 32-character hex passcode signed in, even though it also looks like a recovery code", async () => {
    oldMemos(1);
    const passcode = "abCD1234".repeat(4);
    const job = await beginUpgrade("2468", passcode, newRecoveryCode());
    before = (path) => (path === "/api/e2ee/complete" ? Promise.reject(new TypeError("offline")) : undefined);
    await expect(runUpgrade(job)).rejects.toMatchObject({ status: 0 });
    before = null;
    await expect(login(passcode)).resolves.toEqual({ mode: "migrating" });
    const state = await getUpgradeState();
    expect(state.sealed.memos).toBe(1);
    await runUpgrade(await resumeUpgrade(state.keys!, passcode));
    expect(await texts()).toEqual(["text 0"]);
  }, 60_000);

  it.each([{ mode: "active", kdf: null }, { mode: "legacy", kdf: {} }, { needsSetup: false }])(
    "never sends a passcode on ambiguous status %j",
    async (status) => {
      const fetch = vi.fn(async () => Response.json(status));
      vi.stubGlobal("fetch", fetch);
      await expect(login("My-New-Passcode")).rejects.toMatchObject({ code: "CLIENT_OUTDATED" });
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  );
});

describe("pinned tags during an upgrade", () => {
  it("resumes after staging a page, keeps the old pins until the last step and finishes a set over 1 MB", async () => {
    oldMemos(1);
    const paths = Array.from({ length: 3_500 }, (_, i) => "abc".repeat(40) + i);
    const insert = sqlite.prepare("INSERT INTO tag_meta (path, pinned_at, updated_at, seq) VALUES (?, ?, ?, 1)");
    for (const path of paths) insert.run([path, DATE, DATE]);
    insert.free();
    const job = await beginUpgrade("2468", "Brand-New-Passcode", newRecoveryCode());
    let pages = 0;
    before = (path) => {
      if (path === "/api/e2ee/complete" && ++pages === 2) return Promise.reject(new Error("closed tab"));
      return undefined;
    };
    await expect(runUpgrade(job)).rejects.toThrow("closed tab");
    expect((await getUpgradeState()).mode).toBe("migrating");
    expect(sqlite.exec("SELECT count(*) FROM tag_meta WHERE sealed_path IS NULL")[0].values[0][0]).toBe(paths.length);
    expect(sqlite.exec("SELECT count(*) FROM app_settings WHERE key GLOB 'e2ee-tags:*'")[0].values[0][0]).toBe(1);

    before = null;
    sent = [];
    await runUpgrade(await resumeUpgrade((await getUpgradeState()).keys!, "Brand-New-Passcode"));
    const sizes = sent.filter(({ path }) => path === "/api/e2ee/complete").map(({ body }) => body.length);
    expect(Math.max(...sizes)).toBeLessThan(1_000_000);
    expect(sizes.reduce((sum, n) => sum + n, 0)).toBeGreaterThan(1_000_000);
    expect(sqlite.exec("SELECT count(*) FROM app_settings WHERE key GLOB 'e2ee-tags:*'")[0].values[0][0]).toBe(0);
    expect((await bootstrap()).tags.map(({ path }) => path).sort()).toEqual(paths.sort());
  }, 60_000);
});

describe("the readable backup", () => {
  it("is refused once another device has begun to encrypt", async () => {
    oldMemos(3);
    oldImage("m0");
    await expect(backupBeforeUpgrade()).resolves.toBeInstanceOf(Blob);

    const job = await beginUpgrade("2468", "Passcode-of-A", newRecoveryCode());
    // The other device gets everything done between this one's memos and its image.
    const hold = holdFirst("/api/e2ee/image/i-m0");
    const saving = backupBeforeUpgrade();
    await hold.reached;
    before = (path) => (path === "/api/e2ee/complete" ? Promise.reject(new TypeError("offline")) : undefined);
    await runUpgrade(job).catch(() => undefined);
    hold.release();
    await expect(saving).rejects.toMatchObject({ code: "BACKUP_INCOMPLETE" });
    // Nor does a new one pass off what is left as everything.
    await expect(backupBeforeUpgrade()).rejects.toMatchObject({ code: "BACKUP_INCOMPLETE" });
  }, 60_000);
});

describe("a new recovery code", () => {
  it("takes over when it is told to, and telling it again after a lost answer is safe", async () => {
    const old = newRecoveryCode();
    oldMemos(1);
    await runUpgrade(await beginUpgrade("2468", "Passcode-of-A", old));
    const next = await prepareRecoveryCode("Passcode-of-A");
    await expect(recoverNotebook(next.code)).rejects.toMatchObject({ code: "RECOVERY_CODE_WRONG" });
    await recoverNotebook(old);

    loseAnswer = "/api/auth/recovery-code";
    await expect(next.activate()).rejects.toMatchObject({ status: 0 });
    await next.activate();
    await recoverNotebook(next.code);
    await expect(recoverNotebook(old)).rejects.toMatchObject({ code: "RECOVERY_CODE_WRONG" });
  }, 60_000);
});
