// Opening the notebook without the server.
//
// Online, this device's copy of the notebook key is locked with a key only a
// signed-in session is given (vault.ts). Offline nobody can give it, so a
// second copy lies beside it: the one the server keeps for signing in, the
// notebook key sealed under the passcode, with the settings that turn the
// passcode into its key. It arrives when a passcode has just been proven, it
// goes when the notebook key and the snapshot go, and with it the passcode
// opens the sealed snapshot that is already here. No proof and no hash of the
// passcode is kept; whether one is right shows only in the key it opens.
//
// The price is in docs/security.md: whoever takes the disk can guess
// passcodes against this copy, as they could against a copied database.

import { adoptCacheKey, derivedKeyIdentity, forgetCacheKey, hasSealedSnapshot, openSnapshot, readSealedSnapshot, type Snapshot } from "./cache";
import { keysFromPasscode, SealError, unwrapNotebookKey, type Bytes } from "./e2ee";
import { ApiError } from "./request";
import { isKdfParams, isSealedMeta, type KdfParams } from "./sealed";
import {
  onVaultLock,
  openedVault,
  openVaultOffline,
  readOfflineCopy,
  reviseOfflineCopy,
  writeOfflineCopy,
  type OfflineCopy,
  type PasscodeSeal
} from "./vault";

const keptListeners = new Set<() => void>();

/** Told whenever a passcode has just made the notebook openable offline: the moment the app's own files must be here too. */
export function onOfflineKept(listener: () => void): void {
  keptListeners.add(listener);
}

/** The server history this session's pages come from; unknown until the first one after an unlock. */
let sessionEpoch: string | null = null;
onVaultLock(() => {
  sessionEpoch = null;
});

function isUsable(copy: OfflineCopy | null): copy is OfflineCopy & { syncEpoch: string } {
  return (
    copy?.v === 1 && isKdfParams(copy.kdf) && isSealedMeta(copy.wrappedKey) && isSealedMeta(copy.sealedInbox) && typeof copy.syncEpoch === "string"
  );
}

function sameKdf(a: KdfParams, b: KdfParams): boolean {
  return a.alg === b.alg && a.salt === b.salt && a.m === b.m && a.t === b.t && a.p === b.p;
}

/**
 * Keep what lets the passcode just proven open the notebook offline. Call it
 * with the vault open; it takes the place of whatever an earlier passcode left.
 */
export async function rememberForOffline({ kdf, wrappedKey, sealedInbox }: PasscodeSeal): Promise<void> {
  // A logout that overtook the sign-in has already cleared this device.
  if (!openedVault()) return;
  await writeOfflineCopy({ v: 1, kdf, wrappedKey, sealedInbox, syncEpoch: sessionEpoch });
  for (const listener of keptListeners) listener();
}

/** Drop the offline copy alone; the signed-in session and the snapshot stay. */
export function forgetOffline(): Promise<void> {
  return writeOfflineCopy(null);
}

/**
 * Tie the copy to the server history its session reads from. A page from
 * another history means the database was replaced, and with it possibly the
 * passcode: a copy from the old one is dropped.
 */
export async function bindOfflineToHistory(syncEpoch: string): Promise<void> {
  if (!syncEpoch || sessionEpoch === syncEpoch) return;
  sessionEpoch = syncEpoch;
  await reviseOfflineCopy((copy) => {
    if (copy.syncEpoch === syncEpoch) return copy;
    return copy.syncEpoch === null ? { ...copy, syncEpoch } : null;
  });
}

/**
 * Every passcode has its own salt, and the server names the current one to
 * anybody. So a device whose session merely ran out still learns here that
 * the passcode was changed, and stops opening for the old one.
 */
export async function dropOutdatedOffline(status: { mode?: string; kdf?: KdfParams | null }): Promise<void> {
  const { mode, kdf } = status;
  if (mode === undefined) return;
  await reviseOfflineCopy((copy) => (mode === "active" && isKdfParams(kdf) && sameKdf(copy.kdf, kdf) ? copy : null));
}

/** Whether this device holds a notebook the passcode can open without the server. */
export async function offlineUnlockAvailable(): Promise<boolean> {
  return isUsable(await readOfflineCopy()) && (await hasSealedSnapshot());
}

/** No answer from the server, as opposed to an answer that was an error: the case to offer the offline copy in. */
export function isUnreachable(cause: unknown): boolean {
  if (cause instanceof ApiError) return cause.code === "NETWORK_ERROR" || cause.code === "REQUEST_TIMEOUT";
  return cause instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false);
}

export interface OfflineNotebook {
  snapshot: Snapshot;
}

/**
 * Open the snapshot on this device with the passcode alone; asks the server
 * nothing. Afterwards the vault and the snapshot key are open as after a
 * sign-in, and the first request that gets through decides whether there is
 * still a session behind them.
 *
 * "unavailable": there is no copy, no snapshot, or they do not belong
 * together. The snapshot is sealed under a key derived from the notebook key,
 * so another notebook's never opens, and one from another server history is
 * refused by the name sealed inside it.
 */
export async function unlockOffline(passcode: string): Promise<OfflineNotebook | "wrong-passcode" | "unavailable"> {
  const copy = await readOfflineCopy();
  if (!isUsable(copy)) return "unavailable";
  const { wrap } = await keysFromPasscode(passcode, copy.kdf);
  let notebookKey: Bytes;
  try {
    notebookKey = await unwrapNotebookKey(wrap, "passcode", copy.wrappedKey);
  } catch (cause) {
    if (cause instanceof SealError) return "wrong-passcode";
    throw cause;
  }

  const wasOpen = openedVault() !== null;
  let adopted: object | null = null;
  const snapshot = await openVaultOffline(notebookKey, copy.sealedInbox, async (keys) => {
    // Read only now: a logout in another tab has deleted it by the time it matters.
    const sealed = await readSealedSnapshot();
    if (!sealed) return null;
    adoptCacheKey(keys.cacheKey);
    adopted = derivedKeyIdentity();
    const opened = await openSnapshot(sealed);
    return opened?.syncEpoch === copy.syncEpoch ? opened : null;
  }).catch((cause: unknown) => {
    if (cause instanceof SealError) return null;
    throw cause;
  });
  if (snapshot) {
    sessionEpoch = snapshot.syncEpoch;
    return { snapshot };
  }
  // Take back the key adopted for the attempt, unless a session opened the
  // notebook meanwhile and is using it.
  if (!wasOpen && !openedVault() && derivedKeyIdentity() === adopted) forgetCacheKey();
  return "unavailable";
}
