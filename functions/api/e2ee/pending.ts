import { requireSession, verifiedSession } from "../_utils/auth";
import { openLegacyContent } from "../_utils/crypto";
import { LEGACY_IMAGE_SQL, LEGACY_MEMO_SQL, NOTHING_LEGACY_SQL } from "../_utils/e2ee";
import { apiError, json } from "../_utils/response";
import type { AppContext } from "../_utils/types";

const MEMO_PAGE_ROWS = 100;
/** Stored characters per page: bounded decryption for this request, and a bounded sealed upload after it. */
const MEMO_PAGE_CHARS = 512_000;
const IMAGE_PAGE_ROWS = 100;
/** A page stays below the completion endpoint's body limit after sealing. */
const TAG_PAGE_ROWS = 500;

interface LegacyMemoRow {
  id: string;
  content: string;
  content_format: string;
}

interface LegacyImageRow {
  id: string;
  memo_id: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
}

/**
 * The next readable memos and images, for the device to seal and send back.
 * Text comes in the answer; image bytes are fetched one by one
 * (e2ee/image/[id]). A sealed row leaves the list, so the device just asks
 * again until it is empty, and an interrupted upgrade picks up where it was.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  if (verifiedSession(context)?.e2ee?.status !== "migrating") {
    return apiError(409, "E2EE_NOT_FINISHED", "No upgrade is running.");
  }

  const db = context.env.DB;
  // 3.0.0 expects all pins in one response. New clients ask for a bounded
  // page only after the text and images are done. No path goes in the URL.
  const rawPage = new URL(context.request.url).searchParams.get("tagPage");
  const tagPage = Number(rawPage);
  if (!Number.isSafeInteger(tagPage * TAG_PAGE_ROWS) || !Number.isInteger(tagPage) || tagPage < 0) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid tag page.");
  }
  const tagsSql = "SELECT path, pinned_at FROM tag_meta WHERE pinned_at IS NOT NULL AND sealed_path IS NULL";
  const [memoResult, imageResult, tagResult] = await db.batch([
    db
      .prepare(
        `SELECT id, content, content_format FROM (
           SELECT id, content, content_format,
             SUM(length(content)) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING) - length(content) AS before_chars
           FROM (SELECT id, content, content_format FROM memos WHERE ${LEGACY_MEMO_SQL} ORDER BY id LIMIT ?)
         ) WHERE before_chars < ? ORDER BY id`
      )
      .bind(MEMO_PAGE_ROWS, MEMO_PAGE_CHARS),
    db
      .prepare(`SELECT id, memo_id, mime, width, height, bytes FROM memo_images WHERE ${LEGACY_IMAGE_SQL} ORDER BY id LIMIT ?`)
      .bind(IMAGE_PAGE_ROWS),
    rawPage === null
      ? db.prepare(`${tagsSql} ORDER BY path`)
      : db.prepare(`${tagsSql} AND ${NOTHING_LEGACY_SQL} ORDER BY path LIMIT ? OFFSET ?`).bind(TAG_PAGE_ROWS + 1, tagPage * TAG_PAGE_ROWS)
  ]);
  const memos: { id: string; content: string }[] = [];
  for (const row of (memoResult.results ?? []) as unknown as LegacyMemoRow[]) {
    memos.push({ id: row.id, content: await openLegacyContent(context.env, row.content, row.content_format) });
  }
  const tags = (tagResult.results ?? []) as { path: string; pinned_at: string }[];
  return json({
    memos,
    images: ((imageResult.results ?? []) as unknown as LegacyImageRow[]).map((row) => ({
      id: row.id,
      memoId: row.memo_id,
      mime: row.mime,
      width: row.width,
      height: row.height,
      bytes: row.bytes
    })),
    tags: (rawPage === null ? tags : tags.slice(0, TAG_PAGE_ROWS)).map((row) => ({ path: row.path, pinnedAt: row.pinned_at })),
    moreTags: rawPage === null ? undefined : tags.length > TAG_PAGE_ROWS
  });
}
