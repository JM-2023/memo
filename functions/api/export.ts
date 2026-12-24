import { requireAuth } from "./_utils/auth";
import { storedImageBase64, storedImageSql, type StoredImage } from "./_utils/imageBytes";
import { MEMO_COLUMNS, shapeTagMeta, TAG_COLUMNS, type MemoRow, type TagMetaRow } from "./_utils/memos";
import { apiError, nowIso } from "./_utils/response";
import type { AppContext } from "./_utils/types";

interface ImageDataRow extends StoredImage {
  id: string;
  memo_id: string;
  ord: number;
  sealed_meta: string;
}

interface ExportCursor {
  v: 3;
  after: string;
  maxId: string;
  exportedAt: string;
  /**
   * The database history and change counter the first page read. Every
   * mutation claims a seq in its own transaction, so a later page that reads
   * the same pair in its own read transaction sees exactly the first page's
   * notebook; any other pair means a write landed in between.
   */
  epoch: string;
  seq: number;
}

interface CounterRow {
  n?: unknown;
  sync_epoch?: unknown;
}

interface ExportMemo {
  id: string;
  content: string;
  sealedKey: string | null;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
  deletedAt: string | null;
  images: { id: string; meta: string; data: string }[];
}

const MAX_CURSOR_CHARS = 1_024;
const MAX_ID_CHARS = 128;
const MAX_MEMOS_PER_PAGE = 50;
const TARGET_IMAGE_BYTES_PER_PAGE = 6_000_000;

function encodeCursor(cursor: ExportCursor): string {
  const bytes = new TextEncoder().encode(JSON.stringify(cursor));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeCursor(value: string | null): ExportCursor | null {
  if (!value || value.length > MAX_CURSOR_CHARS || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(padded);
    const parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))) as Partial<ExportCursor>;
    if (
      parsed.v !== 3 ||
      typeof parsed.after !== "string" ||
      typeof parsed.maxId !== "string" ||
      typeof parsed.exportedAt !== "string" ||
      parsed.after.length === 0 ||
      parsed.after.length > MAX_ID_CHARS ||
      parsed.maxId.length > MAX_ID_CHARS ||
      parsed.after > parsed.maxId ||
      parsed.exportedAt.length > 40 ||
      Number.isNaN(Date.parse(parsed.exportedAt)) ||
      typeof parsed.epoch !== "string" ||
      parsed.epoch.length > MAX_ID_CHARS ||
      !Number.isSafeInteger(parsed.seq) ||
      Number(parsed.seq) < 0
    ) {
      return null;
    }
    return parsed as ExportCursor;
  } catch {
    return null;
  }
}

function counterOf(row: CounterRow | null | undefined): { seq: number; epoch: string } | null {
  const seq = Number(row?.n);
  const epoch = row?.sync_epoch;
  return Number.isSafeInteger(seq) && seq >= 0 && typeof epoch === "string" ? { seq, epoch } : null;
}

/**
 * Serialize one bounded page with backpressure instead of one giant string.
 * Each memo is shaped as its turn comes, so only one memo's images are held
 * as base64 at a time.
 */
function streamedPage(head: string, memos: (() => ExportMemo)[], tail: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let memoIndex = -1;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (memoIndex < 0) controller.enqueue(encoder.encode(head));
      else if (memoIndex < memos.length) controller.enqueue(encoder.encode(`${memoIndex > 0 ? "," : ""}${JSON.stringify(memos[memoIndex]())}`));
      else {
        controller.enqueue(encoder.encode(tail));
        controller.close();
      }
      memoIndex += 1;
    }
  });
}

/**
 * One page of the notebook with its attachments, all of it sealed. The
 * browser follows the cursor across HTTP requests, opens each page and writes
 * the readable backup file itself (src/lib/backup.ts). This resets D1's
 * per-invocation query budget on every page; an unbounded loop inside one
 * Worker would still hit the 50-query ceiling even if its body were streamed.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireAuth(context);
  if (denied) return denied;

  const url = new URL(context.request.url);
  const afterParam = url.searchParams.get("after");
  const continuation = afterParam === null ? null : decodeCursor(afterParam);
  if (afterParam !== null && !continuation) {
    return apiError(400, "INVALID_REQUEST_BODY", "The export continuation is invalid.");
  }

  const db = context.env.DB;
  let state: ExportCursor;
  let total: number | null = null;
  if (continuation) {
    state = continuation;
  } else {
    // One statement, so the boundary and the counter describe one moment.
    const boundary = await db
      .prepare(
        `SELECT COALESCE((SELECT MAX(id) FROM memos), '') AS max_id,
                (SELECT COUNT(*) FROM memos) AS total,
                n, sync_epoch
         FROM sync_counter WHERE id = 1`
      )
      .first<{ max_id: string; total: number } & CounterRow>();
    const counter = counterOf(boundary);
    if (!counter) throw new Error("sync_counter row missing — run migrations");
    state = { v: 3, after: "", maxId: boundary?.max_id ?? "", exportedAt: nowIso(), epoch: counter.epoch, seq: counter.seq };
    total = Number(boundary?.total ?? 0);
  }

  const candidateResult = await db
    .prepare(
      `SELECT m.id, COALESCE(SUM(i.bytes), 0) AS image_bytes
       FROM memos m LEFT JOIN memo_images i ON i.memo_id = m.id
       WHERE m.id > ? AND m.id <= ?
       GROUP BY m.id
       ORDER BY m.id COLLATE BINARY
       LIMIT ?`
    )
    .bind(state.after, state.maxId, MAX_MEMOS_PER_PAGE + 1)
    .all<{ id: string; image_bytes: number }>();

  const candidates = candidateResult.results ?? [];
  const selected: { id: string; image_bytes: number }[] = [];
  let imageBytes = 0;
  for (const candidate of candidates.slice(0, MAX_MEMOS_PER_PAGE)) {
    const bytes = Math.max(0, Number(candidate.image_bytes) || 0);
    if (selected.length > 0 && imageBytes + bytes > TARGET_IMAGE_BYTES_PER_PAGE) break;
    selected.push(candidate);
    imageBytes += bytes;
  }

  const lastId = selected.length > 0 ? selected[selected.length - 1].id : state.after;
  const hasMore = selected.length > 0 && (selected.length < candidates.length || lastId < state.maxId);
  // The counter is read in the same batch (one read transaction) as the rows
  // it vouches for; the candidate query above ran after the snapshot began,
  // so an unchanged counter here covers it too.
  const statements: D1PreparedStatement[] = [db.prepare("SELECT n, sync_epoch FROM sync_counter WHERE id = 1")];
  if (selected.length > 0) {
    const ids = selected.map((candidate) => candidate.id);
    const placeholders = ids.map(() => "?").join(", ");
    statements.push(
      db.prepare(`SELECT ${MEMO_COLUMNS} FROM memos WHERE id IN (${placeholders}) ORDER BY id COLLATE BINARY`).bind(...ids),
      db
        .prepare(
          `SELECT id, memo_id, ord, sealed_meta, ${storedImageSql("data", "data_base64")}
           FROM memo_images WHERE memo_id IN (${placeholders})
           ORDER BY memo_id COLLATE BINARY, ord`
        )
        .bind(...ids)
    );
  }
  if (!continuation) {
    statements.push(db.prepare(`SELECT ${TAG_COLUMNS} FROM tag_meta WHERE pinned_at IS NOT NULL ORDER BY path COLLATE BINARY`));
  }

  const results = await db.batch(statements);
  let resultIndex = 0;
  const counter = counterOf(results[resultIndex++]?.results?.[0] as CounterRow | undefined);
  if (!counter || counter.epoch !== state.epoch || counter.seq !== state.seq) {
    // A memo, image or pinned tag changed after the export began. Pages
    // already sent show the notebook before it, this one after: refuse
    // rather than hand over a file no moment of the notebook matches.
    return apiError(409, "BACKUP_CHANGED", "The notebook changed during the export. Export again.");
  }
  const memoRows = selected.length > 0 ? ((results[resultIndex++]?.results ?? []) as unknown as MemoRow[]) : [];
  const imageRows = selected.length > 0 ? ((results[resultIndex++]?.results ?? []) as unknown as ImageDataRow[]) : [];
  const tagRows = !continuation ? ((results[resultIndex++]?.results ?? []) as unknown as TagMetaRow[]) : [];

  const imagesByMemo = new Map<string, ImageDataRow[]>();
  for (const row of imageRows) {
    const list = imagesByMemo.get(row.memo_id) ?? [];
    list.push(row);
    imagesByMemo.set(row.memo_id, list);
  }
  const memos = memoRows.map((memo) => (): ExportMemo => ({
    id: memo.id,
    content: memo.content,
    sealedKey: memo.sealed_key,
    createdAt: memo.created_at,
    updatedAt: memo.updated_at,
    pinnedAt: memo.pinned_at,
    deletedAt: memo.deleted_at,
    images: (imagesByMemo.get(memo.id) ?? []).map((image) => ({
      id: image.id,
      meta: image.sealed_meta,
      data: storedImageBase64(image)
    }))
  }));
  const page = {
    exportedAt: state.exportedAt,
    tags: tagRows.map(shapeTagMeta),
    total,
    nextAfter: hasMore ? encodeCursor({ ...state, after: lastId }) : null
  };
  return new Response(streamedPage(`${JSON.stringify(page).slice(0, -1)},"memos":[`, memos, "]}"), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
