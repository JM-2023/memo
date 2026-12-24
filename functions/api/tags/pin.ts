import { isSealedMeta, isTagId } from "../../../src/lib/sealed";
import { requireAuth } from "../_utils/auth";
import { CURRENT_SEQ_SQL, shapeTagMeta, TAG_COLUMNS, type TagMetaRow } from "../_utils/memos";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface TagPin {
  /** Keyed hash of the tag's name. */
  id: string;
  /** The name, sealed. */
  sealedPath: string;
  pinned: boolean;
  /** Kept when a renamed tag takes its pin along; otherwise now. */
  pinnedAt?: string;
}

/** A renamed tag moves the pins of everything under it: two rows each. */
export const MAX_TAG_PINS = 200;

function parsePins(value: unknown): TagPin[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TAG_PINS) return null;
  const pins = new Map<string, TagPin>();
  for (const raw of value) {
    const tag = (raw ?? {}) as Partial<Record<keyof TagPin, unknown>>;
    if (!isTagId(tag.id) || !isSealedMeta(tag.sealedPath) || typeof tag.pinned !== "boolean") return null;
    if (tag.pinnedAt !== undefined && (typeof tag.pinnedAt !== "string" || tag.pinnedAt.length > 40 || Number.isNaN(Date.parse(tag.pinnedAt)))) {
      return null;
    }
    pins.set(tag.id, { id: tag.id, sealedPath: tag.sealedPath, pinned: tag.pinned, pinnedAt: tag.pinnedAt });
  }
  return [...pins.values()];
}

/** The requested pins that differ from what is stored, numbered for seq allocation. */
const TARGET_SQL = `SELECT json_extract(j.value, '$.id') AS id,
    json_extract(j.value, '$.sealedPath') AS sealed_path,
    json_extract(j.value, '$.pinnedAt') AS pinned_at,
    ROW_NUMBER() OVER (ORDER BY j.key) AS rn
  FROM json_each(?) AS j
  WHERE EXISTS (SELECT 1 FROM tag_meta WHERE path = json_extract(j.value, '$.id') AND pinned_at IS NOT NULL)
    <> (json_extract(j.value, '$.pinnedAt') IS NOT NULL)`;

/** Pin or unpin tags. Meta rows are upserted, never deleted. */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<{ tags?: unknown }>(context.request, 200_000).catch(() => null);
  const pins = parsePins(body?.tags);
  if (!pins) return apiError(400, "TAG_INVALID", "The tag is invalid.");

  const now = nowIso();
  const requested = JSON.stringify(
    pins.map((pin) => ({ id: pin.id, sealedPath: pin.sealedPath, pinnedAt: pin.pinned ? (pin.pinnedAt ?? now) : null }))
  );
  const db = context.env.DB;
  const results = await db.batch([
    db
      .prepare(
        `WITH target AS MATERIALIZED (${TARGET_SQL})
         UPDATE sync_counter SET n = n + (SELECT COUNT(*) FROM target)
         WHERE id = 1 AND EXISTS (SELECT 1 FROM target)
         RETURNING n`
      )
      .bind(requested),
    db
      .prepare(
        `WITH target AS MATERIALIZED (${TARGET_SQL})
         INSERT OR REPLACE INTO tag_meta (path, sealed_path, pinned_at, updated_at, seq)
         SELECT id, sealed_path, pinned_at, ?, ${CURRENT_SEQ_SQL} - (SELECT COUNT(*) FROM target) + rn FROM target`
      )
      .bind(requested, now),
    db
      .prepare(`SELECT ${TAG_COLUMNS} FROM tag_meta WHERE path IN (SELECT json_extract(value, '$.id') FROM json_each(?))`)
      .bind(requested)
  ]);
  const stored = new Map(((results[2]?.results ?? []) as unknown as TagMetaRow[]).map((row) => [row.path, row]));
  return json({
    // A tag that never had a row and is not to be pinned has nothing to store.
    tags: pins.map((pin) => shapeTagMeta(stored.get(pin.id) ?? { path: pin.id, sealed_path: pin.sealedPath, pinned_at: null, seq: 0 }))
  });
}
