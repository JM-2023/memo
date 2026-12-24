// @vitest-environment jsdom

import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as e2ee from "../src/lib/e2ee";
import { lockVault } from "../src/lib/vault";
import { refreshWorkspace, unlockWorkspace, workspaceStorage } from "../src/lib/workspaceStorage";
import { openTestVault } from "./notebook";

const PREFIX = "memo:sealed:";
const NAV = "memo:nav";
const RECENT = "memo:recent-searches";
const SLOTS = [
  NAV, RECENT, "memo-saved-filters", "memo:tag-tree-open",
  "memo-review-settings", "memo-review-day", "memo-review-seen", "memo-review-hidden"
];

let key: CryptoKey;
beforeEach(async () => {
  vi.stubGlobal("crypto", webcrypto);
  key = (await openTestVault()).meta;
});

afterEach(() => {
  lockVault();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("workspace preferences", () => {
  it("migrates all eight plaintext slots in place and restores them only after unlock", async () => {
    const records = SLOTS.map((slot) => ({
      slot,
      store: slot === NAV ? sessionStorage : localStorage,
      value: JSON.stringify(["私密标签", slot])
    }));
    for (const { slot, store, value } of records) store.setItem(slot, value);

    await unlockWorkspace(key);
    expect(localStorage.length).toBe(7);
    expect(sessionStorage.length).toBe(1);
    for (const { slot, store, value } of records) {
      expect(workspaceStorage.getItem(slot)).toBe(value);
      expect(store.getItem(slot)).toBeNull();
      const sealed = store.getItem(PREFIX + slot)!;
      expect(sealed).not.toContain("私密标签");
      await expect(e2ee.openPreference(key, slot, sealed)).resolves.toBe(value);
    }

    lockVault();
    for (const slot of SLOTS) expect(workspaceStorage.getItem(slot)).toBeNull();
    workspaceStorage.setItem(RECENT, "while locked");
    expect(workspaceStorage.getItem(RECENT)).toBeNull();
    await unlockWorkspace(key);
    for (const { slot, value } of records) expect(workspaceStorage.getItem(slot)).toBe(value);
  });

  it.each(["remove", "lock"])("discards a write that finishes after %s", async (action) => {
    localStorage.setItem(RECENT, "previous");
    await unlockWorkspace(key);
    const seal = vi.spyOn(e2ee, "sealPreference");
    workspaceStorage.setItem(RECENT, "pending");
    expect(workspaceStorage.getItem(RECENT)).toBe("pending");
    expect(seal).toHaveBeenCalledOnce();
    if (action === "remove") workspaceStorage.removeItem(RECENT);
    else lockVault();
    expect(workspaceStorage.getItem(RECENT)).toBeNull();
    // save() awaits this same promise. Its continuation runs before ours.
    await seal.mock.results[0].value;
    expect(localStorage.getItem(RECENT)).toBeNull();
    await unlockWorkspace(key);
    expect(workspaceStorage.getItem(RECENT)).toBe(action === "remove" ? null : "previous");
  });

  it("keeps the newer write when the previous one finishes last", async () => {
    await unlockWorkspace(key);
    const older = await e2ee.sealPreference(key, RECENT, "older");
    let finish!: (sealed: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    const seal = vi.spyOn(e2ee, "sealPreference").mockReturnValueOnce(pending);
    workspaceStorage.setItem(RECENT, "older");
    workspaceStorage.setItem(RECENT, "newer");
    await seal.mock.results[1].value;
    finish(older);
    await pending;
    expect(localStorage.getItem(RECENT)).toBeNull();
    lockVault();
    await unlockWorkspace(key);
    expect(workspaceStorage.getItem(RECENT)).toBe("newer");
  });

  it("refreshes peer updates, removals and clears without importing another tab's navigation", async () => {
    sessionStorage.setItem(NAV, "own tab");
    await unlockWorkspace(key);
    const name = PREFIX + RECENT;
    localStorage.setItem(name, await e2ee.sealPreference(key, RECENT, "peer"));
    expect(await refreshWorkspace(name)).toBe(RECENT);
    expect(workspaceStorage.getItem(RECENT)).toBe("peer");
    localStorage.removeItem(name);
    expect(await refreshWorkspace(name)).toBe(RECENT);
    expect(workspaceStorage.getItem(RECENT)).toBeNull();

    localStorage.setItem(RECENT, "older tab");
    expect(await refreshWorkspace(RECENT)).toBe(RECENT);
    expect(localStorage.getItem(RECENT)).toBeNull();
    expect(workspaceStorage.getItem(RECENT)).toBe("older tab");
    localStorage.clear();
    expect(await refreshWorkspace(null)).toBeNull();
    expect(workspaceStorage.getItem(RECENT)).toBeNull();
    expect(await refreshWorkspace(PREFIX + NAV)).toBeUndefined();
    expect(workspaceStorage.getItem(NAV)).toBe("own tab");
  });

  it("does not repopulate memory when a peer refresh finishes after locking", async () => {
    await unlockWorkspace(key);
    localStorage.setItem(PREFIX + RECENT, await e2ee.sealPreference(key, RECENT, "peer"));
    const reading = refreshWorkspace(PREFIX + RECENT);
    lockVault();
    expect(await reading).toBeUndefined();
    expect(await refreshWorkspace(PREFIX + RECENT)).toBeUndefined();
    expect(workspaceStorage.getItem(RECENT)).toBeNull();
  });

  it("does not reuse a stored preference in a different slot or notebook", async () => {
    const sealed = await e2ee.sealPreference(key, RECENT, "private");
    localStorage.setItem(PREFIX + RECENT, sealed);
    localStorage.setItem(PREFIX + "memo-saved-filters", sealed);
    await unlockWorkspace(key);
    expect(workspaceStorage.getItem(RECENT)).toBe("private");
    expect(workspaceStorage.getItem("memo-saved-filters")).toBeNull();
    lockVault();
    await unlockWorkspace((await openTestVault()).meta);
    expect(workspaceStorage.getItem(RECENT)).toBeNull();
    expect(localStorage.getItem(PREFIX + RECENT)).toBe(sealed);
  });
});
