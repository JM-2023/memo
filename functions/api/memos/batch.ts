import { isSealedText, SEALED_FORMAT } from "../../../src/lib/sealed";
import { requireAuth } from "../_utils/auth";
import {
  CURRENT_SEQ_SQL,
  groupImages,
  IMAGE_META_COLUMNS,
  MEMO_COLUMNS,
  notEncrypted,
  shapeMemo,
  VALID_ENTITY_ID,
  type ImageMetaRow,
  type MemoJson,
  type MemoRow
} from "../_utils/memos";
import { apiError, json, nowIso, readJson, requireSameOrigin, type ApiErrorCode } from "../_utils/response";
import type { AppContext } from "../_utils/types";

/** Set-based ops cost a fixed handful of statements whatever the count. */
export const MAX_BATCH_ITEMS = 200;
/** A rewrite carries each memo's text: one statement per memo, kept well
 *  inside the Free plan's 50 queries per invocation. */
export const MAX_REWRITE_ITEMS = 30;
const MAX_REWRITE_BYTES = 8_000_000;

interface BatchItem {
  id: string;
  expectedSeq: number;
}

interface BatchBody {
  op?: unknown;
  /** rewrite: memos in Trash too. */
  trashedToo?: unknown;
  items?: unknown;
}

interface HeaderRow {
  id: string;
  deleted_at: string | null;
  seq: number;
}

export interface MemoBatchResult {
  /** trash / restore: the fields that changed, applied over the caller's copy at `expectedSeq`. */
  patches: { id: string; deletedAt: string | null; seq: number }[];
  /** rewrite: the new version of each memo whose text was replaced. */
  written: { id: string; seq: number; updatedAt: string }[];
  /** rewrite: the current memo wherever the caller's copy was out of date, to redo the rewrite from. */
  stale: MemoJson[];
  /** purge: new tombstones, plus earlier ones for ids already gone. */
  purged: { id: string; seq: number }[];
  /** Per-item refusals; the rest of the batch still applied. */
  failed: { id: string; code: ApiErrorCode }[];
}

function emptyResult(): MemoBatchResult {
  return { patches: [], written: [], stale: [], purged: [], failed: [] };
}

function parseItems(value: unknown, limit: number): BatchItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > limit) return null;
  const items: BatchItem[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const { id, expectedSeq } = raw as { id?: unknown; expectedSeq?: unknown };
    if (typeof id !== "string" || !VALID_ENTITY_ID.test(id)) return null;
    if (typeof expectedSeq !== "number" || !Number.isSafeInteger(expectedSeq) || expectedSeq < 0) return null;
    // A repeated id would be counted twice when claiming seq numbers.
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, expectedSeq });
  }
  return items;
}

/** Requested rows still at the caller's version and in the op's source state, numbered for seq allocation. */
function targetSql(stateSql: string): string {
  return `SELECT m.id, ROW_NUMBER() OVER (ORDER BY m.id COLLATE BINARY) AS rn
          FROM memos AS m
          JOIN json_each(?) AS j
            ON m.id = json_extract(j.value, '$.id') AND m.seq = json_extract(j.value, '$.seq')
          WHERE ${stateSql}`;
}

const REQUESTED_IDS_SQL = "SELECT json_extract(value, '$.id') FROM json_each(?)";

/**
 * Trash or restore every matching item in one transaction. Like Empty Trash,
 * each memo gets its own seq from one counter claim, so sync pages stay
 * bounded; a row another client changed meanwhile is left alone and reported.
 */
async function moveMany(context: AppContext, items: BatchItem[], op: "trash" | "restore"): Promise<MemoBatchResult> {
  const db = context.env.DB;
  const itemsJson = JSON.stringify(items.map((item) => ({ id: item.id, seq: item.expectedSeq })));
  const restoring = op === "restore";
  const target = targetSql(restoring ? "m.deleted_at IS NOT NULL" : "m.deleted_at IS NULL");
  const deletedAt = restoring ? null : nowIso();
  const results = await db.batch([
    db
      .prepare(
        `WITH target AS MATERIALIZED (${target})
         UPDATE sync_counter SET n = n + (SELECT COUNT(*) FROM target)
         WHERE id = 1 AND EXISTS (SELECT 1 FROM target)
         RETURNING n`
      )
      .bind(itemsJson),
    db
      .prepare(
        `WITH target AS MATERIALIZED (${target})
         UPDATE memos
         SET deleted_at = ?,
             seq = ${CURRENT_SEQ_SQL} - (SELECT COUNT(*) FROM target) + (SELECT rn FROM target WHERE target.id = memos.id)
         WHERE id IN (SELECT id FROM target)
         RETURNING id, deleted_at, seq`
      )
      .bind(itemsJson, deletedAt),
    db.prepare(`SELECT id, deleted_at, seq FROM memos WHERE id IN (${REQUESTED_IDS_SQL})`).bind(itemsJson)
  ]);
  const moved = new Map(((results[1]?.results ?? []) as HeaderRow[]).map((row) => [row.id, row]));
  const current = new Map(((results[2]?.results ?? []) as HeaderRow[]).map((row) => [row.id, row]));
  const result = emptyResult();
  for (const item of items) {
    const row = moved.get(item.id) ?? current.get(item.id);
    if (!row) result.failed.push({ id: item.id, code: "MEMO_NOT_FOUND" });
    else if (!moved.has(item.id) && row.seq !== item.expectedSeq) result.failed.push({ id: item.id, code: "VERSION_CONFLICT" });
    // Moved now, or already where the caller wanted it at their version.
    else result.patches.push({ id: row.id, deletedAt: row.deleted_at, seq: row.seq });
  }
  return result;
}

/** Permanently delete trashed items: tombstones, attachments and rows in one transaction. */
async function purgeMany(context: AppContext, items: BatchItem[]): Promise<MemoBatchResult> {
  const db = context.env.DB;
  const itemsJson = JSON.stringify(items.map((item) => ({ id: item.id, seq: item.expectedSeq })));
  const target = targetSql("m.deleted_at IS NOT NULL");
  const results = await db.batch([
    db
      .prepare(
        `WITH target AS MATERIALIZED (${target})
         UPDATE sync_counter SET n = n + (SELECT COUNT(*) FROM target)
         WHERE id = 1 AND EXISTS (SELECT 1 FROM target)
         RETURNING n`
      )
      .bind(itemsJson),
    db
      .prepare(
        `WITH target AS MATERIALIZED (${target})
         INSERT OR REPLACE INTO tombstones (id, seq)
         SELECT id, ${CURRENT_SEQ_SQL} - (SELECT COUNT(*) FROM target) + rn FROM target
         RETURNING id, seq`
      )
      .bind(itemsJson),
    db.prepare(`DELETE FROM memo_images WHERE memo_id IN (SELECT id FROM (${target}))`).bind(itemsJson),
    db.prepare(`DELETE FROM memos WHERE id IN (SELECT id FROM (${target}))`).bind(itemsJson),
    db.prepare(`SELECT id, deleted_at, seq FROM memos WHERE id IN (${REQUESTED_IDS_SQL})`).bind(itemsJson),
    db.prepare(`SELECT id, seq FROM tombstones WHERE id IN (${REQUESTED_IDS_SQL})`).bind(itemsJson)
  ]);
  const purged = new Map(((results[1]?.results ?? []) as { id: string; seq: number }[]).map((row) => [row.id, row]));
  const survivors = new Map(((results[4]?.results ?? []) as HeaderRow[]).map((row) => [row.id, row]));
  const tombstones = new Map(((results[5]?.results ?? []) as { id: string; seq: number }[]).map((row) => [row.id, row]));
  const result = emptyResult();
  for (const item of items) {
    const done = purged.get(item.id);
    const survivor = survivors.get(item.id);
    const earlier = tombstones.get(item.id);
    if (done) result.purged.push(done);
    else if (survivor) result.failed.push({ id: item.id, code: survivor.seq !== item.expectedSeq ? "VERSION_CONFLICT" : "MEMO_NOT_TRASHED" });
    else if (earlier) result.purged.push(earlier);
    else result.failed.push({ id: item.id, code: "MEMO_NOT_FOUND" });
  }
  result.purged.sort((left, right) => left.seq - right.seq);
  return result;
}

/**
 * Replace the text of several memos: a bulk tag, or one page of a tag rename.
 * The client reads, rewrites and seals; the version check makes sure each
 * rewrite started from the text it replaces, and a memo that changed
 * meanwhile comes back for another round instead of being clobbered. Each
 * item is sealed with the key its memo had at `expectedSeq`, and a memo's
 * key never changes, so the version check covers the key as well. A bulk tag
 * leaves memos in Trash alone; renaming a tag reaches into it (`trashedToo`),
 * or restoring a memo would bring the old name back.
 */
async function rewriteMany(context: AppContext, items: BatchItem[], contents: Map<string, string>, trashedToo: boolean): Promise<MemoBatchResult> {
  const db = context.env.DB;
  const stateSql = trashedToo ? "1" : "deleted_at IS NULL";
  const now = nowIso();
  const expectedJson = JSON.stringify(items.map((item) => ({ id: item.id, seq: item.expectedSeq })));
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE sync_counter SET n = n + ?
         WHERE id = 1 AND EXISTS (SELECT 1 FROM (${targetSql(stateSql)}))
         RETURNING n`
      )
      .bind(items.length, expectedJson),
    ...items.map((item, index) =>
      db
        .prepare(
          `UPDATE memos
           SET content = ?, content_format = '${SEALED_FORMAT}', updated_at = ?, seq = ${CURRENT_SEQ_SQL} - ? + ?, mutation_token = ?
           WHERE id = ? AND seq = ? AND ${stateSql}
           RETURNING id, seq`
        )
        .bind(contents.get(item.id), now, items.length, index + 1, crypto.randomUUID(), item.id, item.expectedSeq)
    )
  ];
  const results = await db.batch(statements);
  const result = emptyResult();
  const missed: string[] = [];
  items.forEach((item, index) => {
    const row = results[index + 1]?.results?.[0] as { id?: unknown; seq?: unknown } | undefined;
    if (row?.id === item.id && typeof row.seq === "number") result.written.push({ id: item.id, seq: row.seq, updatedAt: now });
    else missed.push(item.id);
  });
  if (missed.length === 0) return result;

  const missedJson = JSON.stringify(missed);
  const [memoResult, imageResult] = await db.batch([
    db.prepare(`SELECT ${MEMO_COLUMNS} FROM memos WHERE id IN (SELECT value FROM json_each(?))`).bind(missedJson),
    db
      .prepare(
        `SELECT ${IMAGE_META_COLUMNS} FROM memo_images
         WHERE memo_id IN (SELECT value FROM json_each(?))
         ORDER BY memo_id COLLATE BINARY, ord`
      )
      .bind(missedJson)
  ]);
  const imagesByMemo = groupImages((imageResult.results ?? []) as unknown as ImageMetaRow[]);
  const current = new Map(((memoResult.results ?? []) as unknown as MemoRow[]).map((row) => [row.id, row]));
  for (const id of missed) {
    const row = current.get(id);
    if (!row) result.failed.push({ id, code: "MEMO_NOT_FOUND" });
    else if (row.deleted_at !== null && !trashedToo) result.failed.push({ id, code: "MEMO_TRASHED" });
    else result.stale.push(shapeMemo(row, imagesByMemo.get(id) ?? []));
  }
  return result;
}

/**
 * POST /api/memos/batch — one request for a select-mode action over many
 * memos: `{ op: "trash" | "restore" | "purge", items: [{ id, expectedSeq }] }`
 * (up to 200) or `{ op: "rewrite", items: [{ id, expectedSeq, content }] }`
 * (up to 30). Items are judged one by one: version conflicts and missing rows
 * come back in the answer while the rest of the batch commits.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<BatchBody>(context.request, MAX_REWRITE_BYTES).catch(() => null);
  const op = body?.op;
  if (op !== "trash" && op !== "restore" && op !== "purge" && op !== "rewrite") {
    return apiError(400, "INVALID_REQUEST_BODY", "Unknown batch operation.");
  }
  const items = parseItems(body?.items, op === "rewrite" ? MAX_REWRITE_ITEMS : MAX_BATCH_ITEMS);
  if (!items) return apiError(400, "INVALID_REQUEST_BODY", "Invalid batch items.");

  if (op === "rewrite") {
    const contents = new Map<string, string>();
    for (const { id, content } of body?.items as { id: string; content?: unknown }[]) {
      if (!isSealedText(content)) return notEncrypted();
      contents.set(id, content);
    }
    return json(await rewriteMany(context, items, contents, body?.trashedToo === true));
  }
  if (op === "purge") return json(await purgeMany(context, items));
  return json(await moveMany(context, items, op));
}
