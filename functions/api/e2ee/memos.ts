import { isSealedText, SEALED_FORMAT } from "../../../src/lib/sealed";
import { requireSession, verifiedSession } from "../_utils/auth";
import { LEGACY_MEMO_SQL, refuseUpgradeStep, RUN_IS_CURRENT_SQL } from "../_utils/e2ee";
import { notEncrypted, VALID_ENTITY_ID } from "../_utils/memos";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

const MAX_MEMOS = 100;
/** D1 caps a bound string at 2 MB; sealed text is ASCII, so characters are bytes. */
const MAX_GROUP_CHARS = 1_900_000;

/**
 * Swap readable text for the device's sealed copy. Not an edit: dates and
 * sync numbers stay, and a row that is already sealed is left alone, so a
 * repeated request changes nothing.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireSession(context);
  if (denied) return denied;

  const body = await readJson<{ inbox?: unknown; memos?: unknown }>(context.request, 16_000_000).catch(() => null);
  if (!Array.isArray(body?.memos) || body.memos.length === 0 || body.memos.length > MAX_MEMOS) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const refused = refuseUpgradeStep(verifiedSession(context)?.e2ee, body.inbox);
  if (refused) return refused;
  const db = context.env.DB;
  // One statement per memo or per small group keeps every bound value legal.
  const groups: string[][] = [];
  let groupChars = 0;
  for (const raw of body.memos as { id?: unknown; content?: unknown }[]) {
    if (typeof raw?.id !== "string" || !VALID_ENTITY_ID.test(raw.id)) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
    if (!isSealedText(raw.content)) return notEncrypted();
    const row = JSON.stringify([raw.id, raw.content]);
    const current = groups[groups.length - 1];
    if (!current || groupChars + row.length + 1 > MAX_GROUP_CHARS) {
      groups.push([row]);
      groupChars = row.length + 2;
    } else {
      current.push(row);
      groupChars += row.length + 1;
    }
  }
  const results = await db.batch(
    groups.map((rows) =>
      db
        .prepare(
          `UPDATE memos SET content = src.content, content_format = '${SEALED_FORMAT}'
           FROM (SELECT json_extract(value, '$[0]') AS id, json_extract(value, '$[1]') AS content FROM json_each(?)) AS src
           WHERE memos.id = src.id AND memos.${LEGACY_MEMO_SQL}
             AND ${RUN_IS_CURRENT_SQL}`
        )
        .bind(`[${rows.join(",")}]`, body.inbox)
    )
  );
  return json({ sealed: results.reduce((sum, result) => sum + Number(result.meta?.changes ?? 0), 0) });
}
