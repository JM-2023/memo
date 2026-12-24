import { isPasscodeRecord } from "../../../src/lib/sealed";
import { changePasscodeAtomically, createSessionCookie, requireAuth, verifiedSession, verifyProof } from "../_utils/auth";
import { getOrCreateCacheKey } from "../_utils/crypto";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface ChangeBody {
  currentProof?: unknown;
  /** kdf, proof and wrappedKey made from the new passcode. */
  next?: unknown;
}

/**
 * A new passcode seals the same notebook key again: no memo is re-encrypted.
 * The format of the passcode is the client's to check; the server never sees it.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireAuth(context);
  if (denied) return denied;

  const body = await readJson<ChangeBody>(context.request, 20_000).catch(() => null);
  if (!body || !isPasscodeRecord(body.next)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }

  try {
    // requireAuth already read the canonical row in this request; the
    // conditional UPDATE below still rejects it if it went stale since.
    const state = verifiedSession(context)?.state;
    if (!state || !(await verifyProof(body.currentProof, state.passwordHash))) {
      return apiError(401, "WRONG_CURRENT_PASSCODE", "Wrong current passcode");
    }
    const changed = await changePasscodeAtomically(context.env, state, body.next);
    if (!changed) {
      return apiError(409, "WRONG_CURRENT_PASSCODE", "The passcode changed before this request completed. Try again.");
    }
    // The conditional update signs every other device out; this request gets a
    // cookie carrying the exact generation returned by that same statement,
    // and the new key to lock its own copy of the notebook key with.
    return json(
      { ok: true, cacheKey: await getOrCreateCacheKey(context.env) },
      { headers: { "Set-Cookie": await createSessionCookie(context.env, changed.sessionGeneration) } }
    );
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The passcode could not be changed.");
  }
}
