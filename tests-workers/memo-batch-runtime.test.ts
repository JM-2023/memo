import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MemoJson } from "../functions/api/_utils/memos";
import { MAX_BATCH_ITEMS, MAX_REWRITE_ITEMS, onRequestPost as batch, type MemoBatchResult } from "../functions/api/memos/batch";
import { onRequestDelete as deleteMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import type { NotebookKeys } from "../src/lib/e2ee";
import { call, clearDatabase, openText, sealText, signedInNotebook, syncCounter as counter } from "./notebook";

let cookie = "";
let keys: NotebookKeys;

async function create(name: string, text: string): Promise<MemoJson> {
  const id = `batch-${name}`;
  const response = await call(createMemo, "/api/memos", { cookie, body: { id, content: await sealText(keys, id, text), images: [] } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { memo: MemoJson }).memo;
}

async function runBatch(body: unknown): Promise<{ status: number; data: MemoBatchResult & { code?: string } }> {
  const response = await call(batch, "/api/memos/batch", { cookie, body });
  return { status: response.status, data: (await response.json()) as MemoBatchResult & { code?: string } };
}

const item = (memo: MemoJson, expectedSeq = memo.seq) => ({ id: memo.id, expectedSeq });

beforeEach(async () => {
  await clearDatabase();
  ({ cookie, keys } = await signedInNotebook());
});

describe("POST /api/memos/batch", () => {
  it("trashes and restores many memos in one request, one seq each, reporting conflicts per item", async () => {
    const a = await create("a", "first");
    const b = await create("b", "second");
    const stale = await create("c", "third");
    const before = await counter();

    const trashed = await runBatch({ op: "trash", items: [item(a), item(b), item(stale, stale.seq - 1), { id: `batch-gone`, expectedSeq: 1 }] });
    expect(trashed.status).toBe(200);
    expect(trashed.data.failed).toEqual([
      { id: stale.id, code: "VERSION_CONFLICT" },
      { id: `batch-gone`, code: "MEMO_NOT_FOUND" }
    ]);
    expect(trashed.data.patches.map((patch) => patch.id)).toEqual([a.id, b.id]);
    expect(trashed.data.patches.every((patch) => patch.deletedAt !== null)).toBe(true);
    expect(new Set(trashed.data.patches.map((patch) => patch.seq))).toEqual(new Set([before + 1, before + 2]));
    expect(await counter()).toBe(before + 2);
    const staleRow = await env.DB.prepare("SELECT deleted_at, seq FROM memos WHERE id = ?").bind(stale.id).first();
    expect(staleRow).toEqual({ deleted_at: null, seq: stale.seq });

    // Replaying at the new versions is an idempotent no-op that claims nothing.
    const replay = await runBatch({ op: "trash", items: trashed.data.patches.map((patch) => ({ id: patch.id, expectedSeq: patch.seq })) });
    expect(replay.data.patches).toEqual(trashed.data.patches);
    expect(await counter()).toBe(before + 2);

    const restored = await runBatch({ op: "restore", items: trashed.data.patches.map((patch) => ({ id: patch.id, expectedSeq: patch.seq })) });
    expect(restored.data.failed).toEqual([]);
    expect(restored.data.patches.map((patch) => patch.deletedAt)).toEqual([null, null]);
    expect(await counter()).toBe(before + 4);
  });

  it("purges only trashed memos, leaving tombstones and answering replays from them", async () => {
    const live = await create("live", "keep");
    const doomed = await create("doomed", "bye");
    const trashResponse = await call(deleteMemo, `/api/memos/${doomed.id}?expectedSeq=${doomed.seq}`, { method: "DELETE", cookie, params: { id: doomed.id } });
    const trashedDoomed = ((await trashResponse.json()) as { memo: MemoJson }).memo;
    await env.DB
      .prepare("INSERT INTO memo_images (id, memo_id, mime, format, sealed_meta, data_base64, created_at) VALUES (?, ?, '', 'e2e1', '', 'AQ==', ?)")
      .bind(`batch-img`, doomed.id, trashedDoomed.createdAt)
      .run();

    const purged = await runBatch({ op: "purge", items: [item(trashedDoomed), item(live)] });
    expect(purged.data.failed).toEqual([{ id: live.id, code: "MEMO_NOT_TRASHED" }]);
    expect(purged.data.purged.map((row) => row.id)).toEqual([doomed.id]);
    await expect(env.DB.prepare("SELECT id FROM memos WHERE id = ?").bind(doomed.id).first()).resolves.toBeNull();
    await expect(env.DB.prepare("SELECT id FROM memo_images WHERE memo_id = ?").bind(doomed.id).first()).resolves.toBeNull();

    const replay = await runBatch({ op: "purge", items: [item(trashedDoomed)] });
    expect(replay.data.purged).toEqual(purged.data.purged);
  });

  it("replaces several texts at once and hands back the memos it could not", async () => {
    const one = await create("one", "A thought");
    const two = await create("two", "Another");
    const edited = await create("edited", "Edited elsewhere");
    const binned = await create("binned", "Old");
    await call(deleteMemo, `/api/memos/${binned.id}?expectedSeq=${binned.seq}`, { method: "DELETE", cookie, params: { id: binned.id } });
    const rewrite = async (memo: MemoJson, expectedSeq = memo.seq) => ({
      ...item(memo, expectedSeq),
      content: await sealText(keys, memo.id, `${await openText(keys, memo)}\n#work`)
    });

    const result = await runBatch({
      op: "rewrite",
      items: [await rewrite(one), await rewrite(two), await rewrite(edited, edited.seq - 1), await rewrite(binned), { ...(await rewrite(one)), id: "batch-gone" }]
    });
    expect(result.status).toBe(200);
    expect(result.data.written.map((row) => row.id)).toEqual([one.id, two.id]);
    expect(result.data.written[0].seq).not.toBe(result.data.written[1].seq);
    expect(result.data.failed).toEqual([
      { id: binned.id, code: "MEMO_TRASHED" },
      { id: "batch-gone", code: "MEMO_NOT_FOUND" }
    ]);
    // The caller's copy was older: the current memo comes back to start from.
    expect(result.data.stale).toEqual([edited]);
    const stored = await env.DB.prepare("SELECT content, seq FROM memos WHERE id = ?").bind(one.id).first<{ content: string; seq: number }>();
    expect(stored?.seq).toBe(result.data.written[0].seq);
    await expect(openText(keys, { id: one.id, content: stored!.content })).resolves.toBe("A thought\n#work");

    // Renaming a tag reaches into Trash, and leaves the memo there.
    const trashed = await env.DB.prepare("SELECT seq FROM memos WHERE id = ?").bind(binned.id).first<{ seq: number }>();
    const reached = await runBatch({ op: "rewrite", trashedToo: true, items: [await rewrite(binned, trashed!.seq)] });
    expect(reached.data.written.map((row) => row.id)).toEqual([binned.id]);
    await expect(env.DB.prepare("SELECT deleted_at IS NOT NULL AS trashed FROM memos WHERE id = ?").bind(binned.id).first()).resolves.toEqual({
      trashed: 1
    });
  });

  it("rejects unknown operations, oversized batches and readable text", async () => {
    const memo = await create("x", "x");
    expect((await runBatch({ op: "pin", items: [item(memo)] })).status).toBe(400);
    const many = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `batch-${index}`, expectedSeq: 1 }));
    expect((await runBatch({ op: "trash", items: many(MAX_BATCH_ITEMS + 1) })).status).toBe(400);
    expect((await runBatch({ op: "rewrite", items: many(MAX_REWRITE_ITEMS + 1) })).status).toBe(400);
    expect((await runBatch({ op: "rewrite", items: [{ ...item(memo), content: "readable" }] })).data.code).toBe("NOT_ENCRYPTED");
  });
});
