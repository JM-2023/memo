import {
  createNotebook,
  fromBase64,
  memoKeyOf,
  openNotebook,
  randomBytes,
  sealImage,
  sealImageMeta,
  sealMemoText,
  toBase64,
  type NotebookKeys
} from "../src/lib/e2ee";
import { openVault } from "../src/lib/vault";
import { sealTag, type WireImage, type WireMemo, type WireTag } from "../src/lib/wire";

/** Any memo's id will do for a picture on its own: the answer says which key it takes. */
const IMAGE_MEMO = "image-memo";

/** Unlock a fresh notebook, as signing in does, and hand out its keys for faking the server's side. */
export async function openTestVault(): Promise<NotebookKeys> {
  const { notebookKey, sealedInbox } = await createNotebook();
  await openVault(notebookKey, sealedInbox, toBase64(randomBytes(32)));
  return openNotebook(notebookKey, sealedInbox);
}

export async function sealedMemo(keys: NotebookKeys, memo: Partial<WireMemo> & { id: string; content: string }): Promise<WireMemo> {
  const timestamp = "2026-01-01T00:00:00.000Z";
  return {
    createdAt: timestamp,
    updatedAt: timestamp,
    pinnedAt: null,
    deletedAt: null,
    seq: 1,
    sealedKey: null,
    images: [],
    ...memo,
    content: await sealMemoText(await memoKeyOf(keys, memo.id, memo.sealedKey), memo.id, memo.content)
  } as WireMemo;
}

export async function sealedTag(keys: NotebookKeys, path: string, pinnedAt: string | null, seq = 1): Promise<WireTag> {
  return { ...(await sealTag(keys, path)), pinnedAt, seq } as WireTag;
}

export async function sealedImage(keys: NotebookKeys, memoId: string, id: string, bytes: number[], mime = "image/png"): Promise<WireImage> {
  const key = await memoKeyOf(keys, memoId);
  return {
    id,
    data: await sealImage(key, id, "full", mime, new Uint8Array(bytes)),
    meta: await sealImageMeta(key, id, { mime, width: 1, height: 1, bytes: bytes.length })
  } as WireImage;
}

/** What GET /api/images/:id answers. */
export async function imageAnswer(
  keys: NotebookKeys,
  id: string,
  bytes: Uint8Array<ArrayBuffer> | number[],
  mime = "image/webp",
  variant: "preview" | "original" = "preview"
): Promise<Response> {
  const sealed = await sealImage(await memoKeyOf(keys, IMAGE_MEMO), id, variant === "preview" ? "thumb" : "full", mime, new Uint8Array(bytes));
  return new Response(fromBase64(sealed), {
    headers: { "Content-Type": "application/octet-stream", "X-Memo-Id": IMAGE_MEMO, "X-Image-Variant": variant }
  });
}

/** An image route that serves `bytes` for whatever is asked of it. */
export function imageServer(keys: NotebookKeys, bytes: number[] = [1, 2, 3]): (input: RequestInfo | URL) => Promise<Response> {
  return (input) => {
    const url = new URL(String(input), "https://memo.example");
    const id = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    return imageAnswer(keys, id, bytes, "image/webp", url.searchParams.get("size") === "thumb" ? "preview" : "original");
  };
}
