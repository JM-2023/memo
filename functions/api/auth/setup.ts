import { isNotebookSetup } from "../../../src/lib/sealed";
import { claimNotebook, configuredAuthState, createSessionCookie, hashProof, serverMisconfigured } from "../_utils/auth";
import { getOrCreateCacheKey } from "../_utils/crypto";
import { apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

/** Public hosts must be provisioned with APP_PASSWORD_HASH during deployment. */
export function allowsInAppSetup(request: Request): boolean {
  const hostname = new URL(request.url).hostname.toLowerCase();
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    hostname === "0.0.0.0"
  );
}

/**
 * First-run setup. The device has already made the notebook key and sealed
 * it with the new passcode and recovery code; only those copies arrive.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;

  // Checked up front: createSessionCookie throws without it, and an unhandled
  // throw surfaces in the UI as an unreadable generic failure.
  if (!context.env.SESSION_SECRET) {
    return serverMisconfigured();
  }

  try {
    if (await configuredAuthState(context.env)) {
      return apiError(409, "PASSCODE_ALREADY_CONFIGURED", "Passcode already configured");
    }
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The passcode configuration could not be checked.");
  }

  if (!allowsInAppSetup(context.request)) {
    return apiError(
      503,
      "SETUP_DISABLED",
      "Public passcode setup is disabled. Configure APP_PASSWORD_HASH during deployment."
    );
  }

  const setup = await readJson<unknown>(context.request, 20_000).catch(() => null);
  if (!isNotebookSetup(setup)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }

  try {
    // Prepare every fallible artifact before claiming the one canonical row.
    // A missing session secret can therefore never leave setup half-finished.
    const [authHash, recoveryHash, cookie] = await Promise.all([
      hashProof(setup.proof),
      hashProof(setup.recoveryProof),
      createSessionCookie(context.env, 0)
    ]);
    const claimed = await claimNotebook(context.env, { ...setup, authHash, recoveryHash });
    if (!claimed) {
      return apiError(409, "PASSCODE_ALREADY_CONFIGURED", "Passcode already configured");
    }
    return json({ ok: true, cacheKey: await getOrCreateCacheKey(context.env) }, { headers: { "Set-Cookie": cookie } });
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The passcode could not be configured.");
  }
}
