import { isProof } from "../../../src/lib/sealed";
import { ACCESS_COLUMNS, isSealedRecord, MAX_ACCESS_KEYS, parseAccessRules, shapeAccess, type AccessRow } from "../_utils/access";
import { hashProof, requireAuth } from "../_utils/auth";
import { VALID_ENTITY_ID } from "../_utils/memos";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

/** Every access key, with its sealed record for the owner's device to open. */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireAuth(context);
  if (denied) return denied;
  const rows = await context.env.DB
    .prepare(
      `SELECT ${ACCESS_COLUMNS}, (SELECT COUNT(*) FROM access_shares WHERE access_id = access_keys.id) AS shared
       FROM access_keys ORDER BY created_at DESC, id`
    )
    .all<AccessRow & { shared: number }>();
  const now = nowIso();
  return json({ keys: (rows.results ?? []).map((row) => shapeAccess(row, row.shared, now)) });
}

/** Issue a key. The device made its secret; the server gets the token's hash and two sealed records. */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<Record<string, unknown>>(context.request, 100_000).catch(() => null);
  const rules = parseAccessRules(body?.rules);
  if (!body || !rules || typeof body.id !== "string" || !VALID_ENTITY_ID.test(body.id) || !isProof(body.token)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  if (!isSealedRecord(body.record) || !isSealedRecord(body.bundle)) {
    return apiError(400, "NOT_ENCRYPTED", "This server only stores data that was encrypted on the device.");
  }
  const now = nowIso();
  const row = await context.env.DB
    .prepare(
      `INSERT INTO access_keys (id, token_hash, read_scope, can_images, can_create, edit_scope, trash_scope, daily_writes, expires_at,
         owner_record, bundle, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM access_keys) < ${MAX_ACCESS_KEYS} AND NOT EXISTS (SELECT 1 FROM access_keys WHERE id = ?)
       RETURNING ${ACCESS_COLUMNS}`
    )
    .bind(
      body.id,
      await hashProof(body.token),
      rules.readScope,
      Number(rules.canImages),
      Number(rules.canCreate),
      rules.editScope,
      rules.trashScope,
      rules.dailyWrites,
      rules.expiresAt,
      body.record,
      body.bundle,
      now,
      now,
      body.id
    )
    .first<AccessRow>();
  if (!row) return apiError(409, "ACCESS_LIMIT_EXCEEDED", `There can be up to ${MAX_ACCESS_KEYS} access keys.`, { max: MAX_ACCESS_KEYS });
  return json({ key: shapeAccess(row, 0, now) });
}
