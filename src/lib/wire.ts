// Memos, tags and images as they travel (sealed), and as the app holds them.
// The API layer converts at this line, so nothing above it handles
// ciphertext and nothing below it sees text.

import {
  fromBase64,
  memoKeyOf,
  openImageMeta,
  openMemoText,
  openTagPath,
  sealImage,
  sealImageMeta,
  sealTagPath,
  tagIdOf,
  type ContentKeys,
  type NotebookKeys
} from "./e2ee";
import type { Memo, MemoImage, NewImagePayload, TagMeta } from "./types";

export interface WireMemo extends Pick<Memo, "id" | "createdAt" | "updatedAt" | "pinnedAt" | "deletedAt" | "seq"> {
  content: string;
  sealedKey: string | null;
  origin: string | null;
  images: { id: string; meta: string }[];
}

export interface WireTag {
  id: string;
  sealedPath: string;
  pinnedAt: string | null;
  seq: number;
}

export interface WireImage {
  id: string;
  data: string;
  meta: string;
  thumb?: string;
}

/** Shown in place of a memo that does not open. Both languages: it is stored like any memo text. */
export const UNREADABLE_TEXT = "🔒 This memo could not be decrypted.\n🔒 这条笔记无法解密。";

async function openMemoImage(key: CryptoKey, image: { id: string; meta: string }): Promise<MemoImage> {
  try {
    const { mime, width, height, bytes } = await openImageMeta(key, image.id, image.meta);
    return { id: image.id, mime, width, height, bytes };
  } catch {
    // Its tile then reports the image itself as failed; the text still reads.
    return { id: image.id, mime: "", width: 0, height: 0, bytes: 0 };
  }
}

/** One memo that does not open must not keep the rest of the notebook from loading. */
export function openMemo(keys: ContentKeys, wire: WireMemo): Promise<Memo> {
  return openMemoWith(memoKeyOf(keys, wire.id, wire.sealedKey), wire);
}

/** The same with the memo's own key, which is all an access key may have been given. */
export async function openMemoWith(memoKey: Promise<CryptoKey>, wire: WireMemo): Promise<Memo> {
  const { id, createdAt, updatedAt, pinnedAt, deletedAt, seq } = wire;
  const memo: Memo = { id, content: UNREADABLE_TEXT, createdAt, updatedAt, pinnedAt, deletedAt, seq, images: [] };
  if (wire.sealedKey) memo.sealedKey = wire.sealedKey;
  if (wire.origin) memo.origin = wire.origin;
  try {
    const key = await memoKey;
    [memo.content, memo.images] = await Promise.all([
      openMemoText(key, id, wire.content),
      Promise.all(wire.images.map((image) => openMemoImage(key, image)))
    ]);
  } catch {
    memo.unreadable = true;
  }
  return memo;
}

export function openMemos(keys: ContentKeys, wires: readonly WireMemo[]): Promise<Memo[]> {
  return Promise.all(wires.map((wire) => openMemo(keys, wire)));
}

/** A tag that does not open is left out: a pin is all it was. */
export async function openTags(keys: NotebookKeys, wires: readonly WireTag[]): Promise<TagMeta[]> {
  const tags = await Promise.all(
    wires.map(async ({ id, sealedPath, pinnedAt, seq }) => {
      try {
        return { path: await openTagPath(keys, id, sealedPath), pinnedAt, seq };
      } catch {
        return null;
      }
    })
  );
  return tags.filter((tag) => tag !== null);
}

export async function sealTag(keys: NotebookKeys, path: string): Promise<{ id: string; sealedPath: string }> {
  const id = await tagIdOf(keys, path);
  return { id, sealedPath: await sealTagPath(keys, id, path) };
}

export type PlainImage = Omit<NewImagePayload, "previewUrl">;

export async function sealImages(memoKey: CryptoKey, images: readonly PlainImage[]): Promise<WireImage[]> {
  return Promise.all(
    images.map(async (image) => {
      const bytes = fromBase64(image.dataBase64);
      const [data, meta, thumb] = await Promise.all([
        sealImage(memoKey, image.id, "full", image.mime, bytes),
        sealImageMeta(memoKey, image.id, { mime: image.mime, width: image.width, height: image.height, bytes: bytes.byteLength }),
        image.thumbBase64 ? sealImage(memoKey, image.id, "thumb", image.thumbMime ?? "", fromBase64(image.thumbBase64)) : undefined
      ]);
      return { id: image.id, data, meta, thumb };
    })
  );
}
