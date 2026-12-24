import { describe, expect, it } from "vitest";
import { parseSealedImages } from "../functions/api/_utils/memos";
import { MAX_SEALED_IMAGE_CHARS } from "../src/lib/sealed";
import { openTestVault, sealedImage } from "./notebook";

const errorCode = async (result: unknown) => ((await (result as Response).json()) as { code: string }).code;

describe("sealed image validation", () => {
  it("accepts what the client seals", async () => {
    const image = await sealedImage(await openTestVault(), "memo-1", "image-1", [1, 2, 3, 4]);
    expect(parseSealedImages([image])).toEqual([{ ...image, thumb: null }]);
    expect(parseSealedImages(undefined)).toEqual([]);
  });

  it("refuses readable image bytes, readable sizes, and reused ids", async () => {
    const image = await sealedImage(await openTestVault(), "memo-1", "image-1", [1, 2, 3, 4]);
    const png = btoa("\x89PNG\r\n\x1a\nan ordinary picture, not a sealed one");
    expect(await errorCode(parseSealedImages([{ ...image, data: png }]))).toBe("NOT_ENCRYPTED");
    expect(await errorCode(parseSealedImages([{ ...image, thumb: png }]))).toBe("NOT_ENCRYPTED");
    expect(await errorCode(parseSealedImages([{ ...image, meta: JSON.stringify(["image/png", 1, 1, 4]) }]))).toBe("NOT_ENCRYPTED");
    expect(await errorCode(parseSealedImages([{ ...image, data: "not/base64!" }]))).toBe("NOT_ENCRYPTED");
    expect(await errorCode(parseSealedImages([image, image]))).toBe("INVALID_REQUEST_BODY");
    expect(await errorCode(parseSealedImages([{ ...image, data: `AQ${"A".repeat(MAX_SEALED_IMAGE_CHARS)}` }]))).toBe("IMAGE_TOO_LARGE");
  });
});
