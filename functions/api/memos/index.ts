import { isSealedText, SEALED_FORMAT } from "../../../src/lib/sealed";
import { requireAuth } from "../_utils/auth";
import {
  claimSeq,
  claimedSeq,
  CURRENT_SEQ_SQL,
  IMAGE_META_COLUMNS,
  insertImage,
  MEMO_COLUMNS,
  notEncrypted,
  parseSealedImages,
  shapeMemo,
  VALID_ENTITY_ID,
  type ImageMetaRow,
  type MemoJson,
  type MemoRow
} from "../_utils/memos";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface CreateBody {
  /** Chosen on the device: the ciphertext is bound to it. */
  id?: unknown;
  content?: unknown;
  images?: unknown;
}

interface ExistingMemo {
  memo: MemoJson;
  creationToken: string;
  creationSeq: number;
}

async function loadExistingMemo(context: AppContext, id: string): Promise<ExistingMemo | null> {
  const [memoResult, imageResult] = await context.env.DB.batch([
    context.env.DB.prepare(`SELECT ${MEMO_COLUMNS}, creation_token, creation_seq FROM memos WHERE id = ?`).bind(id),
    context.env.DB.prepare(`SELECT ${IMAGE_META_COLUMNS} FROM memo_images WHERE memo_id = ? ORDER BY ord`).bind(id)
  ]);
  const row = memoResult.results?.[0] as unknown as (MemoRow & { creation_token: string; creation_seq: number }) | undefined;
  if (!row) return null;
  return {
    memo: shapeMemo(row, (imageResult.results ?? []) as unknown as ImageMetaRow[]),
    creationToken: row.creation_token,
    creationSeq: row.creation_seq
  };
}

export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<CreateBody>(context.request, 16_000_000).catch(() => null);
  if (!body) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const memoId = body.id;
  if (typeof memoId !== "string" || !VALID_ENTITY_ID.test(memoId)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Memo id is invalid.");
  }
  const content = body.content;
  if (!isSealedText(content)) return notEncrypted();
  const images = parseSealedImages(body.images);
  if (images instanceof Response) return images;

  const now = nowIso();
  const mutationToken = crypto.randomUUID();
  const db = context.env.DB;
  const results = await db.batch([
    claimSeq(
      db,
      "NOT EXISTS (SELECT 1 FROM memos WHERE id = ?) AND NOT EXISTS (SELECT 1 FROM tombstones WHERE id = ?)",
      [memoId, memoId]
    ),
    db
      .prepare(
        `INSERT INTO memos (id, content, content_format, mutation_token, creation_token, created_at, updated_at, seq, creation_seq)
         SELECT ?, ?, '${SEALED_FORMAT}', ?, ?, ?, ?, ${CURRENT_SEQ_SQL}, ${CURRENT_SEQ_SQL}
         WHERE NOT EXISTS (SELECT 1 FROM memos WHERE id = ?)
           AND NOT EXISTS (SELECT 1 FROM tombstones WHERE id = ?)`
      )
      .bind(memoId, content, mutationToken, memoId, now, now, memoId, memoId),
    ...images.map((image, index) => insertImage(db, memoId, image, index, now, mutationToken))
  ]);
  const seq = claimedSeq(results[0]);
  if (seq === null) {
    const existing = await loadExistingMemo(context, memoId);
    if (existing) {
      if (existing.creationToken !== memoId || existing.memo.seq !== existing.creationSeq) {
        return json(
          { code: "VERSION_CONFLICT", error: "The memo already exists and has changed since it was created.", current: existing.memo },
          { status: 409 }
        );
      }
      return json({ memo: existing.memo, idempotent: true });
    }
    const retired = await db.prepare("SELECT 1 AS retired FROM tombstones WHERE id = ?").bind(memoId).first<{ retired: number }>();
    if (retired) {
      return apiError(409, "MEMO_ID_RETIRED", "This memo id was permanently deleted. Retry with a new id.");
    }
    throw new Error("sync_counter row missing — run migrations");
  }

  return json({
    memo: shapeMemo(
      {
        id: memoId,
        content,
        sealed_key: null,
        origin: null,
        created_at: now,
        updated_at: now,
        pinned_at: null,
        deleted_at: null,
        seq
      },
      images.map((image) => ({ id: image.id, sealed_meta: image.meta }))
    )
  });
}
