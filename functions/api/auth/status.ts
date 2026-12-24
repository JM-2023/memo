import { configuredAuthState } from "../_utils/auth";
import { kdfOf, readE2ee, type NotebookMode } from "../_utils/e2ee";
import { json } from "../_utils/response";
import type { AppContext } from "../_utils/types";
import { allowsInAppSetup } from "./setup";

/**
 * What a device needs before it can sign in: which stage encryption is at
 * and, once it is active, how to turn the passcode into keys. The salt and
 * the cost settings are not secret.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const configured = Boolean(await configuredAuthState(context.env));
  const e2ee = configured ? await readE2ee(context.env) : null;
  const mode: NotebookMode = !configured ? "setup" : (e2ee?.status ?? "legacy");
  return json({
    needsSetup: !configured,
    // Public hosts cannot create the first passcode in the app; telling the
    // client up front lets it explain the deploy step instead of offering a
    // form whose submit can only fail. Hostname rules are not secret.
    setupAllowed: allowsInAppSetup(context.request),
    mode,
    kdf: e2ee?.status === "active" ? kdfOf(e2ee) : null
  });
}
