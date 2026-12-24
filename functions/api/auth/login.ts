import { configuredAuthState, createSessionCookie, serverMisconfigured, verifyPassword, verifyProof } from "../_utils/auth";
import { getOrCreateCacheKey } from "../_utils/crypto";
import { readE2ee, sealedNotebook } from "../_utils/e2ee";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface LoginBody {
  /** Derived from the passcode on the device (src/lib/e2ee.ts); the passcode itself is never sent. */
  proof?: unknown;
  /** The passcode of a notebook that is not end-to-end encrypted yet. */
  password?: unknown;
}

export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;

  // Without this, createSessionCookie's throw lands in the catch below and a
  // missing secret masquerades as 401 "Invalid login" even for the correct
  // passcode. Server misconfiguration must not look like a wrong password.
  if (!context.env.SESSION_SECRET) {
    return serverMisconfigured();
  }

  const body = await readJson<LoginBody>(context.request, 20_000).catch(() => null);
  if (!body) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  try {
    // Hash and generation come from the same row read. A concurrent passcode
    // change can only make this cookie stale; it cannot promote the verified
    // old passcode into a cookie carrying the new generation.
    const state = await configuredAuthState(context.env);
    const e2ee = state ? await readE2ee(context.env) : null;
    if (e2ee?.status === "active") {
      // A page from before the upgrade: refuse without looking at what it sent.
      if (body.proof === undefined) {
        return apiError(400, "CLIENT_OUTDATED", "This notebook is now end-to-end encrypted. Reload the page to sign in.");
      }
      if (!state || !(await verifyProof(body.proof, state.passwordHash))) {
        return apiError(401, "INVALID_LOGIN", "Invalid login");
      }
      return json(
        { ok: true, mode: "active", ...sealedNotebook(e2ee), cacheKey: await getOrCreateCacheKey(context.env) },
        { headers: { "Set-Cookie": await createSessionCookie(context.env, state.sessionGeneration) } }
      );
    }
    // The upgrade has begun: the passcode chosen for it signs in already, by
    // proof, so that it need never be sent. The old one still works too.
    if (state && e2ee && body.proof !== undefined) {
      if (!(await verifyProof(body.proof, e2ee.auth_hash))) return apiError(401, "INVALID_LOGIN", "Invalid login");
      return json(
        { ok: true, mode: "migrating" },
        { headers: { "Set-Cookie": await createSessionCookie(context.env, state.sessionGeneration) } }
      );
    }
    if (!state || !(await verifyPassword(String(body.password ?? ""), state.passwordHash))) {
      return apiError(401, "INVALID_LOGIN", "Invalid login");
    }
    return json(
      { ok: true, mode: e2ee?.status ?? "legacy" },
      { headers: { "Set-Cookie": await createSessionCookie(context.env, state.sessionGeneration) } }
    );
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The login request could not be completed.");
  }
}
