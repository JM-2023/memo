import { beforeEach, describe, expect, it } from "vitest";
import type { AppEnv } from "../functions/api/_utils/types";
import { onRequestDelete as trashMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { databaseLimitBytes, onRequestGet as getStorage, type StorageReportJson } from "../functions/api/storage";
import { appEnv, call, clearDatabase, context, fakeSealed, ORIGIN, signedInNotebook, storeAsBase64 } from "./notebook";

const ORIGINAL = `AQ${"A".repeat(78)}`;
const PREVIEW = `AQ${"A".repeat(42)}`;
const TEXT = fakeSealed(65);

async function report(overrides: Partial<AppEnv> = {}): Promise<StorageReportJson> {
  const response = await getStorage(context(new Request(`${ORIGIN}/api/storage`, { headers: { Cookie: cookie } }), {}, { ...appEnv, ...overrides }));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return (await response.json()) as StorageReportJson;
}

let cookie = "";

beforeEach(async () => {
  await clearDatabase();
  cookie = (await signedInNotebook()).cookie;
});

describe("storage report", () => {
  it("needs a session", async () => {
    const response = await call(getStorage, "/api/storage");
    expect(response.status).toBe(401);
  });

  it("measures text in bytes and attachments as stored, split between notes and Trash", async () => {
    const image = (id: string, thumb?: string) => ({ id, data: ORIGINAL, meta: fakeSealed(), thumb });
    const created = await call(createMemo, "/api/memos", {
      cookie,
      body: { id: "storage-a", content: TEXT, images: [image("storage-img-1", PREVIEW), image("storage-img-2")] }
    });
    expect(created.status).toBe(200);
    // One row as an earlier release stored it: its text is what fills the file.
    await storeAsBase64(image("storage-img-1", PREVIEW));
    const trashed = await call(createMemo, "/api/memos", { cookie, body: { id: "storage-b", content: TEXT, images: [image("storage-img-3")] } });
    const { memo } = (await trashed.json()) as { memo: { seq: number } };
    const moved = await call(trashMemo, `/api/memos/storage-b?expectedSeq=${memo.seq}`, { method: "DELETE", cookie, params: { id: "storage-b" } });
    expect(moved.status).toBe(200);

    const result = await report();
    expect(result.notes).toEqual({ memos: 1, textBytes: 65, images: 2, imageBytes: 80 + 44 + 60 });
    expect(result.trash).toEqual({ memos: 1, textBytes: 65, images: 1, imageBytes: 60 });
    expect(result.images).toEqual([
      { id: "storage-img-1", memoId: "storage-a", bytes: 124 },
      { id: "storage-img-2", memoId: "storage-a", bytes: 60 },
      { id: "storage-img-3", memoId: "storage-b", bytes: 60 }
    ]);
    expect(result.trashMemos).toEqual([{ id: "storage-b", bytes: 65 + 60 }]);
    // The runtime reports the file's real size, which holds far more than the content.
    expect(result.database.bytes).toBeGreaterThan(500);
    expect(result.database.limitBytes).toBe(500_000_000);
    expect(Number.isNaN(Date.parse(result.measuredAt))).toBe(false);
  });

  it("answers for an empty notebook", async () => {
    const result = await report();
    expect(result.notes).toEqual({ memos: 0, textBytes: 0, images: 0, imageBytes: 0 });
    expect(result.trash).toEqual({ memos: 0, textBytes: 0, images: 0, imageBytes: 0 });
    expect(result.images).toEqual([]);
    expect(result.trashMemos).toEqual([]);
  });

  it("takes the ceiling from D1_DATABASE_LIMIT_MB and ignores nonsense", async () => {
    expect((await report({ D1_DATABASE_LIMIT_MB: "10000" })).database.limitBytes).toBe(10_000_000_000);
    expect(databaseLimitBytes({ D1_DATABASE_LIMIT_MB: "lots" })).toBe(500_000_000);
    expect(databaseLimitBytes({ D1_DATABASE_LIMIT_MB: "-5" })).toBe(500_000_000);
    expect(databaseLimitBytes({})).toBe(500_000_000);
  });
});
