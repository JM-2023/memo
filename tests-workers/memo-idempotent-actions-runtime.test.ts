import { beforeEach, describe, expect, it } from "vitest";
import type { MemoJson } from "../functions/api/_utils/memos";
import { onRequestDelete as deleteMemo, onRequestPut as putMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { call, clearDatabase, fakeSealed, signedInNotebook } from "./notebook";

const MEMO_ID = "idempotent-memo";
const DRAFT = fakeSealed();

function put(cookie: string, body: unknown): Promise<Response> {
  return call(putMemo, `/api/memos/${MEMO_ID}`, { method: "PUT", cookie, body, params: { id: MEMO_ID } });
}

function trash(cookie: string, expectedSeq: number): Promise<Response> {
  return call(deleteMemo, `/api/memos/${MEMO_ID}?expectedSeq=${expectedSeq}`, { method: "DELETE", cookie, params: { id: MEMO_ID } });
}

beforeEach(clearDatabase);

async function setup(): Promise<{ cookie: string; created: MemoJson }> {
  const { cookie } = await signedInNotebook();
  const response = await call(createMemo, "/api/memos", { cookie, body: { id: MEMO_ID, content: DRAFT } });
  expect(response.status).toBe(200);
  return { cookie, created: ((await response.json()) as { memo: MemoJson }).memo };
}

describe("repeated memo actions", () => {
  it("answers a stale repeat pin with the current memo instead of a conflict", async () => {
    const { cookie, created } = await setup();
    const first = await put(cookie, { expectedSeq: created.seq, pinned: true });
    expect(first.status).toBe(200);
    const pinned = (await first.json()) as { memoPatch: { pinnedAt: string; seq: number } };

    const repeat = await put(cookie, { expectedSeq: created.seq, pinned: true });
    expect(repeat.status).toBe(200);
    const body = (await repeat.json()) as { memo?: MemoJson; memoPatch?: unknown };
    expect(body.memoPatch).toBeUndefined();
    expect(body.memo?.seq).toBe(pinned.memoPatch.seq);
    expect(body.memo?.pinnedAt).toBe(pinned.memoPatch.pinnedAt);
    expect(body.memo?.content).toBe(DRAFT);

    // A stale request that would change the state still conflicts.
    const staleUnpin = await put(cookie, { expectedSeq: created.seq, pinned: false });
    expect(staleUnpin.status).toBe(409);
  });

  it("treats a second trip to Trash and a second restore as done", async () => {
    const { cookie, created } = await setup();
    const trashed = await trash(cookie, created.seq);
    expect(trashed.status).toBe(200);
    const trashedMemo = ((await trashed.json()) as { memo: MemoJson }).memo;

    const repeatTrash = await trash(cookie, created.seq);
    expect(repeatTrash.status).toBe(200);
    expect(((await repeatTrash.json()) as { memo: MemoJson }).memo.seq).toBe(trashedMemo.seq);

    const restored = await put(cookie, { expectedSeq: trashedMemo.seq, restore: true });
    expect(restored.status).toBe(200);
    const restoredMemo = ((await restored.json()) as { memo: MemoJson }).memo;
    expect(restoredMemo.deletedAt).toBeNull();

    const repeatRestore = await put(cookie, { expectedSeq: trashedMemo.seq, restore: true });
    expect(repeatRestore.status).toBe(200);
    expect(((await repeatRestore.json()) as { memo: MemoJson }).memo.seq).toBe(restoredMemo.seq);

    // A stale trash of a memo that has since come back still conflicts.
    const staleTrash = await trash(cookie, created.seq);
    expect(staleTrash.status).toBe(409);
  });
});
