// The backup file, written and read on the device. The server only ever hands
// out and takes in sealed memos: an export opens them here, page by page, and
// an import checks each memo of the file and seals it before it is sent. The
// file itself is readable by design — it is the copy that outlives a lost
// passcode — and works in any MEMO notebook.

import { memoKeyOf, openImage, openImageMeta, openMemoText, fromBase64, sealMemoText, toBase64, type NotebookKeys } from "./e2ee";
import { MAX_CONTENT_CHARS, memoBodyIssue } from "./memoRules";
import { ApiError, request } from "./request";
import { isSealedMeta, MAX_IMAGE_BASE64_CHARS } from "./sealed";
import { extractTags, hasTagPathSyntax } from "./tags";
import { openVaultOrThrow } from "./vault";
import { openTags, sealImages, sealTag, type WireImage, type WireTag } from "./wire";

export interface BackupImage {
  id: string;
  mime: string;
  width: number;
  height: number;
  dataBase64: string;
}

export interface BackupMemo {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
  deletedAt: string | null;
  images: BackupImage[];
}

export interface BackupTag {
  path: string;
  pinnedAt: string | null;
}

export interface BackupPayload {
  format: "memo-backup";
  version: number;
  exportedAt: string;
  memos: BackupMemo[];
  tags: BackupTag[];
}

/** One record read from a backup file, in file order. */
export type BackupItem = { kind: "memo"; memo: BackupMemo } | { kind: "tag"; tag: BackupTag };

export interface ExportProgress {
  done: number;
  total: number;
}

/** Memos in a finished export that its import would refuse, and the first few of their ids. */
export interface UnrestorableMemos {
  count: number;
  ids: string[];
}

export interface ImportTotals {
  imported: number;
  skipped: number;
  images: number;
}

export interface ImportProgress extends ImportTotals {
  /** Memos sent so far, imported or skipped. */
  done: number;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

// ---- The file -----------------------------------------------------------------

/**
 * A backup-v1 file put together one memo at a time. Each finished piece is an
 * opaque Blob part, so the notebook never sits in the JS heap as a whole.
 */
export class BackupWriter {
  private readonly parts: Blob[] = [];
  private pending: string;
  private memos = 0;
  readonly unrestorable: UnrestorableMemos = { count: 0, ids: [] };

  constructor(exportedAt: string, tags: readonly BackupTag[]) {
    this.pending = `{"format":"memo-backup","version":1,"exportedAt":${JSON.stringify(exportedAt)},"tags":${JSON.stringify(tags)},"memos":[`;
  }

  add(memo: BackupMemo): void {
    this.pending += `${this.memos > 0 ? "," : ""}${JSON.stringify(memo)}`;
    this.memos += 1;
    if (memoBodyIssue(memo.content, memo.images.length) !== null) {
      this.unrestorable.count += 1;
      if (this.unrestorable.ids.length < 3) this.unrestorable.ids.push(memo.id);
    }
    if (this.pending.length > 1_000_000) this.flush();
  }

  private flush(): void {
    this.parts.push(new Blob([this.pending]));
    this.pending = "";
  }

  finish(): Blob {
    this.pending += "]}";
    this.flush();
    return new Blob(this.parts, { type: "application/json" });
  }
}

// ---- Export --------------------------------------------------------------------

interface ExportMemo extends Omit<BackupMemo, "images"> {
  sealedKey: string | null;
  images: WireImage[];
}

interface ExportPage {
  exportedAt: string;
  tags: WireTag[];
  /** First page only. */
  total: number | null;
  nextAfter: string | null;
  memos: ExportMemo[];
}

/** Null for a memo this notebook's key does not open. */
async function openExportMemo(keys: NotebookKeys, memo: ExportMemo): Promise<BackupMemo | null> {
  try {
    const { id, createdAt, updatedAt, pinnedAt, deletedAt } = memo;
    const key = await memoKeyOf(keys, id, memo.sealedKey);
    const content = await openMemoText(key, id, memo.content);
    const images: BackupImage[] = [];
    for (const image of memo.images) {
      const { width, height } = await openImageMeta(key, image.id, image.meta);
      const { mime, bytes } = await openImage(key, image.id, "full", fromBase64(image.data));
      images.push({ id: image.id, mime, width, height, dataBase64: toBase64(bytes) });
    }
    return { id, content, createdAt, updatedAt, pinnedAt, deletedAt, images };
  } catch {
    return null;
  }
}

/** The whole notebook, readable, as one file. */
export async function exportData(
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: ExportProgress) => void;
    /** Called once, after the last page, when some memos would not import back. */
    onUnrestorable?: (memos: UnrestorableMemos) => void;
    /** Called once, after the last page, when some memos could not be opened and are missing from the file. */
    onUnreadable?: (count: number) => void;
  } = {}
): Promise<Blob> {
  const { signal, onProgress, onUnrestorable, onUnreadable } = options;
  const { keys } = openVaultOrThrow();
  let writer: BackupWriter | null = null;
  let after: string | null = null;
  let done = 0;
  let total = 0;
  let unreadable = 0;
  for (;;) {
    throwIfAborted(signal);
    const page: ExportPage = await request<ExportPage>(`/api/export${after ? `?after=${encodeURIComponent(after)}` : ""}`, { signal });
    if (!Array.isArray(page.memos) || page.nextAfter === undefined) {
      throw new ApiError("EXPORT_FORMAT_UNSUPPORTED", 200, "The server sent an export page in an unsupported format.");
    }
    writer ??= new BackupWriter(
      page.exportedAt,
      (await openTags(keys, page.tags)).map(({ path, pinnedAt }) => ({ path, pinnedAt }))
    );
    total = page.total ?? total;
    for (const sealed of page.memos) {
      throwIfAborted(signal);
      const memo = await openExportMemo(keys, sealed);
      if (memo) writer.add(memo);
      else unreadable += 1;
    }
    done += page.memos.length;
    onProgress?.({ done, total: Math.max(total, done) });
    if (!page.nextAfter) break;
    if (page.nextAfter === after) throw new Error("Export page did not advance");
    after = page.nextAfter;
  }
  if (writer.unrestorable.count > 0) onUnrestorable?.(writer.unrestorable);
  if (unreadable > 0) onUnreadable?.(unreadable);
  return writer.finish();
}

// ---- Import ----------------------------------------------------------------------

/**
 * Whether a failed import chunk might go through on a rerun: the network,
 * a timeout, rate limiting or a server-side failure. A 4xx rejection of the
 * chunk itself (an invalid memo, an over-long text) fails the same way every
 * time, and a malformed file stays malformed.
 */
export function isTransientImportFailure(cause: unknown): boolean {
  // request() reports a dropped connection or a stalled upload as
  // NETWORK_ERROR (status 0); a raw TypeError can still reach here from
  // code that calls fetch directly.
  if (cause instanceof ApiError) {
    return cause.code === "NETWORK_ERROR" || cause.status >= 500 || cause.status === 408 || cause.status === 429;
  }
  return cause instanceof TypeError;
}

const ENTITY_ID = /^[A-Za-z0-9_-]{1,64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_TYPES = new Set(["image/webp", "image/jpeg", "image/png", "image/gif"]);
const MAX_IMAGES_PER_MEMO = 9;

function refuse(code: string, message: string, params?: Record<string, number>): never {
  throw new ApiError(code, 400, message, params);
}

function checkedImage(raw: unknown, seen: Set<string>): BackupImage {
  const image = (raw ?? {}) as Partial<BackupImage>;
  const { id, mime, width, height, dataBase64 } = image;
  if (typeof id !== "string" || !ENTITY_ID.test(id) || seen.has(id)) refuse("BACKUP_IMAGE_INVALID", "Image ids must be unique stable identifiers.");
  if (typeof dataBase64 !== "string" || dataBase64.length % 4 !== 0 || !BASE64.test(dataBase64)) {
    refuse("BACKUP_IMAGE_INVALID", "The image payload is not valid base64.");
  }
  if (dataBase64.length > MAX_IMAGE_BASE64_CHARS) refuse("IMAGE_TOO_LARGE", "The image is too large.");
  if (typeof mime !== "string" || !IMAGE_TYPES.has(mime)) refuse("IMAGE_TYPE_UNSUPPORTED", "The image format is not supported.");
  if (!Number.isFinite(width) || !Number.isFinite(height)) refuse("BACKUP_IMAGE_INVALID", "Image dimensions are invalid.");
  seen.add(id);
  return { id, mime, width: Math.max(0, Math.floor(width as number)), height: Math.max(0, Math.floor(height as number)), dataBase64 };
}

/** The same rules as writing a memo in the app: what the app can store, a backup of it can bring back. */
function checkedMemo(raw: BackupMemo, seenImages: Set<string>): BackupMemo {
  if (typeof raw?.id !== "string" || !ENTITY_ID.test(raw.id)) refuse("BACKUP_MEMO_INVALID", "Every backup memo must have a valid stable id.");
  if (typeof raw.content !== "string") refuse("BACKUP_MEMO_INVALID", "Every backup memo must contain text content.");
  if (!Array.isArray(raw.images)) refuse("BACKUP_IMAGE_INVALID", "Every backup memo must contain an image list.");
  if (raw.images.length > MAX_IMAGES_PER_MEMO) {
    refuse("IMAGE_LIMIT_EXCEEDED", `A memo can contain up to ${MAX_IMAGES_PER_MEMO} images.`, { max: MAX_IMAGES_PER_MEMO });
  }
  const images = raw.images.map((image) => checkedImage(image, seenImages));
  const issue = memoBodyIssue(raw.content, images.length);
  if (issue === "MEMO_CONTENT_TOO_LONG") {
    refuse(issue, `A memo can contain up to ${MAX_CONTENT_CHARS} characters.`, { max: MAX_CONTENT_CHARS });
  }
  if (issue) refuse("BACKUP_MEMO_INVALID", "A backup memo must contain text or at least one image.");
  return { ...raw, images };
}

// The import API's per-request budget (functions/api/import.ts): text memos
// share three statements per chunk (counter claim, set insert, tombstone
// sweep), each image adds one, each tag two. The ceiling keeps generous
// distance from D1's per-request query budget.
const IMPORT_MAX_STATEMENTS = 35;
const IMPORT_MAX_MEMOS = 100;
const IMPORT_MAX_TAGS = 18;
// 90k characters seal to at most 360 KB of base64, inside one json_each group there.
const IMPORT_MAX_TEXT_CHARS = 90_000;

interface SealedImportMemo extends Omit<BackupMemo, "images"> {
  images: WireImage[];
}

/**
 * Stream backup records to the server, sealed, in chunks sized to the import
 * API's budgets, keeping large inline-image imports below intermediary/body
 * limits. Only the chunk being sent is held in memory. `signal` stops the
 * run between chunks, so the totals always match what the server committed;
 * earlier chunks stay imported and a rerun skips their stable ids.
 */
export async function importDataInChunks(
  items: AsyncIterable<BackupItem> | Iterable<BackupItem>,
  options: { signal?: AbortSignal; onProgress?: (progress: ImportProgress) => void; maxBase64Chars?: number } = {}
): Promise<ImportTotals> {
  const { signal, onProgress, maxBase64Chars = 8_000_000 } = options;
  const { keys } = openVaultOrThrow();
  const progress: ImportProgress = { done: 0, imported: 0, skipped: 0, images: 0 };
  const seenImages = new Set<string>();
  let memos: BackupMemo[] = [];
  let tags: Omit<WireTag, "seq">[] = [];
  let cost = 0;
  let weight = 0;
  let text = 0;

  async function sealMemo(memo: BackupMemo): Promise<SealedImportMemo> {
    const { id, createdAt, updatedAt, pinnedAt, deletedAt } = memo;
    const key = await memoKeyOf(keys, id);
    const [content, images] = await Promise.all([sealMemoText(key, id, memo.content), sealImages(key, memo.images)]);
    return { id, content, createdAt, updatedAt, pinnedAt, deletedAt, images };
  }

  async function flush() {
    if (memos.length === 0 && tags.length === 0) return;
    throwIfAborted(signal);
    const body = { memos: await Promise.all(memos.map(sealMemo)), tags };
    const result = await request<ImportTotals>("/api/import", { method: "POST", body: JSON.stringify(body) });
    progress.done += memos.length;
    progress.imported += result.imported;
    progress.skipped += result.skipped;
    progress.images += result.images;
    memos = [];
    tags = [];
    cost = 0;
    weight = 0;
    text = 0;
    onProgress?.({ ...progress });
  }

  for await (const item of items) {
    if (item.kind === "tag") {
      const path = typeof item.tag?.path === "string" ? item.tag.path.trim() : "";
      const pinnedAt = item.tag?.pinnedAt;
      // The first encrypted release let a tag from a memo be pinned past
      // today's byte limit. Restore it whenever the sealed name still fits.
      if (path.length > MAX_CONTENT_CHARS || typeof pinnedAt !== "string" || Number.isNaN(Date.parse(pinnedAt))) continue;
      // Older sidebars also let readers pin literal tags such as #a//b.
      if (!hasTagPathSyntax(path) && extractTags(`#${path}`)[0] !== path) continue;
      const tag = await sealTag(keys, path);
      if (!isSealedMeta(tag.sealedPath)) continue;
      if (tags.length >= IMPORT_MAX_TAGS || cost + 2 > IMPORT_MAX_STATEMENTS) await flush();
      tags.push({ ...tag, pinnedAt });
      cost += 2;
      continue;
    }
    const memo = checkedMemo(item.memo, seenImages);
    const chars = memo.content.length;
    const memoWeight = chars + memo.images.reduce((sum, image) => sum + image.dataBase64.length, 0);
    const fits =
      cost + (memos.length === 0 ? 3 : 0) + memo.images.length <= IMPORT_MAX_STATEMENTS &&
      (memos.length === 0 ||
        (memos.length < IMPORT_MAX_MEMOS && weight + memoWeight <= maxBase64Chars && text + chars <= IMPORT_MAX_TEXT_CHARS));
    if (!fits) await flush();
    cost += (memos.length === 0 ? 3 : 0) + memo.images.length;
    memos.push(memo);
    weight += memoWeight;
    text += chars;
  }
  await flush();
  return { imported: progress.imported, skipped: progress.skipped, images: progress.images };
}
