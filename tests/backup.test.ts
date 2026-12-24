import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, exportData, importDataInChunks, isTransientImportFailure, pinTag, type BackupItem, type BackupMemo } from "../src/lib/api";
import { BackupFormatError, BackupScanner, inspectBackup, readBackupItems } from "../src/lib/backupFile";
import { memoKeyOf, openImage, openMemoText, fromBase64, type NotebookKeys } from "../src/lib/e2ee";
import { openTags, type WireImage, type WireTag } from "../src/lib/wire";
import { openTestVault, sealedImage, sealedMemo, sealedTag } from "./notebook";

let keys: NotebookKeys;
beforeEach(async () => {
  keys = await openTestVault();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function memo(id: string, overrides: Partial<BackupMemo> = {}): BackupMemo {
  return {
    id,
    content: `memo ${id}`,
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
    pinnedAt: null,
    deletedAt: null,
    images: [],
    ...overrides
  };
}

/** Feed `text` to a scanner in runs of `size` chars, collecting parsed elements. */
function scan(text: string, size: number) {
  const scanner = new BackupScanner();
  const items: { kind: string; value: unknown }[] = [];
  for (let offset = 0; offset < text.length; offset += size) {
    for (const element of scanner.push(text.slice(offset, offset + size))) items.push({ kind: element.kind, value: JSON.parse(element.json) });
  }
  scanner.finish();
  return items;
}

describe("backup file reader", () => {
  const tricky = {
    // Escapes, brackets and commas inside strings, nested values, and a
    // header that sits after the arrays.
    memos: [
      memo("a", { content: 'quote " backslash \\ ] } , [ { "' }),
      memo("b", { content: "line\nbreak \\\" end\\\\", images: [{ id: "i", mime: "image/png", width: 1, height: 1, dataBase64: "AQ==" }] }),
      memo("c", { content: "中文 😀 \u0001" })
    ],
    nested: { memos: [{ id: "not-a-memo" }], list: [[1, 2], { x: "]" }] },
    tags: [{ path: "work/项目", pinnedAt: "2026-07-16T00:00:00.000Z" }],
    hasMore: false,
    format: "memo-backup",
    version: 1
  };

  it("reads every element at any chunk boundary, in any key order", () => {
    const text = JSON.stringify(tricky, null, 1);
    const expected = [
      ...tricky.memos.map((value) => ({ kind: "memo", value })),
      ...tricky.tags.map((value) => ({ kind: "tag", value }))
    ];
    for (const size of [1, 2, 3, 7, 64, text.length]) expect(scan(text, size)).toEqual(expected);
  });

  it("matches JSON.parse on the shipped demo notebook", async () => {
    const text = readFileSync(new URL("../docs/demo/notebook.json", import.meta.url), "utf8");
    const parsed = JSON.parse(text) as { memos: BackupMemo[]; tags: unknown[] };
    const items: BackupItem[] = [];
    for await (const item of readBackupItems(new Blob([text]))) items.push(item);
    expect(items.filter((item) => item.kind === "memo").map((item) => (item.kind === "memo" ? item.memo : null))).toEqual(parsed.memos);
    expect(items.filter((item) => item.kind === "tag").map((item) => (item.kind === "tag" ? item.tag : null))).toEqual(parsed.tags);
    await expect(inspectBackup(new Blob([text]))).resolves.toEqual({
      memoCount: parsed.memos.length,
      imageCount: parsed.memos.reduce((sum, item) => sum + item.images.length, 0)
    });
  });

  it("rejects files that are not a complete backup-v1 object", async () => {
    const cases = [
      "not json",
      "[]",
      JSON.stringify({ format: "memo-backup", version: 2, memos: [] }),
      JSON.stringify({ format: "other", version: 1, memos: [] }),
      JSON.stringify({ format: "memo-backup", version: 1 }),
      JSON.stringify({ format: "memo-backup", version: 1, memos: [] }).slice(0, -1),
      `${JSON.stringify({ format: "memo-backup", version: 1, memos: [] })} {}`,
      JSON.stringify({ format: "memo-backup", version: 1, memos: [1] })
    ];
    for (const text of cases) await expect(inspectBackup(new Blob([text]))).rejects.toBeInstanceOf(BackupFormatError);
  });
});

interface ImportBody {
  memos: (Omit<BackupMemo, "images"> & { images: WireImage[] })[];
  tags: Omit<WireTag, "seq">[];
}

function importFetch(results: (body: ImportBody) => unknown = (body) => ({ imported: body.memos.length, skipped: 0, images: 0 })) {
  const bodies: ImportBody[] = [];
  const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as ImportBody;
    bodies.push(body);
    return new Response(JSON.stringify(results(body)), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return bodies;
}

describe("chunked import", () => {
  it.each(["界".repeat(43), "a//b"])("can restore and unpin a legacy tag (%s)", async (path) => {
    const pinnedAt = "2026-07-16T00:00:00.000Z";
    const tag = await sealedTag(keys, path, pinnedAt);
    vi.stubGlobal("fetch", async () => Response.json({ memos: [], tags: [tag], exportedAt: pinnedAt, total: 0, nextAfter: null }));
    const file = await exportData();
    keys = await openTestVault();
    const bodies = importFetch();
    await importDataInChunks(readBackupItems(file));
    expect(bodies).toHaveLength(1);
    expect(await openTags(keys, bodies[0].tags as WireTag[])).toMatchObject([{ path, pinnedAt }]);

    const send = vi.fn(async (_url: string, init: RequestInit) => {
      const [pin] = JSON.parse(String(init.body)).tags;
      return Response.json({ tags: [{ ...pin, pinnedAt: pin.pinned ? pinnedAt : null, seq: 1 }] });
    });
    vi.stubGlobal("fetch", send);
    await expect(pinTag(path, true)).rejects.toMatchObject({ code: "TAG_INVALID" });
    expect(send).not.toHaveBeenCalled();
    await expect(pinTag(path, false)).resolves.toMatchObject({ tag: { path, pinnedAt: null } });
    await expect(pinTag("界".repeat(42) + "ab", true)).resolves.toMatchObject({ tag: { pinnedAt } });
  });

  it("packs text memos a hundred to a request and reports progress", async () => {
    const bodies = importFetch((body) => ({ imported: body.memos.length - 1, skipped: 1, images: 0 }));
    const items: BackupItem[] = Array.from({ length: 250 }, (_, index) => ({ kind: "memo", memo: memo(`m${index}`) }));
    items.push({ kind: "tag", tag: { path: "work", pinnedAt: "2026-07-16T00:00:00.000Z" } });
    const progress = vi.fn();

    await expect(importDataInChunks(items, { onProgress: progress })).resolves.toEqual({ imported: 247, skipped: 3, images: 0 });
    expect(bodies.map((body) => [body.memos.length, body.tags.length])).toEqual([
      [100, 0],
      [100, 0],
      [50, 1]
    ]);
    expect(progress.mock.calls.map(([value]) => value.done)).toEqual([100, 200, 250]);
  });

  it("seals every memo, image and tag before it is sent", async () => {
    const bodies = importFetch();
    await importDataInChunks([
      { kind: "memo", memo: memo("a", { content: "secret #plan", images: [{ id: "i", mime: "image/png", width: 3, height: 2, dataBase64: "AQID" }] }) },
      { kind: "tag", tag: { path: "plan", pinnedAt: "2026-07-16T00:00:00.000Z" } }
    ]);
    expect(JSON.stringify(bodies)).not.toMatch(/secret|plan|image\/png|AQID"/);
    const [sent] = bodies[0].memos;
    const key = await memoKeyOf(keys, "a");
    await expect(openMemoText(key, "a", sent.content)).resolves.toBe("secret #plan");
    expect(await openImage(key, "i", "full", fromBase64(sent.images[0].data))).toEqual({ mime: "image/png", bytes: new Uint8Array([1, 2, 3]) });
    await expect(openTags(keys, bodies[0].tags as WireTag[])).resolves.toMatchObject([{ path: "plan" }]);
  });

  it("refuses what a memo written in the app could not be, and skips a pin it cannot use", async () => {
    const bodies = importFetch();
    const image = { id: "i", mime: "image/png", width: 1, height: 1, dataBase64: "AQID" };
    const refused = async (broken: Partial<BackupMemo>, code: string) =>
      expect(importDataInChunks([{ kind: "memo", memo: memo("x", broken) }])).rejects.toMatchObject({ code, status: 400 });
    await refused({ id: "not an id" }, "BACKUP_MEMO_INVALID");
    await refused({ content: "   " }, "BACKUP_MEMO_INVALID");
    await refused({ content: "x".repeat(40_001) }, "MEMO_CONTENT_TOO_LONG");
    await refused({ images: [image, image] }, "BACKUP_IMAGE_INVALID");
    await refused({ images: [{ ...image, dataBase64: "not/base64!" }] }, "BACKUP_IMAGE_INVALID");
    await refused({ images: [{ ...image, mime: "image/svg+xml" }] }, "IMAGE_TYPE_UNSUPPORTED");
    await refused({ images: Array.from({ length: 10 }, (_, index) => ({ ...image, id: `i${index}` })) }, "IMAGE_LIMIT_EXCEEDED");
    await importDataInChunks([
      { kind: "tag", tag: { path: "bad tag", pinnedAt: "2026-07-16T00:00:00.000Z" } },
      { kind: "tag", tag: { path: "界".repeat(300), pinnedAt: "2026-07-16T00:00:00.000Z" } },
      { kind: "tag", tag: { path: "work", pinnedAt: null } }
    ]);
    expect(bodies).toHaveLength(0);
  });

  it("budgets one statement per image and bounds text and image weight", async () => {
    const bodies = importFetch();
    const image = { id: "x", mime: "image/png", width: 1, height: 1, dataBase64: "AQ==" };
    const withImages: BackupItem[] = Array.from({ length: 40 }, (_, index) => ({ kind: "memo", memo: memo(`i${index}`, { images: [{ ...image, id: `img${index}` }] }) }));
    await importDataInChunks(withImages);
    // 35 statements: three shared text statements + one per image.
    expect(bodies.map((body) => body.memos.length)).toEqual([32, 8]);

    bodies.length = 0;
    const long: BackupItem[] = Array.from({ length: 5 }, (_, index) => ({ kind: "memo", memo: memo(`l${index}`, { content: "x".repeat(40_000) }) }));
    await importDataInChunks(long);
    expect(bodies.map((body) => body.memos.length)).toEqual([2, 2, 1]);

    bodies.length = 0;
    const heavy: BackupItem[] = Array.from({ length: 3 }, (_, index) => ({ kind: "memo", memo: memo(`h${index}`, { images: [{ ...image, id: `heavy${index}`, dataBase64: "A".repeat(100) }] }) }));
    await importDataInChunks(heavy, { maxBase64Chars: 250 });
    expect(bodies.map((body) => body.memos.length)).toEqual([2, 1]);
  });

  it("stops between chunks once aborted, keeping the totals of what was sent", async () => {
    const controller = new AbortController();
    const bodies = importFetch();
    const items: BackupItem[] = Array.from({ length: 300 }, (_, index) => ({ kind: "memo", memo: memo(`s${index}`) }));
    const progress = vi.fn(() => controller.abort());

    await expect(importDataInChunks(items, { signal: controller.signal, onProgress: progress })).rejects.toMatchObject({ name: "AbortError" });
    expect(bodies).toHaveLength(1);
    expect(progress).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for an empty backup", async () => {
    const bodies = importFetch();
    await expect(importDataInChunks([])).resolves.toEqual({ imported: 0, skipped: 0, images: 0 });
    expect(bodies).toHaveLength(0);
  });
});

describe("paged export", () => {
  interface Page {
    memos: unknown[];
    tags?: WireTag[];
    total?: number | null;
    nextAfter?: string | null;
  }
  function exportFetch(pages: Page[]) {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        urls.push(String(input));
        return new Response(JSON.stringify({ exportedAt: "t", tags: [], total: null, nextAfter: null, ...pages[urls.length - 1] }));
      })
    );
    return urls;
  }

  it("opens every page into one readable file and counts progress", async () => {
    const photo = await sealedImage(keys, "b", "i", [1, 2, 3], "image/jpeg");
    const urls = exportFetch([
      {
        memos: [await sealedMemo(keys, { id: "a", content: "first 笔记" })],
        tags: [await sealedTag(keys, "work/项目", "2026-07-16T00:00:00.000Z")],
        total: 2,
        nextAfter: "c 1"
      },
      { memos: [{ ...(await sealedMemo(keys, { id: "b", content: "", deletedAt: "2026-01-02T00:00:00.000Z" })), images: [photo] }] }
    ]);
    const progress = vi.fn();

    const blob = await exportData({ onProgress: progress });
    expect(urls).toEqual(["/api/export", "/api/export?after=c%201"]);
    const stamps = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", pinnedAt: null };
    expect(JSON.parse(await blob.text())).toEqual({
      format: "memo-backup",
      version: 1,
      exportedAt: "t",
      tags: [{ path: "work/项目", pinnedAt: "2026-07-16T00:00:00.000Z" }],
      memos: [
        { id: "a", content: "first 笔记", ...stamps, deletedAt: null, images: [] },
        { id: "b", content: "", ...stamps, deletedAt: "2026-01-02T00:00:00.000Z", images: [{ id: "i", mime: "image/jpeg", width: 1, height: 1, dataBase64: "AQID" }] }
      ]
    });
    expect(blob.type).toBe("application/json");
    expect(progress.mock.calls.map(([value]) => value)).toEqual([
      { done: 1, total: 2 },
      { done: 2, total: 2 }
    ]);
  });

  it("reports once the memos the import would refuse, and those left out because they did not open", async () => {
    const strangers = await openTestVault();
    keys = await openTestVault();
    const pages: Page[] = [
      { memos: await Promise.all(["a", "b"].map((id) => sealedMemo(keys, { id, content: " " }))), total: 6, nextAfter: "c1" },
      {
        memos: [
          ...(await Promise.all(["c", "d"].map((id) => sealedMemo(keys, { id, content: "x".repeat(40_001) })))),
          await sealedMemo(strangers, { id: "e", content: "sealed for someone else" }),
          await sealedMemo(keys, { id: "f", content: "fine" })
        ]
      }
    ];
    exportFetch(pages);
    const onUnrestorable = vi.fn();
    const onUnreadable = vi.fn();
    const blob = await exportData({ onUnrestorable, onUnreadable });
    expect(onUnrestorable.mock.calls).toEqual([[{ count: 4, ids: ["a", "b", "c"] }]]);
    expect(onUnreadable.mock.calls).toEqual([[1]]);
    expect((JSON.parse(await blob.text()) as { memos: { id: string }[] }).memos.map((item) => item.id)).toEqual(["a", "b", "c", "d", "f"]);

    exportFetch([{ memos: [], total: 0 }]);
    const quiet = vi.fn();
    await exportData({ onUnrestorable: quiet, onUnreadable: quiet });
    expect(quiet).not.toHaveBeenCalled();
  });

  it("refuses an answer in another format instead of saving a file without its memos", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"format":"memo-backup","version":1,"memos":[{"id":"a"}],"tags":[]}')));
    await expect(exportData()).rejects.toMatchObject({ name: "ApiError", code: "EXPORT_FORMAT_UNSUPPORTED" });
  });

  it("refuses a cursor that does not advance and honours a stop", async () => {
    exportFetch([
      { memos: [], total: 1, nextAfter: "same" },
      { memos: [], nextAfter: "same" }
    ]);
    await expect(exportData()).rejects.toThrow("did not advance");

    const controller = new AbortController();
    exportFetch([{ memos: [], total: 1, nextAfter: "next" }]);
    await expect(exportData({ signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("import failure kinds", () => {
  it("treats network, timeout, rate-limit and server failures as worth a rerun, and chunk rejections as not", () => {
    expect(isTransientImportFailure(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransientImportFailure(new ApiError("NETWORK_ERROR", 0, "unreachable"))).toBe(true);
    expect(isTransientImportFailure(new ApiError("REQUEST_TIMEOUT", 408, "slow"))).toBe(true);
    expect(isTransientImportFailure(new ApiError("REQUEST_FAILED", 429, "busy"))).toBe(true);
    expect(isTransientImportFailure(new ApiError("REQUEST_FAILED", 502, "Request failed (502)"))).toBe(true);
    expect(isTransientImportFailure(new ApiError("INTERNAL_ERROR", 500, "boom"))).toBe(true);

    expect(isTransientImportFailure(new ApiError("BACKUP_MEMO_INVALID", 400, "bad memo"))).toBe(false);
    expect(isTransientImportFailure(new ApiError("BACKUP_IMAGE_INVALID", 409, "taken"))).toBe(false);
    expect(isTransientImportFailure(new ApiError("MEMO_CONTENT_TOO_LONG", 400, "long"))).toBe(false);
    expect(isTransientImportFailure(new BackupFormatError())).toBe(false);
  });

  it("counts a connection dropped mid-import as worth a rerun", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const failure = await importDataInChunks([{ kind: "memo", memo: memo("n1") }]).catch((cause: unknown) => cause);
    expect(failure).toMatchObject({ code: "NETWORK_ERROR", status: 0 });
    expect(isTransientImportFailure(failure)).toBe(true);
  });
});
