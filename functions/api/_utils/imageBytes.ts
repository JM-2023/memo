// Sealed images as D1 holds them: bytes in `data` and `thumb`, or base64 text
// in the *_base64 columns for a row an earlier release wrote and
// convertNextImage has not reached yet (migration 0009).
//
// The bytes cross the D1 binding as hexadecimal text, through SQLite's unhex()
// and hex(). The binding would take and give a BLOB as a JSON array of
// numbers, which costs a Worker 54 ms of CPU to write a 1 MB image and 26 ms to
// read one; as hex it is 7 and 10, close to base64's 3 and 7.

import { SEALED_FORMAT } from "../../../src/lib/sealed";

type Bytes = Uint8Array<ArrayBuffer>;

/**
 * JavaScript's own conversions (ES2026), several times faster than a loop.
 * Workers have them; the demo runs this file in browsers that may not.
 */
const native = Uint8Array as unknown as { fromBase64?: (text: string) => Bytes; fromHex?: (text: string) => Bytes };
type NativeBytes = Bytes & { toBase64(): string; toHex(): string };

const BYTE_HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

export function base64ToBytes(text: string): Bytes {
  if (native.fromBase64) return native.fromBase64(text);
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

export function bytesToBase64(bytes: Bytes): string {
  if (native.fromBase64) return (bytes as NativeBytes).toBase64();
  let binary = "";
  // In pieces: a call takes only so many arguments.
  for (let start = 0; start < bytes.length; start += 8_192) binary += String.fromCharCode(...bytes.subarray(start, start + 8_192));
  return btoa(binary);
}

function bytesToHex(bytes: Bytes): string {
  if (native.fromHex) return (bytes as NativeBytes).toHex();
  let hex = "";
  for (const byte of bytes) hex += BYTE_HEX[byte];
  return hex;
}

function hexToBytes(hex: string): Bytes {
  if (native.fromHex) return native.fromHex(hex);
  return Uint8Array.from({ length: hex.length / 2 }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));
}

/**
 * D1 caps a string at 2,000,000 bytes, and the largest image an upload may
 * carry (MAX_SEALED_IMAGE_CHARS) is 2,100,300 as hex. So an original crosses
 * in two pieces of at most this many bytes each; a preview fits in one.
 */
export const HEX_PIECE_BYTES = 900_000;

/** An original from two bindings, `dataPieces`. Joining two blobs gives text in SQLite, hence the cast. */
export const DATA_FROM_HEX_SQL = "CAST(unhex(?) || unhex(?) AS BLOB)";
/** A preview from one binding, `thumbHex`; NULL stays NULL. */
export const THUMB_FROM_HEX_SQL = "unhex(?)";

export function dataPieces(base64: string): [string, string] {
  const hex = bytesToHex(base64ToBytes(base64));
  return [hex.slice(0, HEX_PIECE_BYTES * 2), hex.slice(HEX_PIECE_BYTES * 2)];
}

export function thumbHex(base64: string | null): string | null {
  return base64 === null ? null : bytesToHex(base64ToBytes(base64));
}

/** What `storedImageSql` selects; `storedImageBytes` turns it back into the image. */
export interface StoredImage {
  hex_head: string;
  hex_tail: string;
  /** '' unless the row is still in base64. */
  base64: string;
}

/** Columns for one image, from the expression that holds its bytes and the one that would hold its base64. */
export function storedImageSql(bytes: string, base64: string): string {
  return `hex(substr(${bytes}, 1, ${HEX_PIECE_BYTES})) AS hex_head, hex(substr(${bytes}, ${HEX_PIECE_BYTES + 1})) AS hex_tail, ${base64} AS base64`;
}

export function storedImageBytes(row: StoredImage): Bytes {
  return row.base64 ? base64ToBytes(row.base64) : hexToBytes(row.hex_head + row.hex_tail);
}

export function storedImageBase64(row: StoredImage): string {
  return row.base64 || bytesToBase64(storedImageBytes(row));
}

/**
 * Whether any image is still in base64. Naming the index matters: left to
 * choose, SQLite walks every sealed image to find that out.
 */
export const BASE64_IMAGES_LEFT_SQL = "EXISTS (SELECT 1 FROM memo_images INDEXED BY idx_memo_images_base64 WHERE data IS NULL)";

/** Enough of the end of an image's base64 to hold its 16-byte AES-GCM tag, which no other image shares. */
const TAG_CHARS = 32;

/**
 * Rewrite one base64 row as bytes: one, because an image near the limit takes
 * as much CPU as the Free plan gives a request. Sync calls this for as long as
 * there are any, so a notebook converts itself while it is in use.
 *
 * Between the read and the write the row may have been deleted, imported anew
 * under its id or converted by another request. The update applies only while
 * the row still ends in the tags that were read, so it can never put back
 * bytes that have been replaced; and only if the bytes arrived whole, because
 * it erases the text they came from. It is not an edit: no seq is claimed.
 */
export async function convertNextImage(db: D1Database): Promise<void> {
  const row = await db
    .prepare(
      `SELECT id, data_base64, thumb_base64 FROM memo_images INDEXED BY idx_memo_images_base64
       WHERE data IS NULL AND format = '${SEALED_FORMAT}' ORDER BY id LIMIT 1`
    )
    .first<{ id: string; data_base64: string; thumb_base64: string | null }>();
  if (!row) return;
  const pieces = dataPieces(row.data_base64);
  const thumb = thumbHex(row.thumb_base64);
  await db
    .prepare(
      `UPDATE memo_images SET data = src.data, thumb = src.thumb, data_base64 = '', thumb_base64 = NULL
       FROM (SELECT ${DATA_FROM_HEX_SQL} AS data, ${THUMB_FROM_HEX_SQL} AS thumb) AS src
       WHERE memo_images.id = ? AND memo_images.data IS NULL AND format = '${SEALED_FORMAT}'
         AND substr(data_base64, -${TAG_CHARS}) = ? AND substr(thumb_base64, -${TAG_CHARS}) IS ?
         AND length(src.data) + COALESCE(length(src.thumb), 0) = ?`
    )
    .bind(
      ...pieces,
      thumb,
      row.id,
      row.data_base64.slice(-TAG_CHARS),
      row.thumb_base64?.slice(-TAG_CHARS) ?? null,
      (pieces[0].length + pieces[1].length + (thumb?.length ?? 0)) / 2
    )
    .run();
}
