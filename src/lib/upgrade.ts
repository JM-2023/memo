// The one-time upgrade of a notebook the server can still read: this device
// makes the keys, fetches each memo and image, seals it and sends it back,
// and the last step swaps the passcode over. The server refuses to finish
// while anything readable is left, and an interrupted run just carries on
// with whatever still is.

import { BackupWriter, type BackupMemo, type BackupTag, type UnrestorableMemos } from "./backup";
import {
  fromBase64,
  keysFromPasscode,
  keysFromRecoveryCode,
  memoKeyOf,
  newNotebookSetup,
  normalizeRecoveryCode,
  openNotebook,
  SealError,
  sealImage,
  sealImageMeta,
  sealMemoText,
  unwrapNotebookKey,
  type Bytes,
  type NotebookKeys
} from "./e2ee";
import { rememberForOffline } from "./offlineUnlock";
import { ApiError, request } from "./request";
import type { KdfParams } from "./sealed";
import { openVault } from "./vault";
import { sealTag } from "./wire";

interface Counts {
  memos: number;
  images: number;
}

export interface UpgradeState {
  mode: "legacy" | "migrating" | "active";
  /** Still readable by the server. */
  remaining: Counts;
  sealed: Counts;
  /** The keys chosen when the upgrade began, sealed. */
  keys: { kdf: KdfParams; wrappedKey: string; sealedInbox: string; recoveryWrappedKey: string } | null;
}

export function getUpgradeState(): Promise<UpgradeState> {
  return request("/api/e2ee/state");
}

/** The notebook's new keys, open on this device while the upgrade runs. */
export interface UpgradeJob {
  notebookKey: Bytes;
  /** Also names this set of keys to the server, which seals with no other. */
  sealedInbox: string;
  /** The new passcode's settings and the notebook key it seals, for opening offline once the upgrade is done. */
  kdf: KdfParams;
  wrappedKey: string;
}

export async function beginUpgrade(currentPasscode: string, nextPasscode: string, recoveryCode: string): Promise<UpgradeJob> {
  const { notebookKey, setup } = await newNotebookSetup(nextPasscode, recoveryCode);
  await request("/api/e2ee/begin", { method: "POST", body: JSON.stringify({ password: currentPasscode, setup }) });
  return { notebookKey, sealedInbox: setup.sealedInbox, kdf: setup.kdf, wrappedKey: setup.wrappedKey };
}

/** Carry on with an upgrade begun earlier, or on another device: with the new passcode chosen then, or the recovery code. */
export async function resumeUpgrade(keys: NonNullable<UpgradeState["keys"]>, secret: string): Promise<UpgradeJob> {
  const { sealedInbox, kdf, wrappedKey } = keys;
  try {
    const recovery = normalizeRecoveryCode(secret);
    if (recovery) {
      try {
        const notebookKey = await unwrapNotebookKey((await keysFromRecoveryCode(recovery)).wrap, "recovery", keys.recoveryWrappedKey);
        return { notebookKey, sealedInbox, kdf, wrappedKey };
      } catch (cause) {
        // A valid passcode (e.g. 32 hex characters) can look like a code.
        // Try the passcode as typed, without the recovery normalization.
        if (!(cause instanceof SealError)) throw cause;
      }
    }
    const notebookKey = await unwrapNotebookKey((await keysFromPasscode(secret, kdf)).wrap, "passcode", wrappedKey);
    return { notebookKey, sealedInbox, kdf, wrappedKey };
  } catch (cause) {
    if (cause instanceof SealError) throw new ApiError("INVALID_LOGIN", 401, "Neither the new passcode nor the recovery code.");
    throw cause;
  }
}

interface PendingImage {
  id: string;
  memoId: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
}

interface PendingPage {
  memos: { id: string; content: string }[];
  images: PendingImage[];
  tags: { path: string; pinnedAt: string }[];
  moreTags?: boolean;
}

interface LegacyImage {
  data: string;
  thumb: string | null;
  thumbMime: string | null;
}

/** Images in flight at once: each is up to about a megabyte each way. */
const IMAGE_CONCURRENCY = 3;
const ATTEMPTS = 4;

/** A long run meets the odd dropped request; give each a few tries before stopping to ask. */
async function steady<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task();
    } catch (cause) {
      const passing = cause instanceof ApiError && (cause.status === 0 || cause.status === 408 || cause.status === 429 || cause.status >= 500);
      if (!passing || attempt >= ATTEMPTS) throw cause;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
}

/** Null for one another device sealed a moment ago. */
async function legacyImage(id: string): Promise<LegacyImage | null> {
  try {
    return await steady(() => request<LegacyImage>(`/api/e2ee/image/${encodeURIComponent(id)}`));
  } catch (cause) {
    if (cause instanceof ApiError && cause.code === "IMAGE_NOT_FOUND") return null;
    throw cause;
  }
}

async function sealLegacyImage(keys: NotebookKeys, inbox: string, image: PendingImage): Promise<void> {
  const legacy = await legacyImage(image.id);
  if (!legacy) return;
  const key = await memoKeyOf(keys, image.memoId);
  const [data, meta, thumb] = await Promise.all([
    sealImage(key, image.id, "full", image.mime, fromBase64(legacy.data)),
    sealImageMeta(key, image.id, image),
    legacy.thumb ? sealImage(key, image.id, "thumb", legacy.thumbMime ?? "", fromBase64(legacy.thumb)) : undefined
  ]);
  const body = JSON.stringify({ inbox, data, meta, thumb });
  await steady(() => request(`/api/e2ee/image/${encodeURIComponent(image.id)}`, { method: "PUT", body }));
}

async function inParallel<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]);
    })
  );
}

/** Seal everything that is left, finish, and leave the notebook open and signed in. `onProgress` counts memos and images. */
export async function runUpgrade(job: UpgradeJob, onProgress?: (done: number) => void): Promise<void> {
  const inbox = job.sealedInbox;
  const keys = await openNotebook(job.notebookKey, inbox);
  let done = 0;
  const advance = (count: number) => {
    done += count;
    onProgress?.(done);
  };
  let page: PendingPage;
  let lastPage = "";
  for (;;) {
    page = await steady(() => request<PendingPage>("/api/e2ee/pending?tagPage=0"));
    if (page.memos.length === 0 && page.images.length === 0) break;
    const signature = [...page.memos, ...page.images].map((item) => item.id).join();
    if (signature === lastPage) throw new Error("The upgrade did not advance");
    lastPage = signature;
    if (page.memos.length > 0) {
      const memos = await Promise.all(
        page.memos.map(async ({ id, content }) => ({ id, content: await sealMemoText(await memoKeyOf(keys, id), id, content) }))
      );
      await steady(() => request("/api/e2ee/memos", { method: "POST", body: JSON.stringify({ inbox, memos }) }));
      advance(memos.length);
    }
    await inParallel(page.images, IMAGE_CONCURRENCY, async (image) => {
      await sealLegacyImage(keys, inbox, image);
      advance(1);
    });
  }
  // The source pins are unchanged until the final transaction. Any device
  // can replay the same pages after a lost reply or an interrupted upgrade.
  for (let tagPage = 0; ; tagPage += 1) {
    if (tagPage > 0) page = await steady(() => request<PendingPage>(`/api/e2ee/pending?tagPage=${tagPage}`));
    const tags = await Promise.all(page.tags.map(async ({ path, pinnedAt }) => ({ ...(await sealTag(keys, path)), pinnedAt })));
    // A 3.0.0 server understands only a complete `tags` array. Never let it
    // mistake one page for the entire set in a rolling deployment.
    const body = JSON.stringify(tagPage > 0 || page.moreTags ? { inbox, tagPage, pageTags: tags, moreTags: page.moreTags } : { inbox, tags });
    if (page.moreTags) {
      await steady(() => request("/api/e2ee/complete", { method: "POST", body }));
      continue;
    }
    const { cacheKey } = await request<{ cacheKey: string }>("/api/e2ee/complete", { method: "POST", body });
    await openVault(job.notebookKey, inbox, cacheKey);
    await rememberForOffline(job);
    return;
  }
}

interface LegacyBackupPage {
  memos: (Omit<BackupMemo, "images"> & { images: Omit<BackupMemo["images"][number], "dataBase64">[] })[];
  tags: BackupTag[];
  total: number;
  /** Nothing is encrypted yet, so nothing is missing from this page. */
  whole: boolean;
  nextAfter: string | null;
}

/**
 * A readable copy of the notebook as it was, in the ordinary backup format.
 * It is the only one there will be, so it is whole or refused: what another
 * device has started to encrypt is no longer in it.
 */
export async function backupBeforeUpgrade(
  onProgress?: (done: number, total: number) => void,
  onUnrestorable?: (memos: UnrestorableMemos) => void
): Promise<Blob> {
  let writer: BackupWriter | null = null;
  let after: string | null = null;
  let done = 0;
  const incomplete = () => new ApiError("BACKUP_INCOMPLETE", 409, "Another device started encrypting, so this backup would be incomplete.");
  for (;;) {
    const query: string = after ? `?after=${encodeURIComponent(after)}` : "";
    const page: LegacyBackupPage = await steady(() => request<LegacyBackupPage>(`/api/e2ee/backup${query}`));
    if (!page.whole) throw incomplete();
    writer ??= new BackupWriter(new Date().toISOString(), page.tags);
    for (const memo of page.memos) {
      const images: BackupMemo["images"] = [];
      for (const image of memo.images) {
        const legacy = await legacyImage(image.id);
        if (!legacy) throw incomplete();
        images.push({ ...image, dataBase64: legacy.data });
      }
      writer.add({ ...memo, images });
      done += 1;
      onProgress?.(done, page.total);
    }
    if (!page.nextAfter) {
      if (writer.unrestorable.count) onUnrestorable?.(writer.unrestorable);
      return writer.finish();
    }
    after = page.nextAfter;
  }
}
