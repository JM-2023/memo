import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { changePasscodeAtomically, configuredAuthState } from "../functions/api/_utils/auth";
import type { MemoJson } from "../functions/api/_utils/memos";
import { onRequestGet as getImage } from "../functions/api/images/[id]";
import { onRequestPut as updateMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { memoKeyOf, openImage, openImageMeta } from "../src/lib/e2ee";
import { MAX_SEALED_THUMB_CHARS } from "../src/lib/sealed";
import { appEnv, call, clearDatabase, passcodeRecord, sealedImage, sealText, signedInNotebook, type TestNotebook } from "./notebook";

const ORIGINAL = [1, 2, 3];
const PREVIEW = [9, 8];
const MEMO_ID = "thumb-memo";

let cookie = "";
let notebook: TestNotebook;

beforeEach(async () => {
  await clearDatabase();
  const signedIn = await signedInNotebook();
  notebook = signedIn;
  cookie = signedIn.cookie;
});

function image(id: string, size?: "thumb", as: string | undefined = cookie): Promise<Response> {
  return call(getImage, `/api/images/${id}${size ? `?size=${size}` : ""}`, { cookie: as, params: { id } });
}

async function create(images: unknown[], id = MEMO_ID): Promise<Response> {
  return call(createMemo, "/api/memos", { cookie, body: { id, content: await sealText(notebook.keys, id, "text"), images } });
}

async function opened(response: Response, id: string, variant: "full" | "thumb"): Promise<{ mime: string; bytes: number[] }> {
  const key = await memoKeyOf(notebook.keys, response.headers.get("X-Memo-Id")!, response.headers.get("X-Memo-Key"));
  const { mime, bytes } = await openImage(key, id, variant, new Uint8Array(await response.arrayBuffer()));
  return { mime, bytes: [...bytes] };
}

describe("feed previews", () => {
  it("stores a client preview and serves it for size=thumb, the original otherwise", async () => {
    const created = await create([await sealedImage(notebook.keys, MEMO_ID, "thumb-a", ORIGINAL, PREVIEW)]);
    expect(created.status).toBe(200);
    // Bytes never travel in memo metadata, and what does is sealed.
    const { memo } = (await created.json()) as { memo: MemoJson };
    expect(Object.keys(memo.images[0])).toEqual(["id", "meta"]);
    await expect(openImageMeta(await memoKeyOf(notebook.keys, MEMO_ID), "thumb-a", memo.images[0].meta)).resolves.toMatchObject({ mime: "image/png" });

    const thumb = await image("thumb-a", "thumb");
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(thumb.headers.get("Cache-Control")).toBe("no-store");
    expect(thumb.headers.get("X-Image-Variant")).toBe("preview");
    expect(await opened(thumb, "thumb-a", "thumb")).toEqual({ mime: "image/webp", bytes: PREVIEW });

    const full = await image("thumb-a");
    expect(full.headers.get("X-Image-Variant")).toBe("original");
    expect(await opened(full, "thumb-a", "full")).toEqual({ mime: "image/png", bytes: ORIGINAL });
  });

  it("falls back to the original for rows stored without a preview", async () => {
    await create([await sealedImage(notebook.keys, MEMO_ID, "thumb-old", ORIGINAL)]);
    const response = await image("thumb-old", "thumb");
    // Marked, so the client derives and seals a real preview from it.
    expect(response.headers.get("X-Image-Variant")).toBe("original");
    expect((await opened(response, "thumb-old", "full")).bytes).toEqual(ORIGINAL);
  });

  it("keeps previews of attachments added by an edit", async () => {
    const { memo } = (await (await create([])).json()) as { memo: MemoJson };
    const updated = await call(updateMemo, `/api/memos/${MEMO_ID}`, {
      method: "PUT",
      cookie,
      params: { id: MEMO_ID },
      body: { expectedSeq: memo.seq, addImages: [await sealedImage(notebook.keys, MEMO_ID, "thumb-added", ORIGINAL, PREVIEW)] }
    });
    expect(updated.status).toBe(200);
    expect((await opened(await image("thumb-added", "thumb"), "thumb-added", "thumb")).bytes).toEqual(PREVIEW);
  });

  it("rejects images that were not encrypted, malformed or oversized", async () => {
    const good = await sealedImage(notebook.keys, MEMO_ID, "thumb-bad", ORIGINAL);
    const code = async (overrides: Record<string, unknown>) => ((await (await create([{ ...good, ...overrides }])).json()) as { code: string }).code;
    // A real PNG and a real WebP, as an out-of-date client would send them.
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const webp = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
    expect(await code({ data: png })).toBe("NOT_ENCRYPTED");
    expect(await code({ thumb: webp })).toBe("NOT_ENCRYPTED");
    expect(await code({ data: "not base64!" })).toBe("NOT_ENCRYPTED");
    expect(await code({ meta: JSON.stringify({ mime: "image/png" }) })).toBe("NOT_ENCRYPTED");
    expect(await code({ thumb: "A".repeat(MAX_SEALED_THUMB_CHARS + 4) })).toBe("IMAGE_TOO_LARGE");
    await expect(env.DB.prepare("SELECT id FROM memos").first()).resolves.toBeNull();
  });
});

describe("image endpoint authentication", () => {
  beforeEach(async () => {
    await create([await sealedImage(notebook.keys, MEMO_ID, "thumb-auth-image", ORIGINAL)]);
  });

  it("refuses a request without a session cookie", async () => {
    const response = await call(getImage, "/api/images/thumb-auth-image", { params: { id: "thumb-auth-image" } });
    expect(response.status).toBe(401);
    expect(response.headers.get("Clear-Site-Data")).toBe('"cache"');
  });

  it("refuses a cookie minted before a passcode change", async () => {
    const state = await configuredAuthState(appEnv);
    expect(await changePasscodeAtomically(appEnv, state!, await passcodeRecord(notebook.notebookKey))).not.toBeNull();
    expect((await image("thumb-auth-image", "thumb")).status).toBe(401);
  });

  it("answers 404 for an unknown image only to an authenticated caller", async () => {
    expect((await image("thumb-missing")).status).toBe(404);
  });

  it("serves nothing before the notebook is encrypted", async () => {
    await env.DB.prepare("DELETE FROM e2ee_state").run();
    const response = await image("thumb-auth-image");
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "E2EE_SETUP_REQUIRED" });
  });
});
