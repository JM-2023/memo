import { ACCESS_COLUMNS, isSealedRecord, parseAccessRules, shapeAccess, type AccessRow } from "../_utils/access";
import { requireAuth } from "../_utils/auth";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

function notFound(): Response {
  return apiError(404, "ACCESS_KEY_NOT_FOUND", "The access key no longer exists.");
}

/**
 * Change a key in place, `{ paused }` or `{ rules, record, bundle }`: the
 * assistant keeps the key it was configured with and picks the change up on
 * its next call.
 */
export async function onRequestPut(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const id = String(context.params.id ?? "");
  const body = await readJson<Record<string, unknown>>(context.request, 100_000).catch(() => null);
  if (!body) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  const db = context.env.DB;
  const now = nowIso();
  const count = db.prepare("SELECT COUNT(*) AS shared FROM access_shares WHERE access_id = ?").bind(id);

  let update: D1PreparedStatement[];
  if (typeof body.paused === "boolean" && body.rules === undefined) {
    update = [
      db
        .prepare(`UPDATE access_keys SET paused = ?, rev = rev + 1, updated_at = ? WHERE id = ? RETURNING ${ACCESS_COLUMNS}`)
        .bind(Number(body.paused), now, id)
    ];
  } else {
    const rules = parseAccessRules(body.rules);
    if (!rules) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
    if (!isSealedRecord(body.record) || !isSealedRecord(body.bundle)) {
      return apiError(400, "NOT_ENCRYPTED", "This server only stores data that was encrypted on the device.");
    }
    update = [
      db
        .prepare(
          `UPDATE access_keys
           SET read_scope = ?, can_images = ?, can_create = ?, edit_scope = ?, trash_scope = ?, daily_writes = ?, expires_at = ?,
               owner_record = ?, bundle = ?, rev = rev + 1, updated_at = ?
           WHERE id = ?
           RETURNING ${ACCESS_COLUMNS}`
        )
        .bind(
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
          id
        ),
      // The device shares again what the new rules cover. Until it has, the
      // key can read less than it should, never more.
      db.prepare("DELETE FROM access_shares WHERE access_id = ?").bind(id)
    ];
  }
  const results = await db.batch([...update, count]);
  const row = results[0]?.results?.[0] as unknown as AccessRow | undefined;
  if (!row) return notFound();
  const shared = Number((results[results.length - 1]?.results?.[0] as { shared?: unknown } | undefined)?.shared ?? 0);
  return json({ key: shapeAccess(row, shared, now) });
}

/** Revoke. Its shares go with it (migration 0008's trigger). */
export async function onRequestDelete(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;
  await context.env.DB.prepare("DELETE FROM access_keys WHERE id = ?").bind(String(context.params.id ?? "")).run();
  return json({ ok: true });
}
