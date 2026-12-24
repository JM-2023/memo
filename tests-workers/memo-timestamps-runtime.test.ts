import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MemoJson } from "../functions/api/_utils/memos";
import { onRequestDelete as deleteMemo, onRequestPut as putMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { call, clearDatabase, fakeSealed, signedInNotebook } from "./notebook";

const MEMO_ID = "timestamp-contract-memo";
const PATH = `/api/memos/${MEMO_ID}`;
const params = { id: MEMO_ID };

beforeEach(clearDatabase);

describe("memo timestamp contract", () => {
  it("keeps created_at immutable and changes updated_at only for content or attachment edits", async () => {
    const { cookie } = await signedInNotebook();

    const createdResponse = await call(createMemo, "/api/memos", { cookie, body: { id: MEMO_ID, content: fakeSealed() } });
    expect(createdResponse.status).toBe(200);
    const created = (await createdResponse.json()) as { memo: MemoJson };
    expect(created.memo.updatedAt).toBe(created.memo.createdAt);

    const originalSentAt = "2020-01-02T03:04:05.000Z";
    await env.DB
      .prepare("UPDATE memos SET created_at = ?, updated_at = ? WHERE id = ?")
      .bind(originalSentAt, originalSentAt, MEMO_ID)
      .run();

    const editResponse = await call(putMemo, PATH, { method: "PUT", cookie, params, body: { expectedSeq: created.memo.seq, content: fakeSealed(60) } });
    expect(editResponse.status).toBe(200);
    const edited = (await editResponse.json()) as { memo: MemoJson };
    expect(edited.memo.createdAt).toBe(originalSentAt);
    expect(edited.memo.updatedAt).not.toBe(originalSentAt);
    const lastEditedAt = edited.memo.updatedAt;

    const pinResponse = await call(putMemo, PATH, { method: "PUT", cookie, params, body: { expectedSeq: edited.memo.seq, pinned: true } });
    expect(pinResponse.status).toBe(200);
    const pinned = (await pinResponse.json()) as { memoPatch: { seq: number } };

    const trashResponse = await call(deleteMemo, `${PATH}?expectedSeq=${pinned.memoPatch.seq}`, { method: "DELETE", cookie, params });
    expect(trashResponse.status).toBe(200);
    const trashed = (await trashResponse.json()) as { memo: MemoJson };

    const restoreResponse = await call(putMemo, PATH, { method: "PUT", cookie, params, body: { expectedSeq: trashed.memo.seq, restore: true } });
    expect(restoreResponse.status).toBe(200);

    const stored = await env.DB
      .prepare("SELECT created_at, updated_at FROM memos WHERE id = ?")
      .bind(MEMO_ID)
      .first<{ created_at: string; updated_at: string }>();
    expect(stored).toEqual({ created_at: originalSentAt, updated_at: lastEditedAt });
  });
});
