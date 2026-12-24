import { isProof, isSealedMeta } from "../../../src/lib/sealed";
import { hashProof, requireAuth, verifiedSession, verifyProof } from "../_utils/auth";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface RecoveryCodeBody {
  currentProof?: unknown;
  recoveryProof?: unknown;
  recoveryWrappedKey?: unknown;
}

/** Replace the recovery code. The old one stops working with this response. */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<RecoveryCodeBody>(context.request, 20_000).catch(() => null);
  if (!body || !isProof(body.recoveryProof) || !isSealedMeta(body.recoveryWrappedKey)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const session = verifiedSession(context);
  if (!session || !(await verifyProof(body.currentProof, session.state.passwordHash))) {
    return apiError(401, "WRONG_CURRENT_PASSCODE", "Wrong current passcode");
  }
  const changed = await context.env.DB
    .prepare(
      `UPDATE e2ee_state SET recovery_hash = ?, recovery_wrapped_key = ?, updated_at = ?
       WHERE id = 1 AND EXISTS (SELECT 1 FROM auth_state WHERE id = 1 AND password_hash = ?)
       RETURNING id`
    )
    .bind(await hashProof(body.recoveryProof), body.recoveryWrappedKey, nowIso(), session.state.passwordHash)
    .first<{ id: number }>();
  if (!changed) {
    return apiError(409, "WRONG_CURRENT_PASSCODE", "The passcode changed before this request completed. Try again.");
  }
  return json({ ok: true });
}
