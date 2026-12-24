import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createNotebook, randomBytes, toBase64 } from "../src/lib/e2ee";
import { forgetVault, lockVault, openedVault, openVault, openVaultOrThrow, unlockFromDevice } from "../src/lib/vault";

const deviceKey = () => toBase64(randomBytes(32));

beforeEach(() => forgetVault());

async function readRecord(): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("memo-vault", 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve) => {
      const request = db.transaction("kv").objectStore("kv").get("notebook");
      request.onsuccess = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

describe("the vault", () => {
  it("reopens after a reload with the key the server hands a signed-in session", async () => {
    const { notebookKey, sealedInbox } = await createNotebook();
    const key = deviceKey();
    await openVault(notebookKey, sealedInbox, key);
    expect(openedVault()?.sealedInbox).toBe(sealedInbox);

    lockVault();
    expect(openedVault()).toBeNull();
    await expect(unlockFromDevice(key)).resolves.toBe(true);
    expect(openVaultOrThrow().keys.cacheKey).toBeTruthy();
  });

  it("stays shut without that key, and keeps the notebook key off the disk", async () => {
    const { notebookKey, sealedInbox } = await createNotebook();
    await openVault(notebookKey, sealedInbox, deviceKey());
    expect(JSON.stringify(await readRecord())).not.toContain(toBase64(notebookKey));
    lockVault();
    await expect(unlockFromDevice(deviceKey())).resolves.toBe(false);
    expect(() => openVaultOrThrow()).toThrow(expect.objectContaining({ code: "AUTH_REQUIRED", params: { reason: "locked" } }));
  });

  it("leaves nothing behind after signing out, even one that overtakes an unlock", async () => {
    const { notebookKey, sealedInbox } = await createNotebook();
    const key = deviceKey();
    const opening = openVault(notebookKey, sealedInbox, key);
    await forgetVault();
    await opening;
    expect(openedVault()).toBeNull();
    await expect(unlockFromDevice(key)).resolves.toBe(false);

    await openVault(notebookKey, sealedInbox, key);
    lockVault();
    const unlocking = unlockFromDevice(key);
    await forgetVault();
    await expect(unlocking).resolves.toBe(false);
    expect(openedVault()).toBeNull();
  });
});
