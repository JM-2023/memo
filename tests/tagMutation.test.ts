import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectNotebook } from "../src/lib/notebook";
import { removeTag, renameTag } from "../src/lib/tagOps";
import type { Memo, TagMeta } from "../src/lib/types";
import { lockVault } from "../src/lib/vault";
import { openTestVault } from "./notebook";

const { carry } = vi.hoisted(() => ({ carry: vi.fn() }));
vi.mock("../src/lib/accessKeys", () => ({ carryTagRename: carry, keysHidingTag: async () => [] }));

const stamp = "2026-01-01T00:00:00.000Z";
function memo(id: string, tag: string, seq = 1): Memo {
  return { id, content: `memo #${tag}`, createdAt: stamp, updatedAt: stamp, pinnedAt: null, deletedAt: null, seq, images: [] };
}
let stored: Memo[];
let pending: Memo[];
let tags: TagMeta[];
const snapshot = { cursor: 5, syncEpoch: "first" };
const refresh = vi.fn(async () => snapshot);
const batch = vi.fn();

beforeEach(async () => {
  await openTestVault();
  stored = [memo("one", "work")];
  pending = [];
  tags = [];
  connectNotebook({ memo: (id) => stored.find((item) => item.id === id), memos: () => stored, pending: () => pending,
    tags: () => tags, complete: () => true, refresh });
  vi.stubGlobal("fetch", batch);
  batch.mockImplementation(async () => Response.json({ written: [{ id: "one", seq: 6, updatedAt: stamp }], stale: [], failed: [] }));
});
afterEach(() => {
  connectNotebook(null);
  lockVault();
  vi.unstubAllGlobals();
});

describe("whole notebook tag changes", () => {
  it.each(["newly synced", "pending", "pinned"])("treats a %s destination subtree as a merge for AI rules and Undo", async (kind) => {
    refresh.mockImplementationOnce(async () => {
      if (kind === "pending") pending.push(memo("two", "job/day"));
      else if (kind === "pinned") tags.push({ path: "job/day", pinnedAt: stamp, seq: 4 });
      else stored.push({ ...memo("two", "job/day"), deletedAt: stamp });
      return snapshot;
    });
    const result = await renameTag("work", "job");
    expect(carry).toHaveBeenCalledWith("work", "job", true, snapshot);
    expect(result.merged).toBe(true);
    expect(result.undo).toBeUndefined();
  });

  it.each([0, 1])("keeps pins and reports per-memo failure with %i successful rewrites", async (updated) => {
    tags.push({ path: "work", pinnedAt: stamp, seq: 2 });
    if (updated) stored.push(memo("two", "work"));
    batch.mockResolvedValueOnce(Response.json({
      written: updated ? [{ id: "two", seq: 6, updatedAt: stamp }] : [],
      stale: [], failed: [{ id: "one", code: "VERSION_CONFLICT" }]
    }));
    await expect(removeTag("work")).rejects.toMatchObject({ code: "TAG_REWRITE_PARTIAL", params: { updated, failed: 1 } });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0][0]).toBe("/api/memos/batch");
  });

  it.each(["edited", "new memo", "old name reused", "pending", "new pin"])("refuses stale Undo after a change (%s)", async (kind) => {
    const result = await renameTag("work", "job");
    expect(result.undo).toBeDefined();
    stored = result.memos;
    refresh.mockImplementationOnce(async () => {
      if (kind === "edited") stored[0] = { ...stored[0], seq: 7 };
      else if (kind === "new pin") tags.push({ path: "job", pinnedAt: stamp, seq: 7 });
      else if (kind === "pending") pending.push(memo("two", "job"));
      else stored.push(memo("two", kind === "new memo" ? "job" : "work"));
      return snapshot;
    });
    await expect(renameTag("job", "work", undefined, result.undo)).rejects.toMatchObject({ code: "TAG_UNDO_CHANGED" });
    expect(carry).toHaveBeenCalledTimes(1);
    expect(batch).toHaveBeenCalledTimes(1);
  });

  it("does not touch sharing or labels when the latest pull fails or a memo cannot be read", async () => {
    refresh.mockRejectedValueOnce(new Error("offline"));
    await expect(renameTag("work", "job")).rejects.toThrow("offline");
    stored.push({ ...memo("two", "job"), unreadable: true });
    await expect(renameTag("work", "job")).rejects.toMatchObject({ code: "TAG_UNREADABLE" });
    expect(carry).not.toHaveBeenCalled();
    expect(batch).not.toHaveBeenCalled();
  });
});
