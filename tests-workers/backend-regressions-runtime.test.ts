import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_IMAGES_PER_MEMO, type MemoJson } from "../functions/api/_utils/memos";
import { onRequestPost as importBackup } from "../functions/api/import";
import { onRequestDelete as deleteMemo, onRequestPut as updateMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { memoKeyBytes, randomBytes, sealMemoText, sealToInbox, importMemoKey } from "../src/lib/e2ee";
import { call, clearDatabase, openText, sealedImage, sealText, signedInNotebook, type TestNotebook } from "./notebook";

let cookie = "";
let notebook: TestNotebook;

beforeEach(async () => {
  await clearDatabase();
  const signedIn = await signedInNotebook();
  notebook = signedIn;
  cookie = signedIn.cookie;
});

async function create(id: string, content = "original", images: unknown[] = []): Promise<MemoJson> {
  const response = await call(createMemo, "/api/memos", { cookie, body: { id, content: await sealText(notebook.keys, id, content), images } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { memo: MemoJson }).memo;
}

function update(id: string, body: unknown): Promise<Response> {
  return call(updateMemo, `/api/memos/${id}`, { method: "PUT", cookie, params: { id }, body });
}

async function importMemo(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    content: await sealText(notebook.keys, id, "imported"),
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
    pinnedAt: null,
    deletedAt: null,
    images: [],
    ...overrides
  };
}

const importing = (memos: unknown[]) => call(importBackup, "/api/import", { cookie, body: { memos, tags: [] } });
const image = (memoId: string, id: string) => sealedImage(notebook.keys, memoId, id, [1]);

async function codeOf(response: Response): Promise<string> {
  return ((await response.json()) as { code: string }).code;
}

describe("only ciphertext is stored", () => {
  it("refuses readable text on every way in, and leaves what is there alone", async () => {
    const existing = await create("sealed-memo");
    const refused = [
      await call(createMemo, "/api/memos", { cookie, body: { id: "plain", content: "a readable memo", images: [] } }),
      // The format the server used to encrypt with, and a prefix with nothing sealed behind it.
      await call(createMemo, "/api/memos", { cookie, body: { id: "plain", content: `enc1:${"A".repeat(44)}`, images: [] } }),
      await call(createMemo, "/api/memos", { cookie, body: { id: "plain", content: "e2e1:hello there", images: [] } }),
      await update(existing.id, { expectedSeq: existing.seq, content: "a readable edit" }),
      await importing([await importMemo("plain", { content: "a readable import" })])
    ];
    for (const response of refused) {
      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe("NOT_ENCRYPTED");
    }
    const rows = await env.DB.prepare("SELECT id, content, content_format FROM memos").all();
    expect(rows.results).toEqual([{ id: existing.id, content: existing.content, content_format: "e2e1" }]);
  });

  it("refuses an edit sealed with another key than the memo's", async () => {
    // A memo an access key wrote carries its own key, sealed to the notebook.
    const id = "from-assistant";
    const memoKey = randomBytes(32);
    const sealedKey = await sealToInbox(notebook.setup.inboxPublic, id, memoKey);
    const created = await create(id);
    await env.DB
      .prepare("UPDATE memos SET content = ?, sealed_key = ?, origin = 'assistant' WHERE id = ?")
      .bind(await sealMemoText(await importMemoKey(memoKey), id, "from the assistant"), sealedKey, id)
      .run();

    const wrong = await update(id, { expectedSeq: created.seq, content: await sealText(notebook.keys, id, "edited") });
    expect(wrong.status).toBe(409);
    expect(await codeOf(wrong)).toBe("KEY_MISMATCH");

    const right = await update(id, { expectedSeq: created.seq, sealedKey, content: await sealText(notebook.keys, id, "edited", sealedKey) });
    expect(right.status).toBe(200);
    const { memo } = (await right.json()) as { memo: MemoJson };
    expect(memo).toMatchObject({ sealedKey, origin: "assistant" });
    await expect(openText(notebook.keys, memo)).resolves.toBe("edited");
    // The key inside is the one the assistant made.
    await expect(memoKeyBytes(notebook.keys, id, sealedKey)).resolves.toEqual(memoKey);
  });
});

describe("backend mutation regressions", () => {
  it("rejects a backup chunk whose attachments cannot be stored as they are", async () => {
    const tooMany = await Promise.all(Array.from({ length: MAX_IMAGES_PER_MEMO + 1 }, (_, index) => image("too-many", `image-${index}`)));
    const limit = await importing([await importMemo("too-many", { images: tooMany })]);
    expect(limit.status).toBe(400);
    await expect(limit.json()).resolves.toMatchObject({ code: "IMAGE_LIMIT_EXCEEDED", params: { max: MAX_IMAGES_PER_MEMO } });

    const malformed = await importing([await importMemo("malformed", { images: [{ ...(await image("malformed", "broken")), data: 1234 }] })]);
    expect(malformed.status).toBe(400);

    await create("image-owner", "owner", [await image("image-owner", "existing-image")]);
    const collision = await importing([await importMemo("collision", { images: [await image("collision", "existing-image")] })]);
    expect(collision.status).toBe(409);
    expect(await codeOf(collision)).toBe("BACKUP_IMAGE_INVALID");

    const stored = await env.DB.prepare("SELECT id FROM memos").all();
    expect(stored.results).toEqual([{ id: "image-owner" }]);
  });

  it("rejects malformed and duplicate backup memos instead of reporting them as skipped", async () => {
    for (const memos of [[await importMemo("invalid memo id")], [await importMemo("twice"), await importMemo("twice")]]) {
      const response = await importing(memos);
      expect(response.status).toBe(400);
      expect(await codeOf(response)).toBe("BACKUP_MEMO_INVALID");
    }
    await expect(env.DB.prepare("SELECT id FROM memos").first()).resolves.toBeNull();
  });

  it("reports skipped only for valid memo ids that already exist", async () => {
    await create("already-imported");
    const memos = [
      await importMemo("already-imported"),
      await importMemo("new-import", { images: [await image("new-import", "new-image"), await image("new-import", "new-image-2")] })
    ];
    const first = await importing(memos);
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({ imported: 1, skipped: 1, images: 2 });
    const retry = await importing(memos);
    await expect(retry.json()).resolves.toEqual({ imported: 0, skipped: 2, images: 0 });
    const images = await env.DB.prepare("SELECT memo_id, ord FROM memo_images ORDER BY ord").all();
    expect(images.results).toEqual([
      { memo_id: "new-import", ord: 0 },
      { memo_id: "new-import", ord: 1 }
    ]);
  });

  it("requires a memo to be in Trash before permanently deleting it", async () => {
    const id = "purge-active";
    const active = await create(id);
    const remove = (query: string) => call(deleteMemo, `/api/memos/${id}?${query}`, { method: "DELETE", cookie, params: { id } });

    const rejected = await remove(`permanent=1&expectedSeq=${active.seq}`);
    expect(rejected.status).toBe(409);
    expect(await codeOf(rejected)).toBe("MEMO_NOT_TRASHED");
    await expect(env.DB.prepare("SELECT id FROM memos WHERE id = ?").bind(id).first()).resolves.toEqual({ id });
    await expect(env.DB.prepare("SELECT id FROM tombstones WHERE id = ?").bind(id).first()).resolves.toBeNull();

    const trashed = ((await (await remove(`expectedSeq=${active.seq}`)).json()) as { memo: MemoJson }).memo;
    expect((await remove(`permanent=1&expectedSeq=${trashed.seq}`)).status).toBe(200);
    await expect(env.DB.prepare("SELECT id FROM memos WHERE id = ?").bind(id).first()).resolves.toBeNull();
    await expect(env.DB.prepare("SELECT id FROM tombstones WHERE id = ?").bind(id).first()).resolves.toEqual({ id });
  });
});
