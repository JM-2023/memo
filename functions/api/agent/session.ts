import { requireAccess, utcDay } from "../_utils/access";
import { json, nowIso } from "../_utils/response";
import type { AppContext } from "../_utils/types";

/**
 * What this access key is: its sealed bundle (rules, name and keys, which
 * only the key's own secret opens) and what is left of today's writes.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  const used = access.writes_day === utcDay(nowIso()) ? access.writes_count : 0;
  return json({
    id: access.id,
    bundle: access.bundle,
    rev: access.rev,
    expiresAt: access.expires_at,
    writesLeft: access.daily_writes === null ? null : Math.max(0, access.daily_writes - used)
  });
}
