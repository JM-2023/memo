import { authRequiredResponse, readSessionClaims, setupRequiredResponse } from "../_utils/auth";
import { apiError } from "../_utils/response";
import type { AppContext } from "../_utils/types";

function base64ToBytes(data: string): ArrayBuffer {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export interface ImageRow {
  data_base64: string;
  variant: "preview" | "original";
  memo_id: string;
  sealed_key: string | null;
}

/** The sealed bytes, with what it takes to pick the memo's key: only the client can open them. */
export function sealedImageResponse(row: ImageRow): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    // Which bytes these are: a `?size=thumb` request for a row without a
    // preview gets the original, and the client derives one from it.
    "X-Image-Variant": row.variant,
    "X-Memo-Id": row.memo_id,
    // Authentication and deletion must be rechecked on every request. The
    // client keeps its own sealed copy of feed previews instead.
    "Cache-Control": "no-store"
  };
  if (row.sealed_key) headers["X-Memo-Key"] = row.sealed_key;
  return new Response(base64ToBytes(row.data_base64), { headers });
}

/** `thumb` picks the preview, falling back to the original for a row without one. */
export function imageRowSql(thumb: boolean): string {
  const bytes = thumb
    ? `COALESCE(i.thumb_base64, i.data_base64) AS data_base64,
       CASE WHEN i.thumb_base64 IS NULL THEN 'original' ELSE 'preview' END AS variant`
    : "i.data_base64, 'original' AS variant";
  return `SELECT ${bytes}, i.memo_id, m.sealed_key FROM memo_images i JOIN memos m ON m.id = i.memo_id WHERE i.id = ?`;
}

export async function onRequestGet(context: AppContext): Promise<Response> {
  const id = String(context.params.id ?? "");
  // `?size=thumb` serves the small preview the feed grid draws. Rows stored
  // before previews existed have none and fall back to the original bytes.
  const thumb = new URL(context.request.url).searchParams.get("size") === "thumb";

  let claims: { gen: number } | null;
  try {
    claims = await readSessionClaims(context.env, context.request);
  } catch {
    return apiError(500, "INTERNAL_ERROR", "Authentication could not be verified.");
  }
  if (!claims) return authRequiredResponse();

  // The cookie is checked locally; its generation and the image row are read
  // in one D1 batch, so a feed tile costs one round trip instead of two.
  // Trash keeps attachments (restore brings them back intact), so trashed
  // memos' thumbnails must keep resolving; the join only screens out orphans.
  const db = context.env.DB.withSession("first-primary");
  let state: { session_generation: number; e2ee: string | null } | undefined;
  let row: ImageRow | undefined;
  try {
    const [authResult, imageResult] = await db.batch([
      db.prepare("SELECT session_generation, (SELECT status FROM e2ee_state WHERE id = 1) AS e2ee FROM auth_state WHERE id = 1"),
      db.prepare(imageRowSql(thumb)).bind(id)
    ]);
    state = authResult.results?.[0] as { session_generation: number; e2ee: string | null } | undefined;
    row = imageResult.results?.[0] as ImageRow | undefined;
  } catch {
    return apiError(500, "INTERNAL_ERROR", "The image could not be read.");
  }

  if (!state || Number(state.session_generation) !== claims.gen) return authRequiredResponse();
  if (state.e2ee !== "active") return setupRequiredResponse();

  if (!row) {
    return apiError(404, "IMAGE_NOT_FOUND", "Image not found");
  }

  return sealedImageResponse(row);
}
