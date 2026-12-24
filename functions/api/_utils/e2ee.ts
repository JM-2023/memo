// The server's record of the notebook's keys: which stage encryption is at,
// and the sealed copies a device opens with the passcode or recovery code.
// Nothing here can open anything; see src/lib/e2ee.ts for the other half.

import { apiError } from "./response";
import { isKdfParams, SEALED_FORMAT, type KdfParams, type NotebookSetup } from "../../../src/lib/sealed";
import type { AppEnv } from "./types";

/**
 * - `setup`: no passcode yet (only a loopback server may create one in the app)
 * - `legacy`: a passcode, and a notebook this server can still read
 * - `migrating`: devices are sealing that notebook; the old passcode signs in
 * - `active`: end-to-end encrypted
 */
export type NotebookMode = "setup" | "legacy" | "migrating" | "active";

export interface E2eeRow {
  status: "migrating" | "active";
  kdf_json: string;
  wrapped_key: string;
  auth_hash: string;
  recovery_hash: string;
  recovery_wrapped_key: string;
  inbox_public: string;
  sealed_inbox: string;
}

/** For a caller that batches the read with its own lookups. */
export function e2eeLookup(db: Pick<D1Database, "prepare">): D1PreparedStatement {
  return db.prepare(
    `SELECT status, kdf_json, wrapped_key, auth_hash, recovery_hash, recovery_wrapped_key, inbox_public, sealed_inbox
     FROM e2ee_state WHERE id = 1`
  );
}

export async function readE2ee(env: AppEnv): Promise<E2eeRow | null> {
  return e2eeLookup(env.DB.withSession("first-primary")).first<E2eeRow>();
}

export function kdfOf(row: E2eeRow): KdfParams {
  const kdf = JSON.parse(row.kdf_json) as unknown;
  if (!isKdfParams(kdf)) throw new Error("The stored key-derivation settings are invalid");
  return kdf;
}

/** What an unlocked session needs to open the notebook with a passcode. */
export function sealedNotebook(row: E2eeRow): { wrappedKey: string; sealedInbox: string } {
  return { wrappedKey: row.wrapped_key, sealedInbox: row.sealed_inbox };
}

export interface HashedSetup extends NotebookSetup {
  authHash: string;
  recoveryHash: string;
}

const SETUP_COLUMNS =
  "id, status, kdf_json, wrapped_key, auth_hash, recovery_hash, recovery_wrapped_key, inbox_public, sealed_inbox, created_at, updated_at";

/** The state row's INSERT, guarded by a predicate the caller's transaction decides. */
export function insertE2ee(
  db: Pick<D1Database, "prepare">,
  status: E2eeRow["status"],
  setup: HashedSetup,
  now: string,
  predicateSql: string,
  bindings: unknown[] = []
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT OR REPLACE INTO e2ee_state (${SETUP_COLUMNS})
       SELECT 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${predicateSql}
       RETURNING status`
    )
    .bind(
      status,
      JSON.stringify(setup.kdf),
      setup.wrappedKey,
      setup.authHash,
      setup.recoveryHash,
      setup.recoveryWrappedKey,
      setup.inboxPublic,
      setup.sealedInbox,
      now,
      now,
      ...bindings
    );
}

/**
 * Two devices can both begin the upgrade while nothing is sealed yet, and the
 * later one's keys stay. What the earlier one goes on sealing would then be
 * lost to everyone, so every step names the keys it seals with, by the inbox
 * made along with them, and counts only while they are still the notebook's.
 */
export const RUN_IS_CURRENT_SQL = "EXISTS (SELECT 1 FROM e2ee_state WHERE id = 1 AND status = 'migrating' AND sealed_inbox = ?)";

/** Why this step of an upgrade can't be taken, or null. */
export function refuseUpgradeStep(e2ee: E2eeRow | null | undefined, inbox: unknown): Response | null {
  if (e2ee?.status !== "migrating") return apiError(409, "E2EE_NOT_FINISHED", "No upgrade is running.");
  if (typeof inbox !== "string" || inbox !== e2ee.sealed_inbox) {
    return apiError(409, "E2EE_REPLACED", "Another device began the upgrade again, with other keys.");
  }
  return null;
}

export const LEGACY_MEMO_SQL = `content_format <> '${SEALED_FORMAT}'`;
export const LEGACY_IMAGE_SQL = `format <> '${SEALED_FORMAT}'`;
/** True once nothing readable is left. Images whose memo is gone count too: they are bytes at rest like any other. */
export const NOTHING_LEGACY_SQL = `NOT EXISTS (SELECT 1 FROM memos WHERE ${LEGACY_MEMO_SQL})
  AND NOT EXISTS (SELECT 1 FROM memo_images WHERE ${LEGACY_IMAGE_SQL})`;
/** True while no device has sealed anything, so the keys may still be replaced. */
export const NOTHING_SEALED_SQL = `NOT EXISTS (SELECT 1 FROM memos WHERE content_format = '${SEALED_FORMAT}')
  AND NOT EXISTS (SELECT 1 FROM memo_images WHERE format = '${SEALED_FORMAT}')`;
