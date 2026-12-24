import { accessDenied, readableSql, requireAccess } from "../../_utils/access";
import { apiError } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";
import { imageRowSql, sealedImageResponse, type ImageRow } from "../../images/[id]";

/** One sealed image of a memo this key can read. */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const access = await requireAccess(context);
  if (access instanceof Response) return access;
  if (!access.can_images) return accessDenied("see images");
  const readable = readableSql(access);
  const row = await context.env.DB
    .prepare(`${imageRowSql(false)} AND ${readable.sql}`)
    .bind(String(context.params.id ?? ""), ...readable.bindings)
    .first<ImageRow>();
  return row ? sealedImageResponse(row) : apiError(404, "IMAGE_NOT_FOUND", "Image not found");
}
