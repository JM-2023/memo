import { beforeEach, describe, expect, it } from "vitest";
import type { TagMetaJson } from "../functions/api/_utils/memos";
import { onRequestPost as pinTags } from "../functions/api/tags/pin";
import { openTagPath, sealTagPath, tagIdOf, type NotebookKeys } from "../src/lib/e2ee";
import { call, clearDatabase, signedInNotebook, syncCounter } from "./notebook";

let cookie = "";
let keys: NotebookKeys;

beforeEach(async () => {
  await clearDatabase();
  ({ cookie, keys } = await signedInNotebook());
});

async function pin(tags: { path: string; pinned: boolean; pinnedAt?: string }[]): Promise<TagMetaJson[]> {
  const sealed = await Promise.all(
    tags.map(async ({ path, ...rest }) => {
      const id = await tagIdOf(keys, path);
      return { id, sealedPath: await sealTagPath(keys, id, path), ...rest };
    })
  );
  const response = await call(pinTags, "/api/tags/pin", { cookie, body: { tags: sealed } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { tags: TagMetaJson[] }).tags;
}

describe("pinned tags", () => {
  it("pins, unpins and repeats without the server learning a name", async () => {
    const before = await syncCounter();
    const [pinned] = await pin([{ path: "work/clients", pinned: true }]);
    expect(pinned.pinnedAt).not.toBeNull();
    expect(pinned.seq).toBe(before + 1);
    expect(JSON.stringify(pinned)).not.toContain("work");
    await expect(openTagPath(keys, pinned.id, pinned.sealedPath)).resolves.toBe("work/clients");

    // A repeated tap is satisfied by what is there and claims nothing.
    expect(await pin([{ path: "work/clients", pinned: true }])).toEqual([pinned]);
    expect(await syncCounter()).toBe(before + 1);

    const [unpinned] = await pin([{ path: "work/clients", pinned: false }]);
    expect(unpinned).toMatchObject({ id: pinned.id, pinnedAt: null, seq: before + 2 });
    // Unpinning a tag that never was pinned stores no row.
    expect((await pin([{ path: "never", pinned: false }]))[0]).toMatchObject({ pinnedAt: null, seq: 0 });
    expect(await syncCounter()).toBe(before + 2);
  });

  it("moves the pins of a renamed tag in one request, keeping their dates", async () => {
    const pinnedAt = "2026-01-02T03:04:05.000Z";
    await pin([
      { path: "old", pinned: true, pinnedAt },
      { path: "old/child", pinned: true, pinnedAt }
    ]);
    const before = await syncCounter();
    const moved = await pin([
      { path: "old", pinned: false },
      { path: "old/child", pinned: false },
      { path: "new", pinned: true, pinnedAt },
      { path: "new/child", pinned: true, pinnedAt }
    ]);
    expect(moved.map((tag) => tag.pinnedAt)).toEqual([null, null, pinnedAt, pinnedAt]);
    expect(moved.map((tag) => tag.seq)).toEqual([1, 2, 3, 4].map((step) => before + step));
    expect(await syncCounter()).toBe(before + 4);
  });

  it("refuses a readable name", async () => {
    const response = await call(pinTags, "/api/tags/pin", { cookie, body: { tags: [{ id: "work", sealedPath: "work", pinned: true }] } });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "TAG_INVALID" });
  });
});
