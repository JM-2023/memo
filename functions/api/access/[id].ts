import { ACCESS_COLUMNS, isSealedRecord, parseAccessRules, shapeAccess, type AccessRow } from "../_utils/access";
import { requireAuth } from "../_utils/auth";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

function notFound(): Response {
  return apiError(404, "ACCESS_KEY_NOT_FOUND", "The access key no longer exists.");
}

/**
 * Change a key in place at the version the owner saw, with `expectedRev`
 * and either `paused` or `rules, record, bundle`.
 */
export async function onRequestPut(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const id = String(context.params.id ?? "");
  const body = await readJson<Record<string, unknown>>(context.request, 100_000).catch(() => null);
  const expectedRev = body?.expectedRev;
  if (!body || typeof expectedRev !== "number" || !Number.isSafeInteger(expectedRev) || expectedRev < 1) {
    return apiError(400, "INVALID_REQUEST_BODY", "The access key version is required.");
  }
  let guard = "id = ? AND rev = ?";
  const bindings: (number | string)[] = [id, expectedRev];
  // A tag rename decides whether the destination is unused from the pulled
  // notebook. A new memo since that pull could change a rename into a merge.
  if (body.snapshot !== undefined) {
    const snapshot = body.snapshot as { cursor?: unknown; syncEpoch?: unknown } | null;
    const cursor = snapshot?.cursor;
    const epoch = snapshot?.syncEpoch;
    if (typeof cursor !== "number" || !Number.isSafeInteger(cursor) || cursor < 0 || typeof epoch !== "string" || !epoch) {
      return apiError(400, "INVALID_REQUEST_BODY", "Invalid notebook snapshot.");
    }
    guard += " AND EXISTS (SELECT 1 FROM sync_counter WHERE id = 1 AND n = ? AND sync_epoch = ?)";
    bindings.push(cursor, epoch);
  }
  const db = context.env.DB;
  const now = nowIso();
  const count = db.prepare("SELECT (SELECT COUNT(*) FROM access_shares WHERE access_id = access_keys.id) AS shared FROM access_keys WHERE id = ?").bind(id);

  let update: D1PreparedStatement[];
  if (typeof body.paused === "boolean" && body.rules === undefined) {
    update = [
      db
        .prepare(`UPDATE access_keys SET paused = ?, rev = rev + 1, updated_at = ? WHERE ${guard} RETURNING ${ACCESS_COLUMNS}`)
        .bind(Number(body.paused), now, ...bindings)
    ];
  } else {
    const rules = parseAccessRules(body.rules);
    if (!rules) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
    if (!isSealedRecord(body.record) || !isSealedRecord(body.bundle)) {
      return apiError(400, "NOT_ENCRYPTED", "This server only stores data that was encrypted on the device.");
    }
    update = [
      // In this transaction both statements test the same original revision.
      // A stale edit must leave the new rules and all their shares intact.
      db.prepare(`DELETE FROM access_shares WHERE access_id IN (SELECT id FROM access_keys WHERE ${guard})`).bind(...bindings),
      db
        .prepare(
          `UPDATE access_keys
           SET read_scope = ?, can_images = ?, can_create = ?, edit_scope = ?, trash_scope = ?, daily_writes = ?, expires_at = ?,
               owner_record = ?, bundle = ?, rev = rev + 1, updated_at = ?
           WHERE ${guard}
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
          ...bindings
        )
    ];
  }
  const results = await db.batch([...update, count]);
  const current = results[update.length]?.results?.[0] as { shared: number } | undefined;
  if (!current) return notFound();
  const row = results[update.length - 1]?.results?.[0] as unknown as AccessRow | undefined;
  if (!row) return apiError(409, "VERSION_CONFLICT", "The access key or notebook changed. Review the latest settings and try again.");
  return json({ key: shapeAccess(row, current.shared, now) });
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
