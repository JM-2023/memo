import { bootstrap, syncSince, type BootstrapResponse, type SyncResponse } from "./api";
import { readSealedSnapshot, type SealedSnapshotHandle, type Snapshot } from "./cache";

/** What an app entry starts from: its first network request, already in flight, or the snapshot a passcode opened without one. */
export type BootStart =
  | { kind: "warm"; sealed: SealedSnapshotHandle; firstSync: Promise<SyncResponse> }
  | { kind: "cold"; firstPage: Promise<BootstrapResponse> }
  /** From unlockOffline (offlineUnlock.ts); the first sync that gets through checks the session. */
  | { kind: "offline"; snapshot: Snapshot };

/** Mark a speculative request as observed; whoever needs it still awaits it. */
function observed<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  return promise;
}

/**
 * Read the sealed snapshot and fire the request it calls for at once: a warm
 * sync from its cursor (which also delivers the key that opens it), or the
 * first cold bootstrap page. Without the passcode the snapshot cannot be
 * decrypted before that authenticated response, by design, so this is the
 * earliest it can render.
 */
export async function startBoot(): Promise<BootStart> {
  const sealed = await readSealedSnapshot();
  if (sealed) return { kind: "warm", sealed, firstSync: observed(syncSince(sealed.cursor, { includeCacheKey: true })) };
  return { kind: "cold", firstPage: observed(bootstrap()) };
}
