import { afterEach, describe, expect, it, vi } from "vitest";
import { changePassword, verifyPasscode } from "../src/lib/api";
import { newKdfParams, newNotebookSetup, newRecoveryCode, randomBytes, toBase64 } from "../src/lib/e2ee";
import { lockVault, openedVault, openVault } from "../src/lib/vault";

const CURRENT = "current-passcode";
const NEXT = "new-passcode";

/** Two sessions may have the same passcode but different notebooks and salts. */
async function startSession() {
  const { notebookKey, setup } = await newNotebookSetup(CURRENT, newRecoveryCode(), newKdfParams({ m: 19_456, t: 2, p: 1 }));
  const deviceKey = () => toBase64(randomBytes(32));
  await openVault(notebookKey, setup.sealedInbox, deviceKey());
  const session = { accept: true, paths: [] as string[], sealedInbox: setup.sealedInbox };
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    session.paths.push(path);
    if (path === "/api/auth/status") return Response.json({ needsSetup: false, mode: "active", kdf: setup.kdf });
    const body = JSON.parse(String(init.body));
    if (path === "/api/auth/verify") {
      expect(body).toEqual({ proof: setup.proof });
      if (!session.accept) return Response.json({ code: "WRONG_CURRENT_PASSCODE" }, { status: 401 });
      return Response.json({ ok: true, wrappedKey: setup.wrappedKey, sealedInbox: setup.sealedInbox });
    }
    if (path === "/api/auth/change-password") {
      expect(body.currentProof).toBe(setup.proof);
      return Response.json({ cacheKey: deviceKey() });
    }
    throw new Error(`Unexpected call to ${path}`);
  });
  return session;
}

afterEach(() => {
  lockVault();
  vi.unstubAllGlobals();
});

describe("passcode verification lifetime", () => {
  it("honors a fresh refusal after the user leaves the first change unfinished", async () => {
    const session = await startSession();
    await expect(verifyPasscode(CURRENT)).resolves.toEqual({ ok: true });
    // Closing the dialog makes no API call. Its earlier check must not authorize a later change.
    session.accept = false;
    await expect(changePassword(CURRENT, NEXT)).rejects.toMatchObject({ code: "WRONG_CURRENT_PASSCODE" });
    expect(session.paths).toEqual(["/api/auth/status", "/api/auth/verify", "/api/auth/status", "/api/auth/verify"]);
  });

  it("verifies against the newly opened notebook after a lock, even with the same passcode", async () => {
    await startSession();
    await verifyPasscode(CURRENT);
    lockVault();
    const nextSession = await startSession();
    await expect(changePassword(CURRENT, NEXT)).resolves.toEqual({ ok: true });
    expect(nextSession.paths).toEqual(["/api/auth/status", "/api/auth/verify", "/api/auth/change-password"]);
    expect(openedVault()?.sealedInbox).toBe(nextSession.sealedInbox);
  });
});
