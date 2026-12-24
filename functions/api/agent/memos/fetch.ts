import { accessDenied, parseMemoIds, readableSql, requireAccess } from "../../_utils/access";
import { groupImages, IMAGE_META_COLUMNS, MEMO_COLUMNS, shapeMemo, type ImageMetaRow, type MemoRow } from "../../_utils/memos";
import { apiError, json, readJson } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";

const MAX_IDS = 200;
/** Stored characters per answer; the caller asks again for what did not fit. */
const MAX_CHARS = 1_000_000;

/**
 * The sealed text of some memos, `{ ids }` in, each with the key material
 * this access key opens it with. Ids it may not read are left out, exactly
 * like ids that do not exist.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  if (access.read_scope === "none") return accessDenied("read memos");
  const body = await readJson<{ ids?: unknown }>(context.request, 100_000).catch(() => null);
  const ids = parseMemoIds(body?.ids, MAX_IDS);
  if (!ids) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");

  const db = context.env.DB;
  const readable = readableSql(access);
  const idsJson = JSON.stringify(ids);
  const columns = MEMO_COLUMNS.split(", ").map((column) => `m.${column}`).join(", ");
  const [memoResult, imageResult] = await db.batch([
    db
      .prepare(
        `SELECT *, SUM(length(content)) OVER (ORDER BY seq, id ROWS UNBOUNDED PRECEDING) - length(content) AS before_chars FROM (
           SELECT ${columns}, (SELECT s.sealed_key FROM access_shares s WHERE s.access_id = ? AND s.memo_id = m.id) AS share
           FROM memos m WHERE m.id IN (SELECT value FROM json_each(?)) AND ${readable.sql}
         ) ORDER BY seq, id`
      )
      .bind(access.id, idsJson, ...readable.bindings),
    db
      .prepare(
        `SELECT ${IMAGE_META_COLUMNS} FROM memo_images
         WHERE ? AND memo_id IN (SELECT m.id FROM memos m WHERE m.id IN (SELECT value FROM json_each(?)) AND ${readable.sql})
         ORDER BY memo_id COLLATE BINARY, ord`
      )
      .bind(access.can_images, idsJson, ...readable.bindings)
  ]);
  const rows = (memoResult.results ?? []) as unknown as (MemoRow & { share: string | null; before_chars: number })[];
  const page = rows.filter((row) => row.before_chars < MAX_CHARS);
  const images = groupImages((imageResult.results ?? []) as unknown as ImageMetaRow[]);
  return json({
    memos: page.map((row) => ({ ...shapeMemo(row, images.get(row.id) ?? []), share: row.share, own: row.origin === access.id })),
    /** Readable, but over this answer's size: ask for them next. */
    more: rows.slice(page.length).map((row) => row.id)
  });
}
