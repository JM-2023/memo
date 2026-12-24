import { isSealedText, MAX_SEALED_MEMO_CHARS } from "../../../../src/lib/sealed";
import { accessDenied, claimWrite, requireAccess, writableSql, WRITE_CLAIMED_SQL, writeRefusal, type AccessRow } from "../../_utils/access";
import { claimSeq, claimedSeq, CURRENT_SEQ_SQL, notEncrypted } from "../../_utils/memos";
import { apiError, json, nowIso, readJson } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";

function parseSeq(value: unknown): number | null {
  const seq = Number(value);
  return value !== null && value !== "" && Number.isSafeInteger(seq) && seq >= 0 ? seq : null;
}

async function write(
  context: AppContext,
  access: AccessRow,
  scope: { sql: string; bindings: unknown[] },
  id: string,
  expectedSeq: number,
  now: string,
  set: (token: string) => { sql: string; bindings: unknown[] }
): Promise<Response> {
  const db = context.env.DB;
  const token = crypto.randomUUID();
  const { sql, bindings } = set(token);
  const claimed = [access.id, token];
  const results = await db.batch([
    claimWrite(db, access, token, now, {
      sql: `EXISTS (SELECT 1 FROM memos m WHERE m.id = ? AND m.seq = ? AND ${scope.sql})`,
      bindings: [id, expectedSeq, ...scope.bindings]
    }),
    claimSeq(db, WRITE_CLAIMED_SQL, claimed),
    db
      .prepare(`UPDATE memos SET ${sql}, seq = ${CURRENT_SEQ_SQL} WHERE id = ? AND ${WRITE_CLAIMED_SQL}`)
      .bind(...bindings, id, ...claimed)
  ]);
  const seq = claimedSeq(results[1]);
  if (seq !== null) return json({ id, seq, updatedAt: now });
  const memo = await db.prepare(`SELECT m.seq FROM memos m WHERE m.id = ? AND ${scope.sql}`).bind(id, ...scope.bindings).first<{ seq: number }>();
  if (!memo) return apiError(404, "MEMO_NOT_FOUND", "There is no such memo this access key may change.");
  return writeRefusal(context, access);
}

/** Replace a memo's text: `{ expectedSeq, content }`, sealed with the memo's own key. */
export async function onRequestPut(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  const scope = writableSql(access, access.edit_scope);
  if (!scope) return accessDenied("edit memos");

  const body = await readJson<{ expectedSeq?: unknown; content?: unknown }>(context.request, 500_000).catch(() => null);
  const expectedSeq = parseSeq(body?.expectedSeq ?? null);
  if (!body || expectedSeq === null) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  if (typeof body.content === "string" && body.content.length > MAX_SEALED_MEMO_CHARS) {
    return apiError(400, "MEMO_CONTENT_TOO_LONG", "The memo is too long.");
  }
  if (!isSealedText(body.content)) return notEncrypted();
  const now = nowIso();
  const content = body.content;
  // The write's own token marks whose edit it is: this key keeps the memo,
  // others lose it until the owner's device has read the new text (0008's trigger).
  return write(context, access, scope, String(context.params.id ?? ""), expectedSeq, now, (token) => ({
    sql: "content = ?, updated_at = ?, mutation_token = ?",
    bindings: [content, now, token]
  }));
}

/** Move a memo to Trash, where only the owner can restore or delete it. */
export async function onRequestDelete(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  const scope = writableSql(access, access.trash_scope);
  if (!scope) return accessDenied("move memos to Trash");
  const expectedSeq = parseSeq(new URL(context.request.url).searchParams.get("expectedSeq"));
  if (expectedSeq === null) return apiError(400, "INVALID_REQUEST_BODY", "expectedSeq is required.");
  const now = nowIso();
  return write(context, access, scope, String(context.params.id ?? ""), expectedSeq, now, () => ({ sql: "deleted_at = ?", bindings: [now] }));
}
