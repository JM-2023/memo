import { isSealedMeta } from "../../../../src/lib/sealed";
import { parseMemoIds } from "../../_utils/access";
import { requireAuth } from "../../_utils/auth";
import { VALID_ENTITY_ID } from "../../_utils/memos";
import { apiError, json, readJson, requireSameOrigin } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";

export const MAX_SHARE_CHANGES = 1_000;

/** Which memos a 'listed' key can read right now, for the owner's device to compare with the rules. */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireAuth(context);
  if (denied) return denied;
  const rows = await context.env.DB
    .prepare("SELECT memo_id FROM access_shares WHERE access_id = ?")
    .bind(String(context.params.id ?? ""))
    .all<{ memo_id: string }>();
  return json({ ids: (rows.results ?? []).map((row) => row.memo_id) });
}

/**
 * Give and take away memos: `{ rev, add: [{ id, seq, key }], remove: [id] }`.
 * The rev must be the rules the device worked from, and each seq the version
 * of the memo it judged by them: a device still holding older rules, or an
 * older text, shares nothing by them.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const accessId = String(context.params.id ?? "");
  const body = await readJson<{ rev?: unknown; add?: unknown; remove?: unknown }>(context.request, 1_000_000).catch(() => null);
  const remove = parseMemoIds(body?.remove ?? [], MAX_SHARE_CHANGES);
  const add = body?.add ?? [];
  if (
    !body ||
    !Number.isSafeInteger(body.rev) ||
    !remove ||
    !Array.isArray(add) ||
    add.length > MAX_SHARE_CHANGES ||
    !add.every((item) => typeof item?.id === "string" && VALID_ENTITY_ID.test(item.id) && Number.isSafeInteger(item.seq) && isSealedMeta(item.key))
  ) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const db = context.env.DB;
  const current = "EXISTS (SELECT 1 FROM access_keys WHERE id = ?1 AND rev = ?2 AND read_scope = 'listed')";
  const results = await db.batch([
    db.prepare(`SELECT ${current} AS current`).bind(accessId, body.rev),
    db
      .prepare(`DELETE FROM access_shares WHERE access_id = ?1 AND memo_id IN (SELECT value FROM json_each(?3)) AND ${current}`)
      .bind(accessId, body.rev, JSON.stringify(remove)),
    db
      .prepare(
        `INSERT OR REPLACE INTO access_shares (access_id, memo_id, sealed_key)
         SELECT ?1, m.id, json_extract(j.value, '$[2]')
         FROM json_each(?3) AS j JOIN memos AS m ON m.id = json_extract(j.value, '$[0]') AND m.seq = json_extract(j.value, '$[1]')
         WHERE ${current}`
      )
      .bind(accessId, body.rev, JSON.stringify(add.map((item) => [item.id, item.seq, item.key]))),
    db.prepare("UPDATE access_keys SET share_rev = share_rev + 1 WHERE id = ? AND rev = ?").bind(accessId, body.rev)
  ]);
  if (!(results[0]?.results?.[0] as { current?: unknown } | undefined)?.current) {
    return apiError(409, "VERSION_CONFLICT", "The access key changed. Load it again.");
  }
  return json({ ok: true });
}
