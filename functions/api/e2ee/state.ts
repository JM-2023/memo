import { requireSession, verifiedSession } from "../_utils/auth";
import { kdfOf, LEGACY_IMAGE_SQL, LEGACY_MEMO_SQL, sealedNotebook } from "../_utils/e2ee";
import { json } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface CountRow {
  memos: number;
  images: number;
  sealed_memos: number;
  sealed_images: number;
}

/**
 * Where the upgrade stands. A device that did not start it needs the sealed
 * notebook key to carry on: the passcode chosen at the start opens it, and so
 * does the recovery code.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;

  const e2ee = verifiedSession(context)?.e2ee ?? null;
  const counts = await context.env.DB
    .prepare(
      `SELECT (SELECT COUNT(*) FROM memos WHERE ${LEGACY_MEMO_SQL}) AS memos,
              (SELECT COUNT(*) FROM memo_images WHERE ${LEGACY_IMAGE_SQL}) AS images,
              (SELECT COUNT(*) FROM memos WHERE NOT (${LEGACY_MEMO_SQL})) AS sealed_memos,
              (SELECT COUNT(*) FROM memo_images WHERE NOT (${LEGACY_IMAGE_SQL})) AS sealed_images`
    )
    .first<CountRow>();
  return json({
    mode: e2ee?.status ?? "legacy",
    remaining: { memos: counts?.memos ?? 0, images: counts?.images ?? 0 },
    sealed: { memos: counts?.sealed_memos ?? 0, images: counts?.sealed_images ?? 0 },
    keys: e2ee ? { kdf: kdfOf(e2ee), ...sealedNotebook(e2ee), recoveryWrappedKey: e2ee.recovery_wrapped_key } : null
  });
}
