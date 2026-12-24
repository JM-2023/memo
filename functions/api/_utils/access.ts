// Access keys: what an AI assistant (the MCP server in mcp/) may do. The
// server enforces the coarse rules in the clear columns; which tags a key
// covers, and everything a key can decrypt, is settled on the owner's device
// before it reaches this table (src/lib/accessKeys.ts).

import { isSealedText } from "../../../src/lib/sealed";
import { verifyProof } from "./auth";
import { apiError, nowIso } from "./response";
import type { AppContext } from "./types";
import { VALID_ENTITY_ID } from "./memos";

export type ReadScope = "none" | "listed" | "all";
export type WriteScope = "none" | "own" | "readable";

export interface AccessRules {
  readScope: ReadScope;
  canImages: boolean;
  canCreate: boolean;
  editScope: WriteScope;
  trashScope: WriteScope;
  dailyWrites: number | null;
  expiresAt: string | null;
}

export interface AccessRow {
  id: string;
  token_hash: string;
  read_scope: ReadScope;
  can_images: number;
  can_create: number;
  edit_scope: WriteScope;
  trash_scope: WriteScope;
  daily_writes: number | null;
  paused: number;
  expires_at: string | null;
  owner_record: string;
  bundle: string;
  rev: number;
  share_rev: number;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  writes_day: string;
  writes_count: number;
}

export const ACCESS_COLUMNS = `id, token_hash, read_scope, can_images, can_create, edit_scope, trash_scope, daily_writes, paused,
  expires_at, owner_record, bundle, rev, share_rev, created_at, updated_at, last_used_at, writes_day, writes_count`;
export const MAX_ACCESS_KEYS = 50;
const MAX_SEALED_RECORD_CHARS = 20_000;
/** One use is recorded per this long, so a chatty assistant does not cost a write per call. */
const LAST_USED_STEP_MS = 60_000;

export function utcDay(iso: string): string {
  return iso.slice(0, 10);
}

export function shapeAccess(row: AccessRow, shared: number, now: string) {
  return {
    id: row.id,
    readScope: row.read_scope,
    canImages: Boolean(row.can_images),
    canCreate: Boolean(row.can_create),
    editScope: row.edit_scope,
    trashScope: row.trash_scope,
    dailyWrites: row.daily_writes,
    paused: Boolean(row.paused),
    expiresAt: row.expires_at,
    record: row.owner_record,
    rev: row.rev,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    writesToday: row.writes_day === utcDay(now) ? row.writes_count : 0,
    shared
  };
}

/** Rules as sent by the owner's device, or null when they make no sense together. */
export function parseAccessRules(value: unknown): AccessRules | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  const scopes: readonly unknown[] = ["none", "own", "readable"];
  if (raw.readScope !== "none" && raw.readScope !== "listed" && raw.readScope !== "all") return null;
  if (!scopes.includes(raw.editScope) || !scopes.includes(raw.trashScope)) return null;
  if (typeof raw.canImages !== "boolean" || typeof raw.canCreate !== "boolean") return null;
  // Changing a memo starts from its current text.
  if (raw.readScope === "none" && (raw.editScope !== "none" || raw.trashScope !== "none" || raw.canImages)) return null;
  const dailyWrites = raw.dailyWrites ?? null;
  if (dailyWrites !== null && (!Number.isSafeInteger(dailyWrites) || (dailyWrites as number) < 1 || (dailyWrites as number) > 100_000)) return null;
  const expiresAt = raw.expiresAt ?? null;
  if (expiresAt !== null && (typeof expiresAt !== "string" || expiresAt.length > 40 || Number.isNaN(Date.parse(expiresAt)))) return null;
  return {
    readScope: raw.readScope,
    canImages: raw.canImages,
    canCreate: raw.canCreate,
    editScope: raw.editScope as WriteScope,
    trashScope: raw.trashScope as WriteScope,
    dailyWrites: dailyWrites as number | null,
    // One spelling, so SQL can compare it as text.
    expiresAt: expiresAt === null ? null : new Date(expiresAt as string).toISOString()
  };
}

export function isSealedRecord(value: unknown): value is string {
  return isSealedText(value, MAX_SEALED_RECORD_CHARS);
}

/**
 * Gate for the endpoints an access key calls: `Authorization: Bearer
 * <key id>.<token>`. Cookies are never looked at here, and a bearer token
 * never opens the owner's endpoints. A Response means "denied".
 */
export async function requireAccess(context: AppContext): Promise<AccessRow | Response> {
  const [, id, token] = /^Bearer ([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{43})$/.exec(context.request.headers.get("Authorization") ?? "") ?? [];
  const invalid = () => apiError(401, "ACCESS_KEY_INVALID", "This access key does not exist or was revoked.");
  if (!id || !token) return invalid();
  const db = context.env.DB.withSession("first-primary");
  const row = await db
    .prepare(`SELECT ${ACCESS_COLUMNS} FROM access_keys WHERE id = ? AND EXISTS (SELECT 1 FROM e2ee_state WHERE status = 'active')`)
    .bind(id)
    .first<AccessRow>();
  if (!row || !(await verifyProof(token, row.token_hash))) return invalid();
  const now = nowIso();
  if (row.paused) return apiError(403, "ACCESS_KEY_PAUSED", "The owner has paused this access key.");
  if (row.expires_at !== null && row.expires_at <= now) return apiError(403, "ACCESS_KEY_EXPIRED", "This access key has expired.");
  if (!row.last_used_at || Date.parse(now) - Date.parse(row.last_used_at) > LAST_USED_STEP_MS) {
    context.waitUntil(context.env.DB.prepare("UPDATE access_keys SET last_used_at = ? WHERE id = ?").bind(now, id).run());
  }
  return row;
}

export function accessDenied(what: string): Response {
  return apiError(403, "ACCESS_DENIED", `This access key may not ${what}.`);
}

/** Which live memos (aliased `m`) a key may read, as SQL plus its bindings. */
export function readableSql(row: AccessRow): { sql: string; bindings: unknown[] } {
  if (row.read_scope === "all") return { sql: "m.deleted_at IS NULL", bindings: [] };
  return {
    sql: "m.deleted_at IS NULL AND EXISTS (SELECT 1 FROM access_shares s WHERE s.access_id = ? AND s.memo_id = m.id)",
    bindings: [row.read_scope === "listed" ? row.id : ""]
  };
}

export function writableSql(row: AccessRow, scope: WriteScope): { sql: string; bindings: unknown[] } | null {
  if (scope === "none") return null;
  const readable = readableSql(row);
  return scope === "own" ? { sql: `${readable.sql} AND m.origin = ?`, bindings: [...readable.bindings, row.id] } : readable;
}

/**
 * The first statement of every write: re-check the key inside the write's own
 * transaction and count the write against its daily limit. `predicate` is the
 * rest of what must hold, so a write that will not happen is not counted.
 * Later statements apply only while `write_token` is this request's.
 */
export function claimWrite(
  db: D1Database,
  row: AccessRow,
  writeToken: string,
  now: string,
  predicate: { sql: string; bindings: unknown[] }
): D1PreparedStatement {
  const day = utcDay(now);
  return db
    .prepare(
      `UPDATE access_keys
       SET writes_count = CASE WHEN writes_day = ? THEN writes_count + 1 ELSE 1 END,
           writes_day = ?, write_token = ?, last_used_at = ?
       WHERE id = ? AND rev = ? AND paused = 0
         AND (expires_at IS NULL OR expires_at > ?)
         AND (daily_writes IS NULL OR writes_day <> ? OR writes_count < daily_writes)
         AND (${predicate.sql})
       RETURNING id`
    )
    .bind(day, day, writeToken, now, row.id, row.rev, now, day, ...predicate.bindings);
}

export const WRITE_CLAIMED_SQL = "EXISTS (SELECT 1 FROM access_keys WHERE id = ? AND write_token = ?)";

/** Why claimWrite refused although the memo itself allowed it. */
export async function writeRefusal(context: AppContext, row: AccessRow): Promise<Response> {
  const current = await context.env.DB
    .prepare(`SELECT ${ACCESS_COLUMNS} FROM access_keys WHERE id = ?`)
    .bind(row.id)
    .first<AccessRow>();
  if (current && current.daily_writes !== null && current.writes_day === utcDay(nowIso()) && current.writes_count >= current.daily_writes) {
    return apiError(429, "ACCESS_DAILY_LIMIT", `This access key has reached its limit of writes for today (${current.daily_writes}, counted per UTC day).`, {
      max: current.daily_writes
    });
  }
  return apiError(409, "VERSION_CONFLICT", "The memo or this key's permissions changed. Read it again and retry.");
}

export function parseMemoIds(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  return value.every((id) => typeof id === "string" && VALID_ENTITY_ID.test(id)) ? [...new Set(value as string[])] : null;
}
