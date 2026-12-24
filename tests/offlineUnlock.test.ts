// Opening the notebook without the server: the app's own sign-in code against
// the real handlers (demo/api.ts) over sql.js, then the network goes away.

import "fake-indexeddb/auto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import initSqlJs, { type Database } from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answer } from "../demo/api";
import { ShimDatabase } from "../demo/d1";
import type { AppEnv } from "../functions/api/_utils/types";
import {
  bootstrap,
  changePassword,
  createMemo,
  getAuthStatus,
  isSessionRevoked,
  login,
  recoverNotebook,
  setupPassword,
  syncSince,
  verifyPasscode
} from "../src/lib/api";
import { adoptCacheKey, derivedKeyIdentity, forgetCacheKey, invalidateSnapshot, saveSnapshot, type Snapshot } from "../src/lib/cache";
import { createNotebook, keysFromPasscode, newKdfParams, newRecoveryCode, openNotebook, passcodeRecord, randomBytes, toBase64 } from "../src/lib/e2ee";
import { clearLocalDeviceData } from "../src/lib/logoutCleanup";
import { forgetOffline, isUnreachable, offlineUnlockAvailable, rememberForOffline, unlockOffline } from "../src/lib/offlineUnlock";
import { ApiError, AuthRequiredError } from "../src/lib/request";
import { beginUpgrade, runUpgrade } from "../src/lib/upgrade";
import { forgetVault, lockVault, openedVault, openVault, readOfflineCopy, writeOfflineCopy } from "../src/lib/vault";

const PASSCODE = "Correct-Horse-7";
const NEXT = "Another-Horse-8";
const migrations = resolve(import.meta.dirname, "../migrations");

let sqlite: Database;
let env: AppEnv;
/** Paths that reached the network, and whether there is one. */
let sent: string[];
let online: boolean;
let signedIn: boolean;
let revoked: boolean;

beforeEach(async () => {
  const SQL = await initSqlJs();
  sqlite = new SQL.Database();
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(resolve(migrations, file), "utf8"));
  env = { DB: new ShimDatabase(sqlite, () => undefined) as unknown as D1Database, SESSION_SECRET: "test-secret-test-secret-test-secret" } as AppEnv;
  sent = [];
  online = true;
  signedIn = true;
  revoked = false;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    sent.push(new URL(request.url).pathname);
    if (!online) throw new TypeError("Failed to fetch");
    if (revoked) return Response.json({ code: "AUTH_REQUIRED", error: "Authentication required", params: { reason: "revoked" } }, { status: 401 });
    return answer(env, request, signedIn, () => undefined);
  });
  await clearLocalDeviceData();
});

afterEach(() => {
  vi.unstubAllGlobals();
  sqlite.close();
});

/** What a reload leaves: the disk, and nothing in memory. */
function reload(): void {
  lockVault();
  forgetCacheKey();
}

/** Load the notebook and keep it, as the app does behind the gate. */
async function openAndSave(): Promise<Snapshot> {
  const page = await bootstrap();
  adoptCacheKey(page.cacheKey);
  const snapshot: Snapshot = { cursor: page.cursor, syncEpoch: page.syncEpoch, memos: page.memos, tags: page.tags, purged: [] };
  await saveSnapshot(snapshot);
  return snapshot;
}

async function newNotebook(): Promise<{ recoveryCode: string; snapshot: Snapshot }> {
  const recoveryCode = newRecoveryCode();
  await setupPassword(PASSCODE, recoveryCode);
  await createMemo("first", "Written while online #garden", []);
  return { recoveryCode, snapshot: await openAndSave() };
}

function goOffline(): void {
  reload();
  online = false;
  sent = [];
}

describe("opening offline", () => {
  it("opens the snapshot with the passcode and asks the server nothing", async () => {
    const { snapshot } = await newNotebook();
    goOffline();
    await expect(offlineUnlockAvailable()).resolves.toBe(true);

    const opened = await unlockOffline(PASSCODE);
    expect(opened).toEqual({ snapshot });
    expect(openedVault()?.keys.meta).toBeTruthy();
    // The key for data at rest is back too: saves and previews go on.
    expect(derivedKeyIdentity()).not.toBeNull();
    expect(sent).toEqual([]);
  });

  it("says a wrong passcode is wrong, without a server and without opening anything", async () => {
    await newNotebook();
    goOffline();
    await expect(unlockOffline(NEXT)).resolves.toBe("wrong-passcode");
    expect(openedVault()).toBeNull();
    expect(derivedKeyIdentity()).toBeNull();
    expect(sent).toEqual([]);
    await expect(unlockOffline(PASSCODE)).resolves.toMatchObject({ snapshot: {} });
  });

  it("keeps the passcode's settings and the sealed keys, and nothing the passcode proves itself with", async () => {
    await newNotebook();
    const copy = (await readOfflineCopy())!;
    expect(Object.keys(copy).sort()).toEqual(["kdf", "sealedInbox", "syncEpoch", "v", "wrappedKey"]);
    const { proof } = await keysFromPasscode(PASSCODE, copy.kdf);
    const [[authHash]] = sqlite.exec("SELECT password_hash FROM auth_state")[0].values;
    const stored = JSON.stringify(copy);
    for (const secret of [PASSCODE, proof, String(authHash), openedVault()!.keys.cacheKey]) expect(stored).not.toContain(secret);
    // Exactly the server's own copy.
    expect(sqlite.exec("SELECT wrapped_key, sealed_inbox FROM e2ee_state")[0].values).toEqual([[copy.wrappedKey, copy.sealedInbox]]);
  });

  it("is not offered without a snapshot or without a copy", async () => {
    await newNotebook();
    await invalidateSnapshot();
    goOffline();
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
    expect(openedVault()).toBeNull();

    online = true;
    await login(PASSCODE);
    await openAndSave();
    await forgetOffline();
    goOffline();
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
  });
});

describe("the offline copy follows the passcode", () => {
  it("answers only to the new one after a change, at once", async () => {
    await newNotebook();
    await changePassword(PASSCODE, NEXT);
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toBe("wrong-passcode");
    await expect(unlockOffline(NEXT)).resolves.toMatchObject({ snapshot: { memos: [{ id: "first" }] } });
  });

  it("answers to the passcode a recovery set", async () => {
    const { recoveryCode } = await newNotebook();
    reload();
    await recoverNotebook(recoveryCode, NEXT);
    await openAndSave();
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toBe("wrong-passcode");
    await expect(unlockOffline(NEXT)).resolves.toMatchObject({ snapshot: {} });
  });

  it("lands with a sign-in, once the session's first page has named its history", async () => {
    await newNotebook();
    await forgetOffline();
    reload();
    await login(PASSCODE);
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
    await openAndSave();
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toMatchObject({ snapshot: {} });
  });

  it("lands on a device that was signed in before there was one, when its passcode is next checked", async () => {
    await newNotebook();
    await forgetOffline();
    await expect(verifyPasscode(NEXT)).rejects.toMatchObject({ code: "WRONG_CURRENT_PASSCODE" });
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
    await verifyPasscode(PASSCODE);
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toMatchObject({ snapshot: {} });
  });

  it("lands when an upgrade to end-to-end encryption is done", async () => {
    // The passcode "2468", as the version before encryption stored it.
    const oldHash = "pbkdf2_sha256$100000$TVh2XScglI00FfAJLGo8hQ$JXYxwXBPyeBTRFnYTnPTNjgqCsgmJR770BqqETkAqQE";
    sqlite.run("INSERT INTO auth_state (id, password_hash, session_generation, updated_at) VALUES (1, ?, 1, '2026-07-13T00:00:00.000Z')", [oldHash]);
    await runUpgrade(await beginUpgrade("2468", PASSCODE, newRecoveryCode()));
    await openAndSave();
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toMatchObject({ snapshot: {} });
  });
});

describe("the offline copy goes", () => {
  it("with the notebook key and the snapshot on logout or a revoked session", async () => {
    await newNotebook();
    await clearLocalDeviceData();
    expect(await readOfflineCopy()).toBeNull();
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
  });

  it("and a logout is not undone by a sign-in or a page that ends after it", async () => {
    await newNotebook();
    const copy = (await readOfflineCopy())!;
    const page = syncSince(0).catch(() => undefined);
    await forgetVault();
    await page;
    await rememberForOffline(copy);
    expect(await readOfflineCopy()).toBeNull();
  });

  it("once the server names another passcode's salt, even to a session that merely ran out", async () => {
    await newNotebook();
    const copy = (await readOfflineCopy())!;
    reload();
    signedIn = false;
    await getAuthStatus();
    expect(await readOfflineCopy()).toMatchObject({ wrappedKey: copy.wrappedKey });

    signedIn = true;
    await login(PASSCODE);
    await changePassword(PASSCODE, NEXT);
    // The change was made on another device: this one still holds the old copy.
    await writeOfflineCopy(copy);
    reload();
    signedIn = false;
    await getAuthStatus();
    expect(await readOfflineCopy()).toBeNull();
  });

  it("when the database is replaced", async () => {
    await newNotebook();
    sqlite.run("UPDATE sync_counter SET sync_epoch = 'another-history'");
    await syncSince(0);
    expect(await readOfflineCopy()).toBeNull();
    await expect(offlineUnlockAvailable()).resolves.toBe(false);
  });
});

describe("what does not belong together stays shut", () => {
  it("refuses a snapshot from another server history, under the same notebook key", async () => {
    const { snapshot } = await newNotebook();
    expect((await readOfflineCopy())?.syncEpoch).toBe(snapshot.syncEpoch);
    await invalidateSnapshot();
    adoptCacheKey(openedVault()!.keys.cacheKey);
    await saveSnapshot({ ...snapshot, syncEpoch: "another-history" });
    goOffline();
    await expect(offlineUnlockAvailable()).resolves.toBe(true);
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
    expect(openedVault()).toBeNull();
    expect(derivedKeyIdentity()).toBeNull();
  });

  it("cannot open another notebook's snapshot, even one kept under the same passcode", async () => {
    const { snapshot } = await newNotebook();
    expect((await readOfflineCopy())?.syncEpoch).toBe(snapshot.syncEpoch);
    const other = await createNotebook();
    const { cacheKey } = await openNotebook(other.notebookKey, other.sealedInbox);
    await invalidateSnapshot();
    adoptCacheKey(cacheKey);
    await saveSnapshot(snapshot);
    goOffline();
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
    expect(openedVault()).toBeNull();

    // Nor a copy put together from two notebooks.
    online = true;
    await openVault(other.notebookKey, other.sealedInbox, toBase64(randomBytes(32)));
    const { kdf, wrappedKey } = await passcodeRecord(PASSCODE, (await createNotebook()).notebookKey, newKdfParams({ m: 19_456, t: 2, p: 1 }));
    await rememberForOffline({ kdf, wrappedKey, sealedInbox: other.sealedInbox });
    await expect(unlockOffline(PASSCODE)).resolves.toBe("unavailable");
  });

  it("stays shut when the device is cleared while the passcode is being worked out", async () => {
    await newNotebook();
    goOffline();
    const unlocking = unlockOffline(PASSCODE);
    await clearLocalDeviceData();
    await expect(unlocking).resolves.toBe("unavailable");
    expect(openedVault()).toBeNull();
    expect(derivedKeyIdentity()).toBeNull();
  });
});

describe("when the connection returns", () => {
  it("goes on with an ordinary sync, whose answer decides whether there is still a session", async () => {
    const { snapshot } = await newNotebook();
    goOffline();
    await unlockOffline(PASSCODE);
    await expect(syncSince(snapshot.cursor)).rejects.toSatisfy(isUnreachable);

    online = true;
    await createMemo("second", "Back online", []);
    const delta = await syncSince(snapshot.cursor);
    expect(delta.syncEpoch).toBe(snapshot.syncEpoch);
    expect(delta.memos).toMatchObject([{ id: "second", content: "Back online" }]);
    expect(await readOfflineCopy()).not.toBeNull();

    signedIn = false;
    const expired = await syncSince(delta.cursor).catch((cause: unknown) => cause);
    expect(expired).toBeInstanceOf(AuthRequiredError);
    expect(isSessionRevoked(expired)).toBe(false);
    revoked = true;
    await expect(syncSince(delta.cursor)).rejects.toSatisfy(isSessionRevoked);
  });

  it("tells no answer apart from an answer that was an error", () => {
    expect(isUnreachable(new ApiError("NETWORK_ERROR", 0, ""))).toBe(true);
    expect(isUnreachable(new ApiError("REQUEST_TIMEOUT", 408, ""))).toBe(true);
    expect(isUnreachable(new AuthRequiredError())).toBe(false);
    expect(isUnreachable(new ApiError("INTERNAL_ERROR", 500, ""))).toBe(false);
  });
});
