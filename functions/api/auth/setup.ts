import { claimInitialPassword, configuredAuthState, createSessionCookie, hashPassword, serverMisconfigured } from "../_utils/auth";
import { PASSCODE_INVALID_MESSAGE, apiError, json, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";
import { passcodeIssue } from "../../../src/lib/passcodeRules";

interface SetupBody {
  password?: string;
}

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

  const body = await readJson<SetupBody>(context.request, 20_000).catch(() => null);
  if (!body) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  const password = String(body.password ?? "");
  if (passcodeIssue(password)) {
    return apiError(400, "PASSCODE_INVALID", PASSCODE_INVALID_MESSAGE);
  }

  try {
    // Prepare every fallible artifact before claiming the one canonical row.
    // A missing session secret can therefore never leave setup half-finished.
    const [passwordHash, cookie] = await Promise.all([
      hashPassword(password),
      createSessionCookie(context.env, 0)
    ]);
    const claimed = await claimInitialPassword(context.env, passwordHash);
    if (!claimed) {
      return apiError(409, "PASSCODE_ALREADY_CONFIGURED", "Passcode already configured");
    }
    return json({ ok: true }, { headers: { "Set-Cookie": cookie } });
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The passcode could not be configured.");
  }
}
