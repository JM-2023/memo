import { isInboxKey, isSealedMeta, isSealedText, MAX_SEALED_MEMO_CHARS, SEALED_FORMAT } from "../../../../src/lib/sealed";
import { accessDenied, claimWrite, readableSql, requireAccess, WRITE_CLAIMED_SQL, writeRefusal } from "../../_utils/access";
import { claimSeq, claimedSeq, CURRENT_SEQ_SQL, notEncrypted, VALID_ENTITY_ID } from "../../_utils/memos";
import { apiError, json, nowIso, readJson } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";

/**
 * The memos this key can read, as `[id, seq]` pairs. The assistant's MCP
 * server keeps what it has opened in memory and asks only for what is new;
 * `?rev=` with the last answer's value makes an unchanged notebook free.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  if (access.read_scope === "none") return accessDenied("read memos");

  const db = context.env.DB;
  const counter = await db.prepare("SELECT n, sync_epoch FROM sync_counter WHERE id = 1").first<{ n: number; sync_epoch: string }>();
  if (!counter) throw new Error("sync_counter row missing — run migrations");
  const rev = `${counter.sync_epoch}.${counter.n}.${access.rev}.${access.share_rev}`;
  if (new URL(context.request.url).searchParams.get("rev") === rev) return json({ rev, unchanged: true });

  const readable = readableSql(access);
  const rows = await db
    .prepare(`SELECT m.id, m.seq FROM memos m WHERE ${readable.sql} ORDER BY m.created_at DESC, m.id DESC`)
    .bind(...readable.bindings)
    .all<{ id: string; seq: number }>();
  return json({ rev, memos: (rows.results ?? []).map((row) => [row.id, row.seq]) });
}

interface CreateBody {
  id?: unknown;
  content?: unknown;
  /** The memo's new key, sealed to the notebook's inbox: the owner opens the memo with it. */
  sealedKey?: unknown;
  /** The same key sealed for this access key, so it can read its own memo back. */
  share?: unknown;
}

/** Add a memo. The writer needs no reading right: it only holds the inbox's public key. */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  if (!access.can_create) return accessDenied("add memos");

  const body = await readJson<CreateBody>(context.request, 500_000).catch(() => null);
  if (!body || typeof body.id !== "string" || !VALID_ENTITY_ID.test(body.id)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  if (typeof body.content === "string" && body.content.length > MAX_SEALED_MEMO_CHARS) {
    return apiError(400, "MEMO_CONTENT_TOO_LONG", "The memo is too long.");
  }
  if (!isSealedText(body.content) || !isInboxKey(body.sealedKey)) return notEncrypted();
  if (access.read_scope === "listed" && !isSealedMeta(body.share)) return notEncrypted();

  const db = context.env.DB;
  const id = body.id;
  const now = nowIso();
  const token = crypto.randomUUID();
  const claimed = [access.id, token];
  const results = await db.batch([
    claimWrite(db, access, token, now, {
      sql: "NOT EXISTS (SELECT 1 FROM memos WHERE id = ?) AND NOT EXISTS (SELECT 1 FROM tombstones WHERE id = ?)",
      bindings: [id, id]
    }),
    claimSeq(db, WRITE_CLAIMED_SQL, claimed),
    db
      .prepare(
        `INSERT INTO memos (id, content, content_format, sealed_key, origin, mutation_token, creation_token, created_at, updated_at, seq, creation_seq)
         SELECT ?, ?, '${SEALED_FORMAT}', ?, ?, ?, ?, ?, ?, ${CURRENT_SEQ_SQL}, ${CURRENT_SEQ_SQL} WHERE ${WRITE_CLAIMED_SQL}`
      )
      .bind(id, body.content, body.sealedKey, access.id, token, id, now, now, ...claimed),
    ...(access.read_scope === "listed"
      ? [
          db
            .prepare(`INSERT INTO access_shares (access_id, memo_id, sealed_key) SELECT ?, ?, ? WHERE ${WRITE_CLAIMED_SQL}`)
            .bind(access.id, id, body.share, ...claimed)
        ]
      : [])
  ]);
  const seq = claimedSeq(results[1]);
  if (seq !== null) return json({ id, seq, createdAt: now });

  // The answer to an earlier try may have been lost: the same id from the
  // same key, still as it was written, is that memo.
  const existing = await db
    .prepare("SELECT seq, created_at FROM memos WHERE id = ? AND origin = ? AND seq = creation_seq")
    .bind(id, access.id)
    .first<{ seq: number; created_at: string }>();
  return existing ? json({ id, seq: existing.seq, createdAt: existing.created_at, idempotent: true }) : writeRefusal(context, access);
}
