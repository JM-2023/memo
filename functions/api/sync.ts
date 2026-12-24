import { requireAuth, sessionCacheKey } from "./_utils/auth";
import { BASE64_IMAGES_LEFT_SQL, convertNextImage } from "./_utils/imageBytes";
import {
  groupImages,
  MEMO_COLUMNS,
  parsePageLimit,
  shapeMemo,
  shapeTagMeta,
  TAG_COLUMNS,
  type ImageMetaRow,
  type MemoRow,
  type TagMetaRow
} from "./_utils/memos";
import { json, nowIso } from "./_utils/response";
import type { AppContext } from "./_utils/types";

/**
 * Bounded incremental sync. A page boundary is chosen from the combined memo,
 * tombstone, and tag sequence stream; every entity at the cutoff seq is then
 * returned, so advancing cursor can never split one logical mutation group.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireAuth(context);
  if (denied) return denied;

  const url = new URL(context.request.url);
  const rawSince = Number(url.searchParams.get("since") ?? "0");
  const since = Number.isFinite(rawSince) && rawSince > 0 ? Math.floor(rawSince) : 0;
  // Bootstrap/warm start needs the device key once. Heartbeat syncs omit
  // this flag so they do not spend an extra D1 read on an unchanged secret.
  const includeCacheKey = url.searchParams.get("cacheKey") === "1";
  const limit = parsePageLimit(url.searchParams.get("limit"));
  const db = context.env.DB;

  // One batch, one transaction: every statement derives the same page cutoff
  // from the combined memo, tombstone, and tag seq stream, so the client pays
  // a single D1 round trip whether or not anything changed.
  const cutoffSql = `(WITH changed(seq) AS (
      SELECT seq FROM memos INDEXED BY idx_memos_seq_id
        WHERE seq > ?1 AND seq <= (SELECT n FROM sync_counter WHERE id = 1)
      UNION ALL
      SELECT seq FROM tombstones INDEXED BY idx_tombstones_seq_id
        WHERE seq > ?1 AND seq <= (SELECT n FROM sync_counter WHERE id = 1)
      UNION ALL
      SELECT seq FROM tag_meta INDEXED BY idx_tag_meta_seq_path
        WHERE seq > ?1 AND seq <= (SELECT n FROM sync_counter WHERE id = 1)
    )
    SELECT MAX(seq) FROM (SELECT seq FROM changed ORDER BY seq LIMIT ?2))`;
  const statements: D1PreparedStatement[] = [
    db.prepare(`SELECT n, sync_epoch, ${BASE64_IMAGES_LEFT_SQL} AS base64_images FROM sync_counter WHERE id = 1`),
    db
      .prepare(
        `SELECT cutoff, (
           EXISTS(SELECT 1 FROM memos WHERE seq > cutoff AND seq <= (SELECT n FROM sync_counter WHERE id = 1))
           OR EXISTS(SELECT 1 FROM tombstones WHERE seq > cutoff AND seq <= (SELECT n FROM sync_counter WHERE id = 1))
           OR EXISTS(SELECT 1 FROM tag_meta WHERE seq > cutoff AND seq <= (SELECT n FROM sync_counter WHERE id = 1))
         ) AS has_more
         FROM (SELECT ${cutoffSql} AS cutoff)`
      )
      .bind(since, limit),
    db
      .prepare(`SELECT ${MEMO_COLUMNS} FROM memos INDEXED BY idx_memos_seq_id WHERE seq > ?1 AND seq <= ${cutoffSql} ORDER BY seq, id`)
      .bind(since, limit),
    db
      .prepare(
        `SELECT i.id, i.memo_id, i.ord, i.sealed_meta
         FROM memos m INDEXED BY idx_memos_seq_id
         JOIN memo_images i INDEXED BY idx_memo_images_memo_ord ON i.memo_id = m.id
         WHERE m.seq > ?1 AND m.seq <= ${cutoffSql}
         ORDER BY m.seq, m.id, i.ord`
      )
      .bind(since, limit),
    db
      .prepare(`SELECT id, seq FROM tombstones INDEXED BY idx_tombstones_seq_id WHERE seq > ?1 AND seq <= ${cutoffSql} ORDER BY seq, id`)
      .bind(since, limit),
    db
      .prepare(
        `SELECT ${TAG_COLUMNS} FROM tag_meta INDEXED BY idx_tag_meta_seq_path WHERE seq > ?1 AND seq <= ${cutoffSql} ORDER BY seq, path`
      )
      .bind(since, limit)
  ];
  const [counterResult, cutoffResult, memoResult, imageResult, tombstoneResult, tagResult] = await db.batch(statements);

  const counterRow = counterResult.results?.[0] as { n?: unknown; sync_epoch?: unknown; base64_images?: unknown } | undefined;
  if (
    typeof counterRow?.n !== "number" ||
    !Number.isSafeInteger(counterRow.n) ||
    typeof counterRow.sync_epoch !== "string" ||
    !counterRow.sync_epoch
  ) {
    throw new Error("sync_counter row missing — run migrations");
  }
  // Sync is what every open notebook asks for once a minute, so it carries the
  // conversion along, after the answer. A step that fails is tried again by
  // the next sync; until then the row is served as it is.
  if (counterRow.base64_images) {
    context.waitUntil(convertNextImage(db).catch((error) => console.error("An image could not be converted", error)));
  }
  const highWater = counterRow.n;
  const syncEpoch = counterRow.sync_epoch;
  const cutoffRow = cutoffResult.results?.[0] as { cutoff?: unknown; has_more?: unknown } | undefined;
  if (typeof cutoffRow?.cutoff !== "number") {
    return json({
      memos: [],
      purged: [],
      tags: [],
      cursor: highWater,
      syncEpoch,
      hasMore: false,
      cacheKey: includeCacheKey ? await sessionCacheKey(context) : undefined,
      serverTime: nowIso()
    });
  }
  const cutoff = cutoffRow.cutoff;

  const imagesByMemo = groupImages((imageResult.results ?? []) as unknown as ImageMetaRow[]);
  const memoRows = (memoResult.results ?? []) as unknown as MemoRow[];
  const memos = memoRows.map((memo) => shapeMemo(memo, imagesByMemo.get(memo.id) ?? []));
  const purged = (tombstoneResult.results ?? []) as unknown as { id: string; seq: number }[];
  const tags = ((tagResult.results ?? []) as unknown as TagMetaRow[]).map(shapeTagMeta);
  const hasMore = Boolean(cutoffRow.has_more);

  return json({
    memos,
    purged,
    tags,
    cursor: hasMore ? cutoff : highWater,
    syncEpoch,
    hasMore,
    cacheKey: includeCacheKey ? await sessionCacheKey(context) : undefined,
    serverTime: nowIso()
  });
}
