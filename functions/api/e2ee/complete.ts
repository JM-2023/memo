import { isSealedMeta, isTagId } from "../../../src/lib/sealed";
import { createSessionCookie, requireSession, verifiedSession } from "../_utils/auth";
import { getOrCreateCacheKey, retireCacheKey } from "../_utils/crypto";
import { NOTHING_LEGACY_SQL, readE2ee, refuseUpgradeStep, RUN_IS_CURRENT_SQL } from "../_utils/e2ee";
import { CURRENT_SEQ_SQL } from "../_utils/memos";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

/**
 * The last step: once nothing readable is left, the new passcode replaces
 * the old one, tag names are swapped for sealed ones, and every other device
 * is signed out and made to load the notebook afresh. All or nothing.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireSession(context);
  if (denied) return denied;
  const session = verifiedSession(context);
  if (session?.e2ee?.status === "active") {
    return apiError(409, "E2EE_ALREADY_ACTIVE", "The notebook is already end-to-end encrypted.");
  }

  const body = await readJson<{ inbox?: unknown; tags?: unknown }>(context.request, 1_000_000).catch(() => null);
  if (!Array.isArray(body?.tags)) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  const refused = refuseUpgradeStep(session?.e2ee, body.inbox);
  if (refused) return refused;
  const tags: { id: string; sealedPath: string; pinnedAt: string }[] = [];
  for (const raw of body.tags as { id?: unknown; sealedPath?: unknown; pinnedAt?: unknown }[]) {
    if (!isTagId(raw?.id) || !isSealedMeta(raw.sealedPath) || typeof raw.pinnedAt !== "string" || Number.isNaN(Date.parse(raw.pinnedAt))) {
      return apiError(400, "TAG_INVALID", "The tag is invalid.");
    }
    tags.push({ id: raw.id, sealedPath: raw.sealedPath, pinnedAt: raw.pinnedAt });
  }

  const now = nowIso();
  const db = context.env.DB;
  // The first statement decides; the rest apply only to the state it left,
  // which no other request can have written: the stamp is this request's own.
  const stamp = `${now}#${crypto.randomUUID()}`;
  const won = "EXISTS (SELECT 1 FROM e2ee_state WHERE id = 1 AND status = 'active' AND updated_at = ?)";
  const results = await db.batch([
    db
      .prepare(
        `UPDATE e2ee_state SET status = 'active', updated_at = ?
         WHERE id = 1 AND ${RUN_IS_CURRENT_SQL} AND ${NOTHING_LEGACY_SQL}
         RETURNING status`
      )
      .bind(stamp, body.inbox),
    db.prepare(`DELETE FROM tag_meta WHERE ${won}`).bind(stamp),
    db
      .prepare(
        `UPDATE sync_counter SET n = n + 1, sync_epoch = lower(hex(randomblob(16))) WHERE id = 1 AND ${won}`
      )
      .bind(stamp),
    db
      .prepare(
        `INSERT OR REPLACE INTO tag_meta (path, sealed_path, pinned_at, updated_at, seq)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.sealedPath'), json_extract(value, '$.pinnedAt'), ?, ${CURRENT_SEQ_SQL}
         FROM json_each(?) WHERE ${won}`
      )
      .bind(now, JSON.stringify(tags), stamp),
    db.prepare(`DELETE FROM tag_operation_lock WHERE ${won}`).bind(stamp),
    retireCacheKey(db, won, [stamp]),
    db
      .prepare(
        `UPDATE auth_state
         SET password_hash = (SELECT auth_hash FROM e2ee_state WHERE id = 1), session_generation = session_generation + 1, updated_at = ?
         WHERE id = 1 AND ${won}
         RETURNING session_generation`
      )
      .bind(now, stamp)
  ]);
  const generation = (results[6]?.results?.[0] as { session_generation?: unknown } | undefined)?.session_generation;
  if (typeof generation !== "number") {
    // The keys may have been replaced since the session was read.
    const replaced = refuseUpgradeStep(await readE2ee(context.env), body.inbox);
    if (replaced) return replaced;
    return apiError(409, "E2EE_NOT_FINISHED", "Some memos or images are not encrypted yet.");
  }
  return json(
    { ok: true, cacheKey: await getOrCreateCacheKey(context.env) },
    { headers: { "Set-Cookie": await createSessionCookie(context.env, generation) } }
  );
}
