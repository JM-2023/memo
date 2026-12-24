import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  changePasscodeAtomically,
  claimNotebook,
  configuredAuthState,
  createSessionCookie,
  hashProof,
  renewedSessionCookie,
  requireAuth,
  sessionCacheKey,
  verifiedSession
} from "../functions/api/_utils/auth";
import { getOrCreateCacheKey } from "../functions/api/_utils/crypto";
import { onRequest as middleware } from "../functions/_middleware";
import type { AppEnv } from "../functions/api/_utils/types";
import { onRequestPost as changePassword } from "../functions/api/auth/change-password";
import { onRequestPost as login } from "../functions/api/auth/login";
import { onRequestPost as loginProof } from "../functions/api/auth/login-proof";
import { onRequestPost as logout } from "../functions/api/auth/logout";
import { onRequestPost as recover } from "../functions/api/auth/recover";
import { onRequestPost as replaceRecoveryCode } from "../functions/api/auth/recovery-code";
import { onRequestPost as setupPasscode } from "../functions/api/auth/setup";
import { onRequestGet as authStatus } from "../functions/api/auth/status";
import { onRequestPost as verifyPasscode } from "../functions/api/auth/verify";
import { keysFromRecoveryCode, newRecoveryCode, unwrapNotebookKey, wrapNotebookKey } from "../src/lib/e2ee";
import type { NotebookSetup } from "../src/lib/sealed";
import { appEnv, call, clearDatabase, context, cookieHeader, newNotebook, passcodeRecord, signedInNotebook } from "./notebook";

const LOCAL = "http://localhost";

/** A notebook claimed on the server, without going through the setup endpoint. */
async function claim(): Promise<{ setup: NotebookSetup; state: NonNullable<Awaited<ReturnType<typeof configuredAuthState>>> }> {
  const { setup } = await newNotebook();
  const state = await claimNotebook(appEnv, {
    ...setup,
    authHash: await hashProof(setup.proof),
    recoveryHash: await hashProof(setup.recoveryProof)
  });
  return { setup, state: state! };
}

beforeEach(clearDatabase);

describe("atomic authentication state", () => {
  it("migrates existing legacy credentials and keeps both deploy generations synchronized", async () => {
    const legacyDb = env.LEGACY_DB;
    await applyD1Migrations(legacyDb, env.TEST_MIGRATIONS.slice(0, 4));
    await legacyDb.batch([
      legacyDb
        .prepare("INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)")
        .bind("local_password_hash", JSON.stringify({ hash: "pre-migration-hash" }), "2026-07-13T00:00:00.000Z"),
      legacyDb
        .prepare("INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)")
        .bind("session_generation", JSON.stringify(3), "2026-07-13T00:00:00.000Z")
    ]);

    await applyD1Migrations(legacyDb, env.TEST_MIGRATIONS);
    await expect(
      legacyDb.prepare("SELECT password_hash, session_generation FROM auth_state WHERE id = 1").first()
    ).resolves.toMatchObject({ password_hash: "pre-migration-hash", session_generation: 3 });

    await legacyDb
      .prepare("UPDATE app_settings SET value_json = ?, updated_at = ? WHERE key = 'local_password_hash'")
      .bind(JSON.stringify({ hash: "old-code-hash" }), "2026-07-13T00:01:00.000Z")
      .run();
    await legacyDb
      .prepare("UPDATE app_settings SET value_json = ?, updated_at = ? WHERE key = 'session_generation'")
      .bind(JSON.stringify(4), "2026-07-13T00:01:00.000Z")
      .run();
    await expect(
      legacyDb.prepare("SELECT password_hash, session_generation FROM auth_state WHERE id = 1").first()
    ).resolves.toMatchObject({ password_hash: "old-code-hash", session_generation: 4 });

    await legacyDb
      .prepare(
        `UPDATE auth_state
         SET password_hash = ?, session_generation = ?, updated_at = ?
         WHERE id = 1`
      )
      .bind("new-code-hash", 5, "2026-07-13T00:02:00.000Z")
      .run();
    const legacyRows = await legacyDb
      .prepare("SELECT key, value_json FROM app_settings WHERE key IN ('local_password_hash', 'session_generation')")
      .all<{ key: string; value_json: string }>();
    const legacySettings = new Map(legacyRows.results.map((row) => [row.key, row.value_json]));
    expect(JSON.parse(legacySettings.get("local_password_hash") ?? "null")).toEqual({ hash: "new-code-hash" });
    expect(JSON.parse(legacySettings.get("session_generation") ?? "null")).toBe(5);
  });

  it("allows exactly one winner during concurrent local setup, keys included", async () => {
    const [one, two] = [await newNotebook(), await newNotebook()];
    const responses = await Promise.all([one, two].map(({ setup }) => call(setupPasscode, "/api/auth/setup", { origin: LOCAL, body: setup })));

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const winner = responses[0].status === 200 ? one : two;
    await expect(configuredAuthState(appEnv)).resolves.toMatchObject({ passwordHash: await hashProof(winner.setup.proof) });
    await expect(env.DB.prepare("SELECT status, wrapped_key FROM e2ee_state").all()).resolves.toMatchObject({
      results: [{ status: "active", wrapped_key: winner.setup.wrappedKey }]
    });
  });

  it("refuses first-passcode provisioning from a public host", async () => {
    const response = await call(setupPasscode, "/api/auth/setup", { body: (await newNotebook()).setup });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: "SETUP_DISABLED" });
  });

  it("does not claim a passcode when the session secret is missing, or from an old page that sends one", async () => {
    const request = (body: unknown) =>
      new Request(`${LOCAL}/api/auth/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: LOCAL },
        body: JSON.stringify(body)
      });
    const missingSecretEnv: AppEnv = { DB: appEnv.DB, SESSION_SECRET: "" };
    expect((await setupPasscode(context(request((await newNotebook()).setup), {}, missingSecretEnv))).status).toBe(500);
    expect((await setupPasscode(context(request({ password: "2468" })))).status).toBe(400);
    await expect(configuredAuthState(appEnv)).resolves.toBeNull();
  });

  it("lets one conditional passcode rotation win and increments once", async () => {
    const { state } = await claim();
    const { notebookKey } = await newNotebook();
    const records = [await passcodeRecord(notebookKey), await passcodeRecord(notebookKey)];

    const results = await Promise.all(records.map((record) => changePasscodeAtomically(appEnv, state, record)));
    expect(results.filter(Boolean)).toHaveLength(1);
    const winner = records[results[0] ? 0 : 1];
    const stored = await configuredAuthState(appEnv);
    expect(stored).toEqual({ passwordHash: await hashProof(winner.proof), sessionGeneration: 1 });
    // The wrapped key moved with it: never one passcode's hash and another's key.
    await expect(env.DB.prepare("SELECT kdf_json, wrapped_key FROM e2ee_state").first()).resolves.toEqual({
      kdf_json: JSON.stringify(winner.kdf),
      wrapped_key: winner.wrappedKey
    });
  });

  it("adopts a legacy hash and generation without resetting either value", async () => {
    await env.DB.batch([
      env.DB
        .prepare("INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)")
        .bind("local_password_hash", JSON.stringify({ hash: "legacy-hash" }), "2026-07-13T00:00:00.000Z"),
      env.DB
        .prepare(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .bind("session_generation", JSON.stringify(4), "2026-07-13T00:00:00.000Z")
    ]);

    await expect(configuredAuthState(appEnv)).resolves.toEqual({
      passwordHash: "legacy-hash",
      sessionGeneration: 4
    });
  });

  it("tracks legacy writes during a rolling deploy and keeps rollback rows current", async () => {
    await env.DB.prepare("INSERT INTO auth_state (id, password_hash, session_generation, updated_at) VALUES (1, 'hash-canonical', 0, '')").run();

    await env.DB.batch([
      env.DB
        .prepare(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .bind("local_password_hash", JSON.stringify({ hash: "hash-from-old-code" }), "2026-07-13T00:02:00.000Z"),
      env.DB
        .prepare(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .bind("session_generation", JSON.stringify(7), "2026-07-13T00:02:00.000Z")
    ]);

    await expect(configuredAuthState(appEnv)).resolves.toEqual({
      passwordHash: "hash-from-old-code",
      sessionGeneration: 7
    });

    const record = await passcodeRecord((await newNotebook()).notebookKey);
    const changed = await changePasscodeAtomically(appEnv, { passwordHash: "hash-from-old-code", sessionGeneration: 7 }, record);
    const newHash = await hashProof(record.proof);
    expect(changed).toEqual({ passwordHash: newHash, sessionGeneration: 8 });

    const legacy = await env.DB
      .prepare("SELECT key, value_json FROM app_settings WHERE key IN ('local_password_hash', 'session_generation')")
      .all<{ key: string; value_json: string }>();
    const settings = new Map(legacy.results.map((row) => [row.key, row.value_json]));
    expect(JSON.parse(settings.get("local_password_hash") ?? "null")).toEqual({ hash: newHash });
    expect(JSON.parse(settings.get("session_generation") ?? "null")).toBe(8);
  });

  it("keeps a pre-rotation cookie stale instead of upgrading its generation, and retires the old device key", async () => {
    const { cookie, notebookKey } = await signedInNotebook();
    const state = await configuredAuthState(appEnv);
    const deviceKey = await getOrCreateCacheKey(appEnv);
    const changed = await changePasscodeAtomically(appEnv, state!, await passcodeRecord(notebookKey));
    expect(changed?.sessionGeneration).toBe(1);

    const denied = await requireAuth(context(new Request("https://memo.example/api/bootstrap", { headers: { Cookie: cookie } })));
    expect(denied?.status).toBe(401);
    expect(denied?.headers.get("Clear-Site-Data")).toBe('"cache"');
    // A signed-out device's copy of the notebook key was locked with this.
    expect(await getOrCreateCacheKey(appEnv)).not.toBe(deviceKey);
  });

  it("clears legacy authenticated cache entries on logout", async () => {
    const response = await call(logout, "/api/auth/logout", { method: "POST" });

    expect(response.status).toBe(200);
    expect(response.headers.get("Clear-Site-Data")).toBe('"cache"');
    expect(response.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });
});

function cookiePayload(setCookie: string): { exp: number; gen: number; auth: number } {
  const token = decodeURIComponent(setCookie.match(/^memo_session=([^;]+)/)?.[1] ?? "");
  const [payload] = token.split(".");
  const base64 = payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "=");
  return JSON.parse(atob(base64)) as { exp: number; gen: number; auth: number };
}

function maxAgeOf(setCookie: string): number {
  return Number(setCookie.match(/Max-Age=(\d+)/)?.[1]);
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe("session lifetime and revocation", () => {
  it("labels only a stale generation as revoked; a missing or forged cookie is a plain sign-in", async () => {
    const { cookie: oldCookie, notebookKey } = await signedInNotebook();
    await changePasscodeAtomically(appEnv, (await configuredAuthState(appEnv))!, await passcodeRecord(notebookKey));

    const revoked = await requireAuth(context(new Request("https://memo.example/api/sync", { headers: { Cookie: oldCookie } })));
    await expect(revoked!.json()).resolves.toMatchObject({ code: "AUTH_REQUIRED", params: { reason: "revoked" } });

    const missing = await requireAuth(context(new Request("https://memo.example/api/sync")));
    const missingBody = (await missing!.json()) as { code: string; params?: unknown };
    expect(missingBody.code).toBe("AUTH_REQUIRED");
    expect(missingBody.params).toBeUndefined();

    const forged = await requireAuth(
      context(new Request("https://memo.example/api/sync", { headers: { Cookie: `${oldCookie.slice(0, -4)}AAAA` } }))
    );
    expect(forged?.status).toBe(401);
    expect(((await forged!.json()) as { params?: unknown }).params).toBeUndefined();
  });

  it("hands out the device key from the session check's own read", async () => {
    const { cookie } = await signedInNotebook();
    const stored = await getOrCreateCacheKey(appEnv);

    const ctx = context(new Request("https://memo.example/api/sync?cacheKey=1", { headers: { Cookie: cookie } }));
    expect(await requireAuth(ctx)).toBeNull();
    expect(verifiedSession(ctx)?.cacheKeyRow).not.toBeNull();
    const withSession = vi.spyOn(appEnv.DB, "withSession");
    await expect(sessionCacheKey(ctx)).resolves.toBe(stored);
    expect(withSession).not.toHaveBeenCalled();
  });

  it("re-signs an ageing session on sync with the same generation and sign-in time", async () => {
    const { state } = await claim();
    const signedInAt = Date.now() - 15 * DAY_MS;
    vi.spyOn(Date, "now").mockReturnValue(signedInAt);
    const aged = (await createSessionCookie(appEnv, state.sessionGeneration)).split(";", 1)[0];
    vi.restoreAllMocks();

    const syncContext = context(new Request("https://memo.example/api/sync?since=0", { headers: { Cookie: aged } }));
    expect(await requireAuth(syncContext)).toBeNull();
    const renewed = await renewedSessionCookie(syncContext);
    expect(renewed).not.toBeNull();
    expect(cookiePayload(renewed!)).toMatchObject({ gen: state.sessionGeneration, auth: Math.floor(signedInAt / 1000) });
    expect(maxAgeOf(renewed!)).toBe(30 * 24 * 60 * 60);

    // The Pages middleware attaches it to the handler's successful response.
    const middlewareContext = context(new Request("https://memo.example/api/sync?since=0", { headers: { Cookie: aged } }));
    middlewareContext.next = async () => (await requireAuth(middlewareContext)) ?? new Response("{}", { status: 200 });
    const viaMiddleware = await middleware(middlewareContext);
    expect(cookiePayload(viaMiddleware.headers.get("Set-Cookie") ?? "").gen).toBe(state.sessionGeneration);

    // Images and mutations never re-sign.
    const imageContext = context(new Request("https://memo.example/api/images/x", { headers: { Cookie: aged } }));
    expect(await requireAuth(imageContext)).toBeNull();
    await expect(renewedSessionCookie(imageContext)).resolves.toBeNull();

    // A cookie with most of its life left is left alone.
    const fresh = (await createSessionCookie(appEnv, state.sessionGeneration)).split(";", 1)[0];
    const freshContext = context(new Request("https://memo.example/api/sync", { headers: { Cookie: fresh } }));
    expect(await requireAuth(freshContext)).toBeNull();
    await expect(renewedSessionCookie(freshContext)).resolves.toBeNull();
  });

  it("never renews past the absolute cap after the passcode was entered", async () => {
    const { state } = await claim();
    const signedInAt = Math.floor((Date.now() - 170 * DAY_MS) / 1000);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() - 25 * DAY_MS);
    const aged = (await createSessionCookie(appEnv, state.sessionGeneration, signedInAt)).split(";", 1)[0];
    vi.restoreAllMocks();

    const ctx = context(new Request("https://memo.example/api/sync", { headers: { Cookie: aged } }));
    expect(await requireAuth(ctx)).toBeNull();
    const renewed = await renewedSessionCookie(ctx);
    expect(cookiePayload(renewed!).exp).toBe(signedInAt + 180 * 24 * 60 * 60);
    expect(maxAgeOf(renewed!)).toBeLessThanOrEqual(10 * 24 * 60 * 60);

    // Once a cookie already ends at the cap, re-signing could not extend it.
    const capped = context(new Request("https://memo.example/api/sync", { headers: { Cookie: renewed!.split(";", 1)[0] } }));
    expect(await requireAuth(capped)).toBeNull();
    await expect(renewedSessionCookie(capped)).resolves.toBeNull();
  });

  it("tells the client up front when a public host cannot create the first passcode", async () => {
    const statusOf = async (origin?: string) => (await call(authStatus, "/api/auth/status", { origin })).json();
    await expect(statusOf()).resolves.toEqual({ needsSetup: true, setupAllowed: false, mode: "setup", kdf: null });
    await expect(statusOf(LOCAL)).resolves.toEqual({ needsSetup: true, setupAllowed: true, mode: "setup", kdf: null });
    const { setup } = await claim();
    // The settings a passcode needs to become a key are public, like the salt.
    await expect(statusOf()).resolves.toEqual({ needsSetup: false, setupAllowed: false, mode: "active", kdf: setup.kdf });
  });

  it("names the missing session secret instead of a generic failure", async () => {
    const missingSecretEnv: AppEnv = { DB: appEnv.DB, SESSION_SECRET: "" };
    const response = await requireAuth({ ...context(new Request("https://memo.example/api/sync")), env: missingSecretEnv });
    expect(response?.status).toBe(500);
    await expect(response!.json()).resolves.toMatchObject({ code: "SERVER_MISCONFIGURED" });
  });
});

describe("signing in without sending the passcode", () => {
  it("accepts proofs on the dedicated route and refuses an old page before decoding its password", async () => {
    const { setup } = await signedInNotebook();
    const proof = { proof: setup.proof };
    expect((await call(loginProof, "/api/auth/login-proof", { body: proof })).status).toBe(200);
    expect((await call(loginProof, "/api/auth/login-proof", { body: { ...proof, password: "old" } })).status).toBe(400);
    const body = JSON.stringify({ password: "old" });
    const old = new Request("https://memo.example/api/auth/login", {
      method: "POST",
      headers: { "content-length": String(body.length) },
      body
    });
    expect((await login(context(old))).status).toBe(400);
    expect(old.bodyUsed).toBe(false);
    // A same-length password envelope must not be accepted as a proof.
    const password = "a".repeat(JSON.stringify(proof).length - JSON.stringify({ password: "" }).length);
    await expect((await call(login, "/api/auth/login", { body: { password } })).json()).resolves.toMatchObject({ code: "CLIENT_OUTDATED" });
  });

  it("answers a proof with the sealed notebook key, and nothing else", async () => {
    const notebook = await signedInNotebook();
    const response = await call(login, "/api/auth/login", { body: { proof: notebook.setup.proof } });
    expect(response.status).toBe(200);
    expect(response.headers.get("Set-Cookie")).toMatch(/^memo_session=/);
    const body = (await response.json()) as { wrappedKey: string; sealedInbox: string; cacheKey: string };
    expect(body).toMatchObject({ mode: "active", sealedInbox: notebook.setup.sealedInbox, cacheKey: await getOrCreateCacheKey(appEnv) });
    await expect(unwrapNotebookKey(notebook.passcode.wrap, "passcode", body.wrappedKey)).resolves.toEqual(notebook.notebookKey);

    const wrong = await call(login, "/api/auth/login", { body: { proof: notebook.setup.recoveryProof } });
    expect(wrong.status).toBe(401);
    await expect(wrong.json()).resolves.toMatchObject({ code: "INVALID_LOGIN" });
    const outdated = await call(login, "/api/auth/login", { body: { password: "2468" } });
    expect(outdated.status).toBe(400);
    await expect(outdated.json()).resolves.toMatchObject({ code: "CLIENT_OUTDATED" });
  });

  it("stores no hash a leaked database would reveal the wrapping key through", async () => {
    const { setup } = await signedInNotebook();
    const rows = JSON.stringify([
      (await env.DB.prepare("SELECT * FROM auth_state").all()).results,
      (await env.DB.prepare("SELECT * FROM e2ee_state").all()).results,
      (await env.DB.prepare("SELECT * FROM app_settings").all()).results
    ]);
    expect(rows).not.toContain(setup.proof);
    expect(rows).not.toContain(setup.recoveryProof);
  });

  it("checks the current passcode without rotating anything, then changes it", async () => {
    const { cookie, setup, notebookKey } = await signedInNotebook();
    const verify = (proof: string, as: string | undefined = cookie) => call(verifyPasscode, "/api/auth/verify", { cookie: as, body: { proof } });
    const ok = await verify(setup.proof);
    expect(ok.status).toBe(200);
    await expect(ok.json()).resolves.toEqual({ ok: true, wrappedKey: setup.wrappedKey, sealedInbox: setup.sealedInbox });
    await expect((await verify(setup.recoveryProof)).json()).resolves.toMatchObject({ code: "WRONG_CURRENT_PASSCODE" });
    await expect((await call(verifyPasscode, "/api/auth/verify", { body: { proof: setup.proof } })).json()).resolves.toMatchObject({
      code: "AUTH_REQUIRED"
    });
    await expect(configuredAuthState(appEnv)).resolves.toMatchObject({ sessionGeneration: 0 });

    const next = await passcodeRecord(notebookKey);
    const change = (currentProof: string, record: unknown) =>
      call(changePassword, "/api/auth/change-password", { cookie, body: { currentProof, next: record } });
    expect((await change(setup.recoveryProof, next)).status).toBe(401);
    expect((await change(setup.proof, { ...next, wrappedKey: "readable" })).status).toBe(400);
    // Settings cheap enough to guess against are refused on this side too.
    expect((await change(setup.proof, { ...next, kdf: { ...next.kdf, m: 8 } })).status).toBe(400);
    const changed = await change(setup.proof, next);
    expect(changed.status).toBe(200);
    const fresh = cookieHeader(changed.headers.get("Set-Cookie")!);
    expect((await verify(next.proof, fresh)).status).toBe(200);
    expect((await verify(next.proof)).status).toBe(401);
    expect((await call(login, "/api/auth/login", { body: { proof: setup.proof } })).status).toBe(401);
    expect((await call(login, "/api/auth/login", { body: { proof: next.proof } })).status).toBe(200);
  });
});

describe("recovery code", () => {
  it("opens the notebook key and sets a new passcode, signing other devices out", async () => {
    const { cookie, setup, recoveryCode, notebookKey } = await signedInNotebook();
    const typed = await keysFromRecoveryCode(` ${recoveryCode.toLowerCase().replaceAll("-", " ")} `);
    const first = await call(recover, "/api/auth/recover", { body: { recoveryProof: typed.proof } });
    expect(first.status).toBe(200);
    expect(first.headers.get("Set-Cookie")).toBeNull();
    const { recoveryWrappedKey } = (await first.json()) as { recoveryWrappedKey: string };
    await expect(unwrapNotebookKey(typed.wrap, "recovery", recoveryWrappedKey)).resolves.toEqual(notebookKey);

    const next = await passcodeRecord(notebookKey);
    const second = await call(recover, "/api/auth/recover", { body: { recoveryProof: typed.proof, next } });
    expect(second.status).toBe(200);
    expect(second.headers.get("Set-Cookie")).toMatch(/^memo_session=/);
    expect((await call(login, "/api/auth/login", { body: { proof: next.proof } })).status).toBe(200);
    expect((await call(login, "/api/auth/login", { body: { proof: setup.proof } })).status).toBe(401);
    expect((await requireAuth(context(new Request("https://memo.example/api/sync", { headers: { Cookie: cookie } }))))?.status).toBe(401);
  });

  it("refuses a wrong code, and an old one once it was replaced", async () => {
    const { cookie, setup, notebookKey } = await signedInNotebook();
    const wrong = await call(recover, "/api/auth/recover", { body: { recoveryProof: setup.proof } });
    expect(wrong.status).toBe(401);
    await expect(wrong.json()).resolves.toMatchObject({ code: "RECOVERY_CODE_WRONG" });

    const replacement = await keysFromRecoveryCode(newRecoveryCode());
    const body = { recoveryProof: replacement.proof, recoveryWrappedKey: await wrapNotebookKey(replacement.wrap, "recovery", notebookKey) };
    const replace = (currentProof: string) => call(replaceRecoveryCode, "/api/auth/recovery-code", { cookie, body: { currentProof, ...body } });
    expect((await replace(replacement.proof)).status).toBe(401);
    expect((await replace(setup.proof)).status).toBe(200);
    expect((await call(recover, "/api/auth/recover", { body: { recoveryProof: setup.recoveryProof } })).status).toBe(401);
    expect((await call(recover, "/api/auth/recover", { body: { recoveryProof: replacement.proof } })).status).toBe(200);
  });
});
