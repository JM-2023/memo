// Shared memo row plumbing for bootstrap / sync / mutation endpoints. Memo
// text, image details and tag names pass through sealed (src/lib/e2ee.ts):
// what this file shapes is ciphertext plus the dates and ids around it.

import { isSealedBytes, isSealedMeta, MAX_SEALED_IMAGE_CHARS, MAX_SEALED_THUMB_CHARS, SEALED_FORMAT } from "../../../src/lib/sealed";
import { DATA_FROM_HEX_SQL, dataPieces, THUMB_FROM_HEX_SQL, thumbHex } from "./imageBytes";
import { apiError } from "./response";

export interface MemoRow {
  id: string;
  /** Sealed text. */
  content: string;
  /** The memo's own key, sealed to the notebook's inbox; null when the key derives from the notebook key. */
  sealed_key: string | null;
  /** The access key that wrote the memo; null for the owner. */
  origin: string | null;
  /** Immutable initial send time. */
  created_at: string;
  /** Last content/attachment edit; pin/trash/restore leave it untouched. */
  updated_at: string;
  pinned_at: string | null;
  deleted_at: string | null;
  seq: number;
}

export interface ImageMetaRow {
  id: string;
  memo_id: string;
  ord: number;
  /** Type, dimensions and size, sealed. */
  sealed_meta: string;
}

export const MEMO_COLUMNS = "id, content, sealed_key, origin, created_at, updated_at, pinned_at, deleted_at, seq";
export const IMAGE_META_COLUMNS = "id, memo_id, ord, sealed_meta";

export const CURRENT_SEQ_SQL = "(SELECT n FROM sync_counter WHERE id = 1)";
export const DEFAULT_SYNC_PAGE_SIZE = 100;
export const MAX_SYNC_PAGE_SIZE = 200;

/** Clamp a user-provided page size to a predictable per-request budget. */
export function parsePageLimit(value: string | null, fallback = DEFAULT_SYNC_PAGE_SIZE): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(MAX_SYNC_PAGE_SIZE, Math.max(1, Math.floor(parsed)));
}

export interface MemoJson {
  id: string;
  content: string;
  sealedKey: string | null;
  origin: string | null;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
  deletedAt: string | null;
  seq: number;
  images: { id: string; meta: string }[];
}

export function shapeMemo(row: MemoRow, images: Pick<ImageMetaRow, "id" | "sealed_meta">[]): MemoJson {
  return {
    id: row.id,
    content: row.content,
    sealedKey: row.sealed_key,
    origin: row.origin,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pinnedAt: row.pinned_at,
    deletedAt: row.deleted_at,
    seq: row.seq,
    images: images.map((image) => ({ id: image.id, meta: image.sealed_meta }))
  };
}

export function groupImages(rows: ImageMetaRow[]): Map<string, ImageMetaRow[]> {
  const byMemo = new Map<string, ImageMetaRow[]>();
  for (const row of rows) {
    const list = byMemo.get(row.memo_id) ?? [];
    list.push(row);
    byMemo.set(row.memo_id, list);
  }
  return byMemo;
}

export interface TagMetaRow {
  /** A keyed hash of the tag's name. */
  path: string;
  sealed_path: string;
  pinned_at: string | null;
  seq: number;
}

export interface TagMetaJson {
  id: string;
  sealedPath: string;
  pinnedAt: string | null;
  seq: number;
}

export const TAG_COLUMNS = "path, sealed_path, pinned_at, seq";

export function shapeTagMeta(row: TagMetaRow): TagMetaJson {
  return { id: row.path, sealedPath: row.sealed_path, pinnedAt: row.pinned_at, seq: row.seq };
}

/**
 * Build (but do not execute) the counter claim for a mutation transaction.
 * The caller MUST put this statement and every business write in the same
 * D1Database.batch(). The predicate is repeated by the business statement so
 * an OCC conflict/idempotent no-op neither changes data nor consumes a seq.
 */
export function claimSeq(db: D1Database, predicateSql: string, bindings: unknown[] = []): D1PreparedStatement {
  return db
    .prepare(`UPDATE sync_counter SET n = n + 1 WHERE id = 1 AND (${predicateSql}) RETURNING n`)
    .bind(...bindings);
}

export function claimedSeq(result: D1Result<unknown> | undefined): number | null {
  const row = result?.results?.[0] as { n?: unknown } | undefined;
  return typeof row?.n === "number" && Number.isSafeInteger(row.n) ? row.n : null;
}

export const VALID_ENTITY_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const MAX_IMAGES_PER_MEMO = 9;

export interface SealedImage {
  id: string;
  data: string;
  meta: string;
  /** Null when the client sent no preview; the endpoint then serves the original. */
  thumb: string | null;
}

/** Sealed attachments as uploaded: `{ id, data, meta, thumb? }`. A Response is the refusal. */
export function parseSealedImages(value: unknown, max = MAX_IMAGES_PER_MEMO): SealedImage[] | Response {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return apiError(400, "INVALID_REQUEST_BODY", "Images must be a list.");
  if (value.length > max) {
    return apiError(400, "IMAGE_LIMIT_EXCEEDED", `A memo can contain up to ${MAX_IMAGES_PER_MEMO} images.`, { max: MAX_IMAGES_PER_MEMO });
  }
  const images: SealedImage[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    const image = (raw ?? {}) as { id?: unknown; data?: unknown; meta?: unknown; thumb?: unknown };
    if (typeof image.id !== "string" || !VALID_ENTITY_ID.test(image.id) || ids.has(image.id)) {
      return apiError(400, "INVALID_REQUEST_BODY", "Image ids must be unique stable identifiers.");
    }
    ids.add(image.id);
    const thumb = image.thumb ?? null;
    if (
      (typeof image.data === "string" && image.data.length > MAX_SEALED_IMAGE_CHARS) ||
      (typeof thumb === "string" && thumb.length > MAX_SEALED_THUMB_CHARS)
    ) {
      return apiError(400, "IMAGE_TOO_LARGE", "The image is too large.");
    }
    if (!isSealedBytes(image.data) || !isSealedMeta(image.meta) || (thumb !== null && !isSealedBytes(thumb))) return notEncrypted();
    images.push({ id: image.id, data: image.data, meta: image.meta, thumb });
  }
  return images;
}

/** Plaintext never reaches a row: the client that sent it is broken or out of date. */
export function notEncrypted(): Response {
  return apiError(400, "NOT_ENCRYPTED", "This server only stores data that was encrypted on the device.");
}

export function base64Bytes(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

/** The type column of a sealed image; the real one is inside. */
const SEALED_MIME = "application/octet-stream";

/** One attachment row, written only if this request's memo write won. */
export function insertImage(
  db: D1Database,
  memoId: string,
  image: SealedImage,
  ord: number,
  createdAt: string,
  mutationToken: string
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO memo_images (id, memo_id, ord, mime, bytes, format, sealed_meta, data_base64, data, thumb, created_at)
       SELECT ?, ?, ?, '${SEALED_MIME}', ?, '${SEALED_FORMAT}', ?, '', ${DATA_FROM_HEX_SQL}, ${THUMB_FROM_HEX_SQL}, ?
       WHERE EXISTS (SELECT 1 FROM memos WHERE id = ? AND mutation_token = ?)`
    )
    .bind(
      image.id,
      memoId,
      ord,
      base64Bytes(image.data),
      image.meta,
      ...dataPieces(image.data),
      thumbHex(image.thumb),
      createdAt,
      memoId,
      mutationToken
    );
}
