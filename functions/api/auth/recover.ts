import { isPasscodeRecord } from "../../../src/lib/sealed";
import { changePasscodeAtomically, configuredAuthState, createSessionCookie, serverMisconfigured, verifyProof } from "../_utils/auth";
import { getOrCreateCacheKey } from "../_utils/crypto";
import { readE2ee } from "../_utils/e2ee";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface RecoverBody {
  recoveryProof?: unknown;
  /** Present on the second call: the new passcode's kdf, proof and wrappedKey. */
  next?: unknown;
}

/**
 * Forgotten passcode, in two steps. With only a proof of the recovery code,
 * hand back the notebook key's recovery copy, which that code opens. With a
 * new passcode as well, replace the old one and sign this device in; like
 * any passcode change that signs every other device out.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  if (!context.env.SESSION_SECRET) return serverMisconfigured();

  const body = await readJson<RecoverBody>(context.request, 20_000).catch(() => null);
  if (!body || (body.next !== undefined && !isPasscodeRecord(body.next))) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  try {
    const state = await configuredAuthState(context.env);
    const e2ee = state ? await readE2ee(context.env) : null;
    if (!state || e2ee?.status !== "active" || !(await verifyProof(body.recoveryProof, e2ee.recovery_hash))) {
      return apiError(401, "RECOVERY_CODE_WRONG", "This recovery code does not open the notebook.");
    }
    if (body.next === undefined) {
      return json({ ok: true, recoveryWrappedKey: e2ee.recovery_wrapped_key, sealedInbox: e2ee.sealed_inbox });
    }
    const changed = await changePasscodeAtomically(context.env, state, body.next);
    if (!changed) {
      return apiError(409, "RECOVERY_CODE_WRONG", "The passcode changed before this request completed. Try again.");
    }
    return json(
      { ok: true, cacheKey: await getOrCreateCacheKey(context.env) },
      { headers: { "Set-Cookie": await createSessionCookie(context.env, changed.sessionGeneration) } }
    );
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The passcode could not be reset.");
  }
}
