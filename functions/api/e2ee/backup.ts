import { requireSession } from "../_utils/auth";
import { openLegacyContent } from "../_utils/crypto";
import { LEGACY_IMAGE_SQL, LEGACY_MEMO_SQL, NOTHING_SEALED_SQL } from "../_utils/e2ee";
import { VALID_ENTITY_ID } from "../_utils/memos";
import { apiError, json } from "../_utils/response";
import type { AppContext } from "../_utils/types";

const PAGE_ROWS = 50;

interface LegacyMemoRow {
  id: string;
  content: string;
  content_format: string;
  created_at: string;
  updated_at: string;
  pinned_at: string | null;
  deleted_at: string | null;
}

interface LegacyImageRow {
  id: string;
  memo_id: string;
  mime: string;
  width: number;
  height: number;
}

/**
 * The notebook as this server can still read it, a page at a time, so its
 * owner can keep a readable copy before the upgrade makes that impossible.
 * Image bytes come one by one from e2ee/image/[id]. What a device has sealed
 * already is not in here, which `whole` tells.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  const after = new URL(context.request.url).searchParams.get("after") ?? "";
  if (after && !VALID_ENTITY_ID.test(after)) return apiError(400, "INVALID_REQUEST_BODY", "The backup continuation is invalid.");

  const db = context.env.DB;
  const page = `SELECT id FROM memos WHERE ${LEGACY_MEMO_SQL} AND id > ? ORDER BY id LIMIT ${PAGE_ROWS}`;
  const [memoResult, imageResult, tagResult, countResult] = await db.batch([
    db
      .prepare(
        `SELECT id, content, content_format, created_at, updated_at, pinned_at, deleted_at FROM memos WHERE id IN (${page}) ORDER BY id`
      )
      .bind(after),
    db
      .prepare(`SELECT id, memo_id, mime, width, height FROM memo_images WHERE ${LEGACY_IMAGE_SQL} AND memo_id IN (${page}) ORDER BY memo_id, ord`)
      .bind(after),
    db.prepare("SELECT path, pinned_at FROM tag_meta WHERE pinned_at IS NOT NULL AND sealed_path IS NULL ORDER BY path"),
    db.prepare(`SELECT COUNT(*) AS total, (${NOTHING_SEALED_SQL}) AS whole FROM memos WHERE ${LEGACY_MEMO_SQL}`)
  ]);
  const images = (imageResult.results ?? []) as unknown as LegacyImageRow[];
  const rows = (memoResult.results ?? []) as unknown as LegacyMemoRow[];
  const memos = [];
  for (const row of rows) {
    memos.push({
      id: row.id,
      content: await openLegacyContent(context.env, row.content, row.content_format),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pinnedAt: row.pinned_at,
      deletedAt: row.deleted_at,
      images: images
        .filter((image) => image.memo_id === row.id)
        .map(({ id, mime, width, height }) => ({ id, mime, width, height }))
    });
  }
  const counted = countResult.results?.[0] as { total?: unknown; whole?: unknown } | undefined;
  return json({
    memos,
    tags: after ? [] : ((tagResult.results ?? []) as { path: string; pinned_at: string }[]).map((row) => ({ path: row.path, pinnedAt: row.pinned_at })),
    total: Number(counted?.total ?? 0),
    whole: Boolean(counted?.whole),
    nextAfter: rows.length === PAGE_ROWS ? rows[rows.length - 1].id : null
  });
}
