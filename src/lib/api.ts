// The app's calls to its API. Everything that leaves here is sealed and
// everything that comes back is opened, with the keys of the unlocked vault
// (vault.ts), so the rest of the app deals in plain memos and the network
// never sees one.

import {
  keysFromPasscode,
  keysFromRecoveryCode,
  memoKeyOf,
  newNotebookSetup,
  newRecoveryCode,
  passcodeRecord,
  recoveryRecord,
  sealMemoText,
  unwrapNotebookKey,
  type UnlockKeys
} from "./e2ee";
import { MAX_CONTENT_CHARS, memoBodyIssue } from "./memoRules";
import { connectedNotebook } from "./notebook";
import { bindOfflineToHistory, dropOutdatedOffline, rememberForOffline } from "./offlineUnlock";
import { ApiError, AuthRequiredError, request, type RequestOptions } from "./request";
import type { KdfParams, PasscodeRecord } from "./sealed";
import type { PurgedMemo } from "./syncState";
import { tagMemos, type MemoBatchFailure } from "./tagOps";
import type { Memo, NewImagePayload, TagMeta } from "./types";
import { openVault, openVaultOrThrow, openedVault, unlockFromDevice } from "./vault";
import { openMemo, openMemos, openTags, sealImages, type WireMemo, type WireTag } from "./wire";

export {
  API_REQUEST_TIMEOUT_MS,
  API_UPLOAD_TIMEOUT_MAX_MS,
  ApiError,
  AuthRequiredError,
  isSessionRevoked,
  lastAuthLossWasRevocation,
  requestTimeoutMs,
  type ApiErrorParams,
  type RequestOptions
} from "./request";
export {
  exportData,
  importDataInChunks,
  isTransientImportFailure,
  type BackupImage,
  type BackupItem,
  type BackupMemo,
  type BackupPayload,
  type BackupTag,
  type ExportProgress,
  type ImportProgress,
  type ImportTotals,
  type UnrestorableMemos
} from "./backup";
export { MEMO_TAG_BATCH_CHUNK, pinTag, removeTag, renameTag, type MemoBatchFailure, type ProgressListener, type TagMutationResponse } from "./tagOps";

// ---- Signing in ----------------------------------------------------------------

/**
 * Where the notebook stands: no passcode yet, readable by the server (before
 * the upgrade to end-to-end encryption, or part-way through it), or sealed.
 */
export type NotebookMode = "setup" | "legacy" | "migrating" | "active";

export interface AuthStatus {
  needsSetup: boolean;
  setupAllowed?: boolean;
  mode?: NotebookMode;
  /** How the passcode becomes a key; only once the notebook has its own keys. */
  kdf?: KdfParams | null;
}

/** The notebook key as the server keeps it, and the key to this device's copy. */
interface SealedNotebook {
  wrappedKey: string;
  sealedInbox: string;
  cacheKey: string;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const status = await request<AuthStatus>("/api/auth/status");
  void dropOutdatedOffline(status);
  return status;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return request(path, { method: "POST", body: JSON.stringify(body) });
}

/** Which passcode was typed: the notebook's, or the one from before its upgrade began. */
export type PasscodeKind = "notebook" | "previous";

/**
 * Sign in. The passcode is turned into two keys here: one proves to the
 * server that it was right, the other opens the notebook and stays. Only the
 * passcode of a notebook that was not end-to-end encrypted is still sent for
 * the server to compare; once an upgrade has begun, only one the owner says
 * is that old one.
 */
export async function login(passcode: string, kind: PasscodeKind = "notebook"): Promise<{ mode: NotebookMode }> {
  const { mode, kdf } = await getAuthStatus();
  if ((mode === "legacy" && kdf === null) || (mode === "migrating" && kdf && kind === "previous")) {
    return post("/api/auth/login", { password: passcode });
  }
  // Missing or inconsistent status must never downgrade a proof to a passcode.
  if (!kdf || (mode !== "active" && mode !== "migrating")) {
    throw new ApiError("CLIENT_OUTDATED", 409, "Reload the page to sign in.");
  }
  const unlock = await keysFromPasscode(passcode, kdf);
  const sealed = await post<SealedNotebook & { mode: NotebookMode }>("/api/auth/login-proof", { proof: unlock.proof });
  if (sealed.mode === "migrating") return { mode: sealed.mode };
  await openVault(await unwrapNotebookKey(unlock.wrap, "passcode", sealed.wrappedKey), sealed.sealedInbox, sealed.cacheKey);
  await rememberForOffline({ kdf, wrappedKey: sealed.wrappedKey, sealedInbox: sealed.sealedInbox });
  return { mode: sealed.mode };
}

/** Make a new notebook's keys here, and hand the server only the sealed half. */
export async function setupPassword(passcode: string, recoveryCode: string): Promise<void> {
  const { notebookKey, setup } = await newNotebookSetup(passcode, recoveryCode);
  const { cacheKey } = await post<{ cacheKey: string }>("/api/auth/setup", setup);
  await openVault(notebookKey, setup.sealedInbox, cacheKey);
  await rememberForOffline(setup);
}

interface CheckedPasscode {
  unlock: UnlockKeys;
  wrappedKey: string;
}

async function checkPasscode(passcode: string): Promise<CheckedPasscode> {
  const { kdf } = await getAuthStatus();
  if (!kdf) throw new AuthRequiredError();
  const unlock = await keysFromPasscode(passcode, kdf);
  const { wrappedKey } = await post<{ wrappedKey: string }>("/api/auth/verify", { proof: unlock.proof });
  // A device that signed in before there was an offline copy gets one here,
  // without having to sign out first.
  const open = openedVault();
  if (open) await rememberForOffline({ kdf, wrappedKey, sealedInbox: open.sealedInbox });
  return { unlock, wrappedKey };
}

/** Check the current passcode of a signed-in session; changes nothing on the server. */
export async function verifyPasscode(passcode: string): Promise<{ ok: boolean }> {
  await checkPasscode(passcode);
  return { ok: true };
}

/** Wrap the same notebook key with a new passcode; nothing in the notebook is encrypted again. */
export async function changePassword(current: string, next: string): Promise<{ ok: boolean }> {
  const { unlock, wrappedKey } = await checkPasscode(current);
  const { sealedInbox } = openVaultOrThrow();
  const notebookKey = await unwrapNotebookKey(unlock.wrap, "passcode", wrappedKey);
  const record: PasscodeRecord = await passcodeRecord(next, notebookKey);
  const { cacheKey } = await post<{ cacheKey: string }>("/api/auth/change-password", { currentProof: unlock.proof, next: record });
  // The key to this device's copy was replaced along with the passcode, and
  // the copy for opening offline has to answer to the new one.
  await openVault(notebookKey, sealedInbox, cacheKey);
  await rememberForOffline({ kdf: record.kdf, wrappedKey: record.wrappedKey, sealedInbox });
  return { ok: true };
}

/**
 * Forgotten passcode: the recovery code opens the notebook key, and a new
 * passcode seals it. Without one, only checks the code.
 */
export async function recoverNotebook(recoveryCode: string, next?: string): Promise<void> {
  const unlock = await keysFromRecoveryCode(recoveryCode);
  const sealed = await post<{ recoveryWrappedKey: string; sealedInbox: string }>("/api/auth/recover", { recoveryProof: unlock.proof });
  if (next === undefined) return;
  const notebookKey = await unwrapNotebookKey(unlock.wrap, "recovery", sealed.recoveryWrappedKey);
  const record = await passcodeRecord(next, notebookKey);
  const { cacheKey } = await post<{ cacheKey: string }>("/api/auth/recover", { recoveryProof: unlock.proof, next: record });
  await openVault(notebookKey, sealed.sealedInbox, cacheKey);
  await rememberForOffline({ kdf: record.kdf, wrappedKey: record.wrappedKey, sealedInbox: sealed.sealedInbox });
}

export interface NewRecoveryCode {
  code: string;
  /** Put it in the old one's place. Until then the old one works; repeating it changes nothing more. */
  activate: () => Promise<void>;
}

/** A recovery code to replace the one in use, once it has been saved. It is kept nowhere else. */
export async function prepareRecoveryCode(passcode: string): Promise<NewRecoveryCode> {
  const { unlock, wrappedKey } = await checkPasscode(passcode);
  const code = newRecoveryCode();
  const record = await recoveryRecord(code, await unwrapNotebookKey(unlock.wrap, "passcode", wrappedKey));
  return {
    code,
    activate: async () => {
      await post("/api/auth/recovery-code", { currentProof: unlock.proof, ...record });
    }
  };
}

export function logout(): Promise<{ ok: boolean }> {
  return post("/api/auth/logout", {});
}

// ---- Loading and sync -------------------------------------------------------------

export interface BootstrapResponse {
  memos: Memo[];
  tags: TagMeta[];
  cursor: number;
  syncEpoch: string;
  cacheKey?: string;
  serverTime: string;
  hasMore?: boolean;
  /** Opaque keyset cursor for the next page (newest memo first). */
  nextAfter?: string | null;
  /** First page only: every memo at the frozen cursor, for load progress. */
  total?: number;
}

type Sealed<T extends { memos: Memo[]; tags: TagMeta[] }> = Omit<T, "memos" | "tags"> & { memos: WireMemo[]; tags: WireTag[] };

/**
 * Open a page of memos and tags. The first page of a session carries the key
 * to this device's copy of the notebook key; what goes on to the app instead
 * is the notebook's own key for data at rest here (cache.ts), which the
 * server never had.
 */
async function openPage<T extends { memos: Memo[]; tags: TagMeta[]; cacheKey?: string; syncEpoch: string }>(page: Sealed<T>): Promise<T> {
  if (!openedVault() && page.cacheKey) await unlockFromDevice(page.cacheKey);
  const { keys } = openVaultOrThrow();
  void bindOfflineToHistory(page.syncEpoch);
  const [memos, tags] = await Promise.all([openMemos(keys, page.memos), openTags(keys, page.tags)]);
  return { ...page, memos, tags, cacheKey: page.cacheKey ? keys.cacheKey : undefined } as unknown as T;
}

/**
 * One cold-start page. The server sizes pages by row count and content size;
 * a continuation passes the previous page's nextAfter and the frozen cursor.
 */
export async function bootstrap(after?: string | null, snapshot?: number): Promise<BootstrapResponse> {
  const params = new URLSearchParams();
  if (after !== undefined && after !== null) params.set("after", after);
  if (snapshot !== undefined) params.set("snapshot", String(snapshot));
  const query = params.size > 0 ? `?${params}` : "";
  return openPage<BootstrapResponse>(await request(`/api/bootstrap${query}`));
}

/** Everything changed after `cursor`: memos, hard-deleted ids, tag meta. */
export interface SyncResponse {
  memos: Memo[];
  purged: PurgedMemo[];
  tags: TagMeta[];
  cursor: number;
  syncEpoch: string;
  hasMore?: boolean;
  cacheKey?: string;
  serverTime: string;
}

export interface SyncRequestOptions extends Pick<RequestInit, "signal"> {
  /** Request the authenticated IndexedDB key during warm startup only. */
  includeCacheKey?: boolean;
}

export async function syncSince(cursor: number, options?: SyncRequestOptions): Promise<SyncResponse> {
  const params = new URLSearchParams({ since: String(cursor) });
  if (options?.includeCacheKey) params.set("cacheKey", "1");
  return openPage<SyncResponse>(await request(`/api/sync?${params}`, { signal: options?.signal }));
}

// ---- Memos ---------------------------------------------------------------------------

/** The memo limits are checked here: the server only sees ciphertext. */
function checkBody(content: string, imageCount: number): void {
  const issue = memoBodyIssue(content, imageCount);
  if (issue === "MEMO_CONTENT_TOO_LONG") {
    throw new ApiError(issue, 400, `A memo can contain up to ${MAX_CONTENT_CHARS} characters.`, { max: MAX_CONTENT_CHARS });
  }
  if (issue) throw new ApiError(issue, 400, "A memo must contain text or at least one image.");
}

/** Send a memo change, and open what comes back: the memo, or the newer one it lost to. */
async function mutate<T extends { memo?: Memo }>(path: string, init: RequestInit, options?: RequestOptions): Promise<T> {
  try {
    const answer = await request<Omit<T, "memo"> & { memo?: WireMemo }>(path, init, options);
    if (!answer.memo) return answer as unknown as T;
    return { ...answer, memo: await openMemo(openVaultOrThrow().keys, answer.memo) } as unknown as T;
  } catch (cause) {
    const vault = openedVault();
    if (!(cause instanceof ApiError) || !cause.sealedCurrent || !vault) throw cause;
    const current = await openMemo(vault.keys, cause.sealedCurrent as WireMemo);
    throw new ApiError(cause.code, cause.status, cause.message, cause.params, current);
  }
}

export async function createMemo(
  id: string,
  content: string,
  images: NewImagePayload[],
  options?: RequestOptions
): Promise<{ memo: Memo; idempotent?: boolean }> {
  checkBody(content, images.length);
  const key = await memoKeyOf(openVaultOrThrow().keys, id);
  const [sealed, sealedImages] = await Promise.all([sealMemoText(key, id, content), sealImages(key, images)]);
  return mutate("/api/memos", { method: "POST", body: JSON.stringify({ id, content: sealed, images: sealedImages }) }, options);
}

export interface MemoPatch {
  id: string;
  pinnedAt: string | null;
  seq: number;
}

export interface MemoMutationResponse {
  memo?: Memo;
  memoPatch?: MemoPatch;
}

export async function updateMemo(
  id: string,
  changes: { expectedSeq: number; content?: string; addImages?: NewImagePayload[]; removeImageIds?: string[]; pinned?: boolean },
  options?: RequestOptions
): Promise<MemoMutationResponse> {
  const { addImages = [], removeImageIds = [], pinned, expectedSeq } = changes;
  const known = connectedNotebook()?.memo(id);
  const body: Record<string, unknown> = { removeImageIds: changes.removeImageIds, pinned, expectedSeq };
  if (changes.content !== undefined || addImages.length > 0 || removeImageIds.length > 0) {
    if (known?.unreadable) throw new ApiError("MEMO_UNREADABLE", 409, "This memo could not be decrypted, so it cannot be edited.");
    const content = changes.content ?? known?.content;
    if (content !== undefined) {
      const kept = known?.images.filter((image) => !removeImageIds.includes(image.id)).length ?? 0;
      checkBody(content, kept + addImages.length);
    }
    // Saving the text as it was is not an edit; only this side can tell.
    const contentChanged = changes.content !== undefined && !(known?.seq === expectedSeq && known.content === changes.content);
    if (contentChanged || addImages.length > 0) {
      const key = await memoKeyOf(openVaultOrThrow().keys, id, known?.sealedKey);
      body.sealedKey = known?.sealedKey ?? null;
      if (contentChanged) body.content = await sealMemoText(key, id, changes.content as string);
      if (addImages.length > 0) body.addImages = await sealImages(key, addImages);
    }
  }
  return mutate(`/api/memos/${id}`, { method: "PUT", body: JSON.stringify(body) }, options);
}

/** Move a memo to the recycle bin (attachments kept for restore). */
export function trashMemo(id: string, expectedSeq: number): Promise<{ ok: boolean; memo: Memo }> {
  return mutate(`/api/memos/${id}?expectedSeq=${encodeURIComponent(expectedSeq)}`, { method: "DELETE" });
}

export function restoreMemo(id: string, expectedSeq: number): Promise<{ memo: Memo }> {
  return mutate(`/api/memos/${id}`, { method: "PUT", body: JSON.stringify({ restore: true, expectedSeq }) });
}

/** Hard delete a single memo — row and images are gone for good. */
export function purgeMemo(id: string, expectedSeq: number): Promise<{ ok: boolean; memo?: undefined; purged: PurgedMemo[] }> {
  return mutate(`/api/memos/${id}?permanent=1&expectedSeq=${encodeURIComponent(expectedSeq)}`, { method: "DELETE" });
}

export type MemoBatchOp = "trash" | "restore" | "purge" | "tag";

/** One select-mode action's outcome, merged across its requests. */
export interface MemoBatchResult {
  /** trash / restore: apply over the caller's copy at the version it sent. */
  patches: { id: string; deletedAt: string | null; seq: number }[];
  /** tag: memos that now carry the tag and differ from the caller's copy. */
  memos: Memo[];
  purged: PurgedMemo[];
  /** tag: already carried it at the caller's version. */
  unchanged: string[];
  failed: MemoBatchFailure[];
}

// Server ceiling (functions/api/memos/batch.ts): these ops are a fixed few
// statements per request.
const MEMO_BATCH_CHUNK = 200;

/**
 * Apply one action to many memos through POST /api/memos/batch, a chunk per
 * request, reporting how many items have been settled. A failed request
 * (network, timeout, server) marks its chunk and every later one as failed
 * with that error, keeping what earlier chunks committed; a lost session
 * still throws so the caller can drop to login.
 */
export async function batchMemos(
  op: MemoBatchOp,
  memos: readonly Memo[],
  options: { tag?: string; onProgress?: (settled: number) => void } = {}
): Promise<MemoBatchResult> {
  const total: MemoBatchResult = { patches: [], memos: [], purged: [], unchanged: [], failed: [] };
  if (op === "tag") {
    const { memos: tagged, unchanged, failed } = await tagMemos(memos, options.tag ?? "", options.onProgress);
    return { ...total, memos: tagged, unchanged, failed };
  }
  const items = memos.map((memo) => ({ id: memo.id, expectedSeq: memo.seq }));
  for (let start = 0; start < items.length; start += MEMO_BATCH_CHUNK) {
    const chunk = items.slice(start, start + MEMO_BATCH_CHUNK);
    try {
      const page = await post<Pick<MemoBatchResult, "patches" | "purged" | "failed">>("/api/memos/batch", { op, items: chunk });
      total.patches.push(...page.patches);
      total.purged.push(...page.purged);
      total.failed.push(...page.failed);
    } catch (cause) {
      if (cause instanceof AuthRequiredError) throw cause;
      const code = cause instanceof ApiError ? cause.code : "REQUEST_FAILED";
      const params = cause instanceof ApiError ? cause.params : undefined;
      total.failed.push(...items.slice(start).map((item) => ({ id: item.id, code, params })));
      options.onProgress?.(items.length);
      return total;
    }
    options.onProgress?.(Math.min(items.length, start + MEMO_BATCH_CHUNK));
  }
  return total;
}

/** Hard delete every memo in the recycle bin. */
export function emptyTrash(): Promise<{ ok: boolean; purged: PurgedMemo[] }> {
  return request("/api/trash", { method: "DELETE" });
}

/** One side of the notebook — outside Trash, or in it — as D1 stores it. */
export interface StorageShare {
  memos: number;
  /** Memo text as stored: UTF-8 bytes, ciphertext for sealed rows. */
  textBytes: number;
  images: number;
  /** Attachments as stored: base64 original plus base64 preview. */
  imageBytes: number;
}

export interface StorageReport {
  measuredAt: string;
  database: {
    /** The whole D1 file as the runtime reports it; null when it does not. */
    bytes: number | null;
    limitBytes: number;
  };
  notes: StorageShare;
  trash: StorageShare;
  images: { id: string; memoId: string; bytes: number }[];
  trashMemos: { id: string; bytes: number }[];
}

/** What the notebook costs in D1, for the Storage view. */
export function getStorageReport(): Promise<StorageReport> {
  return request("/api/storage");
}
