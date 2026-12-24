// The unlocked notebook on this device: the keys that open it, in memory
// while someone is signed in, and one copy at rest so a reload does not ask
// for the passcode again.
//
// That copy is locked with a key the server holds and hands out only to a
// signed-in session (`cacheKey` in its answers). The server alone opens
// nothing (it never sees the copy), and signing out, or changing the passcode
// on any device, ends the pair.
//
// Beside it lies the copy that opens without a server (offlineUnlock.ts): the
// same key, sealed under the passcode. The two are written and deleted in one
// order, and signing out removes both at once.

import { deviceWrapKey, openNotebook, unwrapNotebookKey, wrapNotebookKey, type Bytes, type NotebookKeys } from "./e2ee";
import { AuthRequiredError } from "./request";
import type { KdfParams } from "./sealed";

const DB_NAME = "memo-vault";
const STORE = "kv";
const RECORD_KEY = "notebook";
const OFFLINE_KEY = "offline";

interface DeviceRecord {
  v: 1;
  wrappedKey: string;
  sealedInbox: string;
}

/** What the server keeps to turn a passcode into the notebook key, and nothing else it keeps. */
export interface PasscodeSeal {
  kdf: KdfParams;
  wrappedKey: string;
  sealedInbox: string;
}

export interface OfflineCopy extends PasscodeSeal {
  v: 1;
  /** The server history it was sealed in; null until the session's first page names it. */
  syncEpoch: string | null;
}

export interface Vault {
  keys: NotebookKeys;
  /** The inbox's private half as the server stores it; access keys that may read everything carry it on. */
  sealedInbox: string;
}

let vault: Vault | null = null;
const lockListeners = new Set<() => void>();

/** Let browser-only stores forget their unlocked state. The demo worker has no Web Storage. */
export function onVaultLock(clear: () => void): void {
  lockListeners.add(clear);
}

/** Bumped by every lock, so an unlock still under way when it happens stays locked. */
let generation = 0;
/** Reads and writes of the device copy, in order: a sign-out's deletion never loses to an earlier write. */
let storage: Promise<unknown> = Promise.resolve();

export function openedVault(): Vault | null {
  return vault;
}

/**
 * The keys, or the way back to the passcode: a session whose notebook is not
 * open on this device (its copy was cleared, or never kept) is signed in to
 * nothing it can read.
 */
export function openVaultOrThrow(): Vault {
  if (!vault) throw new AuthRequiredError("Enter the passcode to open the notebook on this device.", 401, { reason: "locked" });
  return vault;
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Storage may be denied (private windows): the notebook then asks for the passcode on every load. */
function queued<T>(task: () => Promise<T | null>): Promise<T | null> {
  const next = storage.then(task).catch(() => null);
  storage = next;
  return next;
}

/** Open the notebook with its key, and keep a copy on this device for the session's lifetime. */
export async function openVault(notebookKey: Bytes, sealedInbox: string, deviceKey: string): Promise<void> {
  const started = generation;
  const keys = await openNotebook(notebookKey, sealedInbox);
  if (started !== generation) return;
  vault = { keys, sealedInbox };
  const record: DeviceRecord = {
    v: 1,
    wrappedKey: await wrapNotebookKey(await deviceWrapKey(deviceKey), "device", notebookKey),
    sealedInbox
  };
  if (started !== generation) return;
  await queued(() => withStore("readwrite", (store) => store.put(record, RECORD_KEY)));
}

/** Open the notebook from this device's copy; false when there is none this session's key opens. */
export async function unlockFromDevice(deviceKey: string): Promise<boolean> {
  if (vault) return true;
  const started = generation;
  const record = await queued(() => withStore<DeviceRecord | undefined>("readonly", (store) => store.get(RECORD_KEY)));
  if (record?.v !== 1) return false;
  try {
    const notebookKey = await unwrapNotebookKey(await deviceWrapKey(deviceKey), "device", record.wrappedKey);
    const keys = await openNotebook(notebookKey, record.sealedInbox);
    if (started !== generation) return false;
    vault = { keys, sealedInbox: record.sealedInbox };
    return true;
  } catch {
    return false;
  }
}

/**
 * Open the notebook with a key the passcode itself opened, without a session.
 * Nothing is written: there is no device key to lock a copy with. `prove`
 * decides whether these keys open what this device holds, and the notebook
 * stays shut when they do not or when a lock came in between.
 */
export async function openVaultOffline<T>(
  notebookKey: Bytes,
  sealedInbox: string,
  prove: (keys: NotebookKeys) => Promise<T | null>
): Promise<T | null> {
  const started = generation;
  const keys = await openNotebook(notebookKey, sealedInbox);
  const proof = await prove(keys);
  if (proof === null || started !== generation) return null;
  vault = { keys, sealedInbox };
  return proof;
}

export async function readOfflineCopy(): Promise<OfflineCopy | null> {
  return (await queued(() => withStore<OfflineCopy | undefined>("readonly", (store) => store.get(OFFLINE_KEY)))) ?? null;
}

/** Null deletes it. */
export async function writeOfflineCopy(copy: OfflineCopy | null): Promise<void> {
  await queued(() =>
    copy ? withStore("readwrite", (store) => store.put(copy, OFFLINE_KEY)) : withStore("readwrite", (store) => store.delete(OFFLINE_KEY))
  );
}

/**
 * Change or drop (null) the copy that is there. Read and written in one
 * transaction, so a sign-out in another tab is never undone by a late write.
 */
export async function reviseOfflineCopy(revise: (copy: OfflineCopy) => OfflineCopy | null): Promise<void> {
  await queued(() =>
    withStore<OfflineCopy | undefined>("readwrite", (store) => {
      const reading = store.get(OFFLINE_KEY) as IDBRequest<OfflineCopy | undefined>;
      reading.onsuccess = () => {
        if (!reading.result) return;
        const next = revise(reading.result);
        if (next === null) store.delete(OFFLINE_KEY);
        else if (next !== reading.result) store.put(next, OFFLINE_KEY);
      };
      return reading;
    })
  );
}

/** Forget the keys in memory. The copies on disk need a signed-in session, or the passcode, to open. */
export function lockVault(): void {
  generation += 1;
  vault = null;
  for (const clear of lockListeners) clear();
}

/** Sign-out: forget the keys and delete this device's copies. */
export async function forgetVault(): Promise<void> {
  lockVault();
  await queued(() => withStore("readwrite", (store) => store.clear()));
}
