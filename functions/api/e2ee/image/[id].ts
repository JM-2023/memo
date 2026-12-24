import { SEALED_FORMAT } from "../../../../src/lib/sealed";
import { requireSession, verifiedSession } from "../../_utils/auth";
import { LEGACY_IMAGE_SQL, refuseUpgradeStep, RUN_IS_CURRENT_SQL } from "../../_utils/e2ee";
import { DATA_FROM_HEX_SQL, dataPieces, THUMB_FROM_HEX_SQL, thumbHex } from "../../_utils/imageBytes";
import { base64Bytes, parseSealedImages } from "../../_utils/memos";
import { apiError, json, readJson, requireSameOrigin } from "../../_utils/response";
import type { AppContext } from "../../_utils/types";

/**
 * One readable image for the device to seal or to back up first. It is base64
 * as stored: no release that writes bytes writes readable ones.
 */
export async function onRequestGet(context: AppContext): Promise<Response> {
  const denied = await requireSession(context);
  if (denied) return denied;
  const row = await context.env.DB
    .prepare(`SELECT data_base64, thumb_mime, thumb_base64 FROM memo_images WHERE id = ? AND ${LEGACY_IMAGE_SQL}`)
    .bind(String(context.params.id ?? ""))
    .first<{ data_base64: string; thumb_mime: string | null; thumb_base64: string | null }>();
  // Another device may have sealed it a moment ago.
  if (!row) return apiError(404, "IMAGE_NOT_FOUND", "Image not found");
  return json({ data: row.data_base64, thumb: row.thumb_base64, thumbMime: row.thumb_mime });
}

/** The sealed copy, `{ inbox, data, meta, thumb? }`, replacing the readable one. */
export async function onRequestPut(context: AppContext): Promise<Response> {
  const originError = requireSameOrigin(context.request);
  if (originError) return originError;
  const denied = await requireSession(context);
  if (denied) return denied;

  const id = String(context.params.id ?? "");
  const body = await readJson<Record<string, unknown>>(context.request, 2_000_000).catch(() => null);
  if (!body) return apiError(400, "INVALID_REQUEST_BODY", "Invalid request body");
  const refused = refuseUpgradeStep(verifiedSession(context)?.e2ee, body.inbox);
  if (refused) return refused;
  const parsed = parseSealedImages([{ ...body, id }]);
  if (parsed instanceof Response) return parsed;
  const [image] = parsed;
  const result = await context.env.DB
    .prepare(
      `UPDATE memo_images
       SET data = ${DATA_FROM_HEX_SQL}, thumb = ${THUMB_FROM_HEX_SQL}, data_base64 = '', thumb_base64 = NULL,
           thumb_mime = NULL, sealed_meta = ?, bytes = ?,
           mime = 'application/octet-stream', width = 0, height = 0, format = '${SEALED_FORMAT}'
       WHERE id = ? AND ${LEGACY_IMAGE_SQL} AND ${RUN_IS_CURRENT_SQL}`
    )
    .bind(...dataPieces(image.data), thumbHex(image.thumb), image.meta, base64Bytes(image.data), id, body.inbox)
    .run();
  return json({ sealed: Number(result.meta?.changes ?? 0) });
}
