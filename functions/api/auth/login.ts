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

// 3.0.0 and 2.x use the same URL and headers. Only accept the exact 3.0.0
// proof envelope here once encryption is active. Reject other declared sizes
// before opening the body, and stop at the first unexpected byte otherwise.
// An old page can still *send* a password. No server check can undo that.
async function compatibleProof(request: Request): Promise<LoginBody | null> {
  const prefix = '{"proof":"';
  const proofEnd = prefix.length + 43;
  const size = proofEnd + 2;
  const length = request.headers.get("content-length");
  if ((length !== null && Number(length) !== size) || !request.body) return null;
  const reader = request.body.getReader();
  let offset = 0;
  let proof = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return offset === size ? { proof } : null;
    for (const byte of value) {
      if (offset >= prefix.length && offset < proofEnd) {
        proof += String.fromCharCode(byte);
      } else if (byte !== (offset < prefix.length ? prefix.charCodeAt(offset) : '"}'.charCodeAt(offset - proofEnd))) {
        await reader.cancel();
        return null;
      }
      offset += 1;
    }
  }
}

export function onRequestPost(context: AppContext): Promise<Response> {
  return signIn(context, false);
}

export async function signIn(context: AppContext, proofOnly: boolean): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;

  // Without this, createSessionCookie's throw lands in the catch below and a
  // missing secret masquerades as 401 "Invalid login" even for the correct
  // passcode. Server misconfiguration must not look like a wrong password.
  if (!context.env.SESSION_SECRET) {
    return serverMisconfigured();
  }

  try {
    // Hash and generation come from the same row read. A concurrent passcode
    // change can only make this cookie stale; it cannot promote the verified
    // old passcode into a cookie carrying the new generation.
    const state = await configuredAuthState(context.env);
    const e2ee = state ? await readE2ee(context.env) : null;
    const compatibility = !proofOnly && e2ee?.status === "active";
    const body = compatibility
      ? await compatibleProof(context.request).catch(() => null)
      : await readJson<LoginBody>(context.request, proofOnly ? 256 : 20_000).catch(() => null);
    if (compatibility && !body) {
      return apiError(400, "CLIENT_OUTDATED", "This notebook is now end-to-end encrypted. Reload the page to sign in.");
    }
    if (!body || (proofOnly && (body.proof === undefined || body.password !== undefined))) {
      return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
    }
    if (e2ee?.status === "active") {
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
    if (proofOnly || !state || !(await verifyPassword(String(body.password ?? ""), state.passwordHash))) {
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
