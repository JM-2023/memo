import { isNotebookSetup } from "../../../src/lib/sealed";
import { hashProof, requireSession, verifiedSession, verifyPassword } from "../_utils/auth";
import { insertE2ee, NOTHING_SEALED_SQL } from "../_utils/e2ee";
import { apiError, json, nowIso, readJson, requireSameOrigin } from "../_utils/response";
import type { AppContext } from "../_utils/types";

interface BeginBody {
  /** The current passcode: a session left open must not be able to choose the notebook's keys. */
  password?: unknown;
  setup?: unknown;
}

/**
 * Start the upgrade of a notebook this server can still read. The device has
 * made the notebook key; its sealed copies are stored here, and from now on
 * no data endpoint answers until every memo and image is sealed with it.
 * Starting over with other keys is allowed only while nothing is sealed yet.
 */
export async function onRequestPost(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireSession(context);
  if (denied) return denied;

  const session = verifiedSession(context);
  if (session?.e2ee?.status === "active") {
    return apiError(409, "E2EE_ALREADY_ACTIVE", "The notebook is already end-to-end encrypted.");
  }
  const body = await readJson<BeginBody>(context.request, 20_000).catch(() => null);
  if (!body || !isNotebookSetup(body.setup)) {
    return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  }
  if (!session || !(await verifyPassword(String(body.password ?? ""), session.state.passwordHash))) {
    return apiError(401, "WRONG_CURRENT_PASSCODE", "Wrong current passcode");
  }

  const [authHash, recoveryHash] = await Promise.all([hashProof(body.setup.proof), hashProof(body.setup.recoveryProof)]);
  const started = await insertE2ee(
    context.env.DB,
    "migrating",
    { ...body.setup, authHash, recoveryHash },
    nowIso(),
    `NOT EXISTS (SELECT 1 FROM e2ee_state WHERE status = 'active') AND ${NOTHING_SEALED_SQL}`
  ).first();
  if (!started) {
    return apiError(409, "E2EE_IN_PROGRESS", "The upgrade has already begun. Continue it with the passcode chosen then.");
  }
  return json({ ok: true });
}
