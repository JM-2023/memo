import { requireAuth, verifiedSession, verifyProof } from "../_utils/auth";
import { sealedNotebook } from "../_utils/e2ee";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface VerifyBody {
  proof?: unknown;
}

/**
 * Check the current passcode for a signed-in session without changing
 * anything, so Change Passcode can reject a wrong one at its first step
 * instead of after the new passcode was typed twice. The sealed notebook key
 * comes back with the answer: a device only keeps keys it cannot export, and
 * needs this copy to seal the notebook key again.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<VerifyBody>(context.request, 20_000).catch(() => null);
  if (!body) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const session = verifiedSession(context);
  if (!session?.e2ee || !(await verifyProof(body.proof, session.state.passwordHash))) {
    return apiError(401, "WRONG_CURRENT_PASSCODE", "Wrong current passcode");
  }
  return json({ ok: true, ...sealedNotebook(session.e2ee) });
}
