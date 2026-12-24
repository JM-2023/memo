import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { TagMetaJson } from "../functions/api/_utils/memos";
import { onRequestGet as exportBackup } from "../functions/api/export";
import { onRequestPost as importBackup } from "../functions/api/import";
import { sealTagPath, tagIdOf } from "../src/lib/e2ee";
import { call, clearDatabase, fakeSealed, sealedImage, signedInNotebook, syncCounter as counter, type TestNotebook } from "./notebook";

const DATE = "2026-07-16T00:00:00.000Z";
let cookie = "";
let notebook: TestNotebook;

function memo(id: string, overrides: Record<string, unknown> = {}) {
  return { id, content: fakeSealed(), createdAt: DATE, updatedAt: DATE, pinnedAt: null, deletedAt: null, images: [], ...overrides };
}

async function pinnedTag(path: string) {
  const id = await tagIdOf(notebook.keys, path);
  return { id, sealedPath: await sealTagPath(notebook.keys, id, path), pinnedAt: DATE };
}

function importing(memos: unknown[], tags: unknown[] = []): Promise<Response> {
  return call(importBackup, "/api/import", { cookie, body: { memos, tags } });
}

interface ExportPage {
  exportedAt: string;
  memos: { id: string; images: { id: string; meta: string; data: string }[] }[];
  tags: TagMetaJson[];
  total: number | null;
  nextAfter: string | null;
}

function exporting(after?: string | null): Promise<Response> {
  return call(exportBackup, `/api/export${after ? `?after=${encodeURIComponent(after)}` : ""}`, { cookie });
}

beforeEach(async () => {
  await clearDatabase();
  const signedIn = await signedInNotebook();
  notebook = signedIn;
  cookie = signedIn.cookie;
});

describe("backup import throughput", () => {
  it("writes a 100-memo chunk set-wise with contiguous seqs in file order", async () => {
    const ids = Array.from({ length: 100 }, (_, index) => `bulk-${String(99 - index).padStart(3, "0")}`);
    // One memo already exists (skipped); one id left a tombstone behind.
    const first = await importing([memo(ids[10])]);
    await expect(first.json()).resolves.toEqual({ imported: 1, skipped: 0, images: 0 });
    await env.DB.prepare("INSERT INTO tombstones (id, seq) VALUES (?, 0)").bind(ids[20]).run();
    const before = await counter();

    const image = await sealedImage(notebook.keys, ids[30], "bulk-image", [1]);
    const response = await importing(
      ids.map((id, index) => memo(id, index === 30 ? { images: [image] } : {})),
      [await pinnedTag("work")]
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ imported: 99, skipped: 1, images: 1 });

    const rows = await env.DB
      .prepare("SELECT id, seq, content_format, created_at, pinned_at FROM memos WHERE seq > ? ORDER BY seq")
      .bind(before)
      .all<{ id: string; seq: number; content_format: string; created_at: string; pinned_at: string | null }>();
    expect(rows.results.map((row) => row.id)).toEqual(ids.filter((_, index) => index !== 10));
    expect(rows.results.map((row) => row.seq)).toEqual(Array.from({ length: 99 }, (_, index) => before + 1 + index));
    expect(rows.results[0]).toMatchObject({ created_at: "2026-07-16T00:00:00.000Z", pinned_at: null });
    // 99 memos + one pinned tag.
    expect(await counter()).toBe(before + 100);
    await expect(env.DB.prepare("SELECT id FROM tombstones WHERE id = ?").bind(ids[20]).first()).resolves.toBeNull();
    await expect(env.DB.prepare("SELECT memo_id FROM memo_images WHERE id = 'bulk-image'").first()).resolves.toEqual({
      memo_id: ids[30]
    });

    const retry = await importing(ids.map((id) => memo(id)));
    await expect(retry.json()).resolves.toEqual({ imported: 0, skipped: 100, images: 0 });
    expect(await counter()).toBe(before + 100);
  });

  it("splits text past the bound-value ceiling into several groups", async () => {
    const before = await counter();
    const memos = Array.from({ length: 20 }, (_, index) => memo(`long-${String(index).padStart(2, "0")}`, { content: fakeSealed(39_005) }));

    const response = await importing(memos);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ imported: 20, skipped: 0, images: 0 });
    const rows = await env.DB.prepare("SELECT id, seq, length(content) AS chars FROM memos ORDER BY seq").all<{ id: string; seq: number; chars: number }>();
    expect(rows.results.map((row) => row.id)).toEqual(memos.map((item) => item.id));
    expect(rows.results.map((row) => row.seq)).toEqual(Array.from({ length: 20 }, (_, index) => before + 1 + index));
    expect(rows.results.every((row) => row.chars === 39_005)).toBe(true);
  });

  it("still caps a chunk's memo count", async () => {
    const response = await importing(Array.from({ length: 101 }, (_, index) => memo(`cap-${index}`)));
    expect(response.status).toBe(413);
  });
});

describe("backup export pages", () => {
  async function seed(count: number): Promise<string[]> {
    const ids = Array.from({ length: count }, (_, index) => `page-${String(index).padStart(3, "0")}`);
    for (let start = 0; start < count; start += 100) {
      const response = await importing(ids.slice(start, start + 100).map((id) => memo(id)), start === 0 ? [await pinnedTag("pinned")] : []);
      expect(response.status).toBe(200);
    }
    return ids;
  }

  it("pages through every memo, with the tags and the total on the first page", async () => {
    const ids = await seed(119);
    await importing([memo("zz-photo", { images: [await sealedImage(notebook.keys, "zz-photo", "photo", [1, 2, 3])] })]);

    const pages: ExportPage[] = [];
    do {
      const response = await exporting(pages.at(-1)?.nextAfter);
      expect(response.status).toBe(200);
      pages.push((await response.json()) as ExportPage);
    } while (pages.at(-1)!.nextAfter && pages.length < 10);

    expect(pages.map((page) => page.memos.length)).toEqual([50, 50, 20]);
    expect(pages.map((page) => page.total)).toEqual([120, null, null]);
    expect(pages.map((page) => page.tags.length)).toEqual([1, 0, 0]);
    expect(pages.flatMap((page) => page.memos.map((item) => item.id))).toEqual([...ids, "zz-photo"]);
    expect(pages[2].memos.at(-1)!.images).toEqual([{ id: "photo", meta: expect.stringMatching(/^e2e1:/), data: expect.stringMatching(/^A/) }]);
    expect(new Set(pages.map((page) => page.exportedAt)).size).toBe(1);
  });

  it("refuses a later page once the notebook changed after the export began", async () => {
    const ids = await seed(51);
    const { nextAfter } = (await (await exporting()).json()) as ExportPage;
    expect(nextAfter).toBeTruthy();

    // Any mutation claims a seq in its own transaction; here, an edit of the
    // last memo — the one the second page would carry.
    await env.DB.batch([
      env.DB.prepare("UPDATE sync_counter SET n = n + 1 WHERE id = 1"),
      env.DB
        .prepare("UPDATE memos SET content = ?, seq = (SELECT n FROM sync_counter WHERE id = 1) WHERE id = ?")
        .bind(fakeSealed(60), ids[ids.length - 1])
    ]);
    const second = await exporting(nextAfter);
    expect(second.status).toBe(409);
    await expect(second.json()).resolves.toMatchObject({ code: "BACKUP_CHANGED" });
    // A fresh export reads the notebook as it now is.
    expect((await exporting()).status).toBe(200);
  });

  it("refuses a later page once the database history changed", async () => {
    await seed(51);
    const { nextAfter } = (await (await exporting()).json()) as ExportPage;
    const epoch = await env.DB.prepare("SELECT sync_epoch FROM sync_counter WHERE id = 1").first<{ sync_epoch: string }>();
    await env.DB.prepare("UPDATE sync_counter SET sync_epoch = 'replaced' WHERE id = 1").run();
    try {
      expect((await exporting(nextAfter)).status).toBe(409);
    } finally {
      await env.DB.prepare("UPDATE sync_counter SET sync_epoch = ? WHERE id = 1").bind(epoch?.sync_epoch ?? "").run();
    }
  });

  it("closes an empty notebook in one page", async () => {
    await expect((await exporting()).json()).resolves.toMatchObject({ memos: [], tags: [], total: 0, nextAfter: null });
  });
});
