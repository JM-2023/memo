// Images as bytes in D1 (migration 0009): new rows, rows an earlier release
// wrote as base64, and the step that turns the second kind into the first.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE64_IMAGES_LEFT_SQL,
  bytesToBase64,
  convertNextImage,
  dataPieces,
  storedImageSql,
  thumbHex
} from "../functions/api/_utils/imageBytes";
import { base64Bytes } from "../functions/api/_utils/memos";
import { onRequestPut as sealImageStep } from "../functions/api/e2ee/image/[id]";
import { onRequestGet as exportBackup } from "../functions/api/export";
import { onRequestGet as getImage } from "../functions/api/images/[id]";
import { onRequestPost as importBackup } from "../functions/api/import";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { onRequestGet as sync } from "../functions/api/sync";
import { MAX_SEALED_IMAGE_CHARS, MAX_SEALED_THUMB_CHARS } from "../src/lib/sealed";
import { appEnv, call, clearDatabase, context, fakeSealed, ORIGIN, signedInNotebook, storeAsBase64, syncCounter } from "./notebook";

/** D1's documented ceiling for one string, one BLOB and one row; the local D1 is more lenient. */
const D1_VALUE_BYTES = 2_000_000;
const DATE = "2026-07-16T00:00:00.000Z";

interface TestImage {
  id: string;
  data: string;
  meta: string;
  thumb?: string;
}

let cookie = "";

beforeEach(async () => {
  await clearDatabase();
  cookie = (await signedInNotebook()).cookie;
});

/** Base64 of random bytes that passes for a sealed image. */
function sealedBytes(chars: number): string {
  const bytes = new Uint8Array((chars / 4) * 3);
  for (let start = 0; start < bytes.length; start += 65_536) crypto.getRandomValues(bytes.subarray(start, start + 65_536));
  bytes[0] = 1;
  return bytesToBase64(bytes);
}

function image(id: string, chars = 400, thumbChars: number | null = 80): TestImage {
  return { id, data: sealedBytes(chars), meta: fakeSealed(), ...(thumbChars ? { thumb: sealedBytes(thumbChars) } : {}) };
}

async function create(memoId: string, images: TestImage[]): Promise<void> {
  expect((await call(createMemo, "/api/memos", { cookie, body: { id: memoId, content: fakeSealed(), images } })).status).toBe(200);
}

/** The statement the release before binary columns stores an image with. */
function insertedByPreviousRelease(memoId: string, { id, data, meta, thumb }: TestImage): D1PreparedStatement {
  return env.DB
    .prepare(
      `INSERT INTO memo_images (id, memo_id, ord, mime, bytes, format, sealed_meta, data_base64, thumb_base64, created_at)
       SELECT ?, ?, 0, 'application/octet-stream', ?, 'e2e1', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM memos WHERE id = ?)`
    )
    .bind(id, memoId, base64Bytes(data), meta, data, thumb ?? null, DATE, memoId);
}

async function served(id: string, size?: "thumb"): Promise<{ variant: string | null; data: string }> {
  const response = await call(getImage, `/api/images/${id}${size ? `?size=${size}` : ""}`, { cookie, params: { id } });
  expect(response.status).toBe(200);
  return { variant: response.headers.get("X-Image-Variant"), data: bytesToBase64(new Uint8Array(await response.arrayBuffer())) };
}

/** How a row is stored, without its content. */
function stored(id: string) {
  return env.DB
    .prepare(
      `SELECT typeof(data) AS data, length(data) AS data_bytes, length(thumb) AS thumb_bytes, length(data_base64) AS text_chars, thumb_base64 IS NULL AS no_thumb_text
       FROM memo_images WHERE id = ?`
    )
    .bind(id)
    .first();
}

const asBytes = (item: TestImage) => ({
  data: "blob",
  data_bytes: base64Bytes(item.data),
  thumb_bytes: item.thumb ? base64Bytes(item.thumb) : null,
  text_chars: 0,
  no_thumb_text: 1
});

/** One heartbeat sync, with what it leaves for after the answer. Returns how much that was. */
async function heartbeat(): Promise<number> {
  const after: Promise<unknown>[] = [];
  expect((await call(sync, `/api/sync?since=${await syncCounter()}`, { cookie, after })).status).toBe(200);
  await Promise.all(after);
  return after.length;
}

async function base64Left(): Promise<number> {
  return (await env.DB.prepare("SELECT COUNT(*) AS n FROM memo_images WHERE data IS NULL").first<number>("n"))!;
}

describe("images stored as bytes", () => {
  it("keeps bytes, not base64, and serves what was uploaded", async () => {
    const [both, alone] = [image("both"), image("alone", 400, null)];
    await create("memo", [both, alone]);
    await expect(stored("both")).resolves.toEqual(asBytes(both));
    await expect(stored("alone")).resolves.toEqual(asBytes(alone));
    await expect(served("both")).resolves.toEqual({ variant: "original", data: both.data });
    await expect(served("both", "thumb")).resolves.toEqual({ variant: "preview", data: both.thumb });
    await expect(served("alone", "thumb")).resolves.toEqual({ variant: "original", data: alone.data });
  });

  it("carries the largest image an upload may hold without passing D1's limits", async () => {
    const largest = image("largest", MAX_SEALED_IMAGE_CHARS, MAX_SEALED_THUMB_CHARS);
    for (const bound of [...dataPieces(largest.data), thumbHex(largest.thumb!)!]) expect(bound.length).toBeLessThanOrEqual(D1_VALUE_BYTES);
    await create("memo", [largest]);
    const row = await env.DB
      .prepare(
        `SELECT octet_length(data) + octet_length(thumb) AS row_bytes, length(hex_head) AS head, length(hex_tail) AS tail
         FROM (SELECT data, thumb, ${storedImageSql("data", "data_base64")} FROM memo_images)`
      )
      .first<{ row_bytes: number; head: number; tail: number }>();
    for (const size of Object.values(row!)) expect(size).toBeLessThan(D1_VALUE_BYTES);
    expect(row!.tail).toBeGreaterThan(0);
    expect((await served("largest")).data === largest.data).toBe(true);
    expect((await served("largest", "thumb")).data === largest.thumb).toBe(true);

    await storeAsBase64(largest);
    expect((await served("largest")).data === largest.data).toBe(true);
    await heartbeat();
    await expect(stored("largest")).resolves.toEqual(asBytes(largest));
    expect((await served("largest")).data === largest.data).toBe(true);
  });

  it("exports both kinds of row alike, and imports what it exported as bytes", async () => {
    const [bytes, text] = [image("bytes"), image("text")];
    await create("a", [bytes]);
    await create("b", []);
    await insertedByPreviousRelease("b", text).run();
    const page = (await (await call(exportBackup, "/api/export", { cookie })).json()) as { memos: { id: string; images: TestImage[] }[] };
    const images = page.memos.map((memo) => memo.images);
    expect(images).toEqual([bytes, text].map(({ id, data, meta }) => [{ id, data, meta }]));

    await env.DB.batch([env.DB.prepare("DELETE FROM memo_images"), env.DB.prepare("DELETE FROM memos")]);
    const restored = await call(importBackup, "/api/import", { cookie, body: { memos: page.memos } });
    await expect(restored.json()).resolves.toEqual({ imported: 2, skipped: 0, images: 2 });
    expect(await base64Left()).toBe(0);
    await expect(served("text")).resolves.toEqual({ variant: "original", data: text.data });
  });
});

describe("rows an earlier release wrote", () => {
  it("are served as they are, then converted one per sync, and then cost nothing", async () => {
    const images = [image("old-a"), image("old-b", 400, null), image("old-c")];
    await create("memo", []);
    for (const item of images) await insertedByPreviousRelease("memo", item).run();
    const everyImage = async () => {
      for (const item of images) {
        await expect(served(item.id)).resolves.toEqual({ variant: "original", data: item.data });
        await expect(served(item.id, "thumb")).resolves.toEqual(
          item.thumb ? { variant: "preview", data: item.thumb } : { variant: "original", data: item.data }
        );
      }
    };
    await everyImage();

    const before = await syncCounter();
    for (const left of [2, 1, 0]) {
      expect(await heartbeat()).toBe(1);
      expect(await base64Left()).toBe(left);
      await everyImage();
    }
    for (const item of images) await expect(stored(item.id)).resolves.toEqual(asBytes(item));
    // Not an edit: no other device has anything to fetch.
    expect(await syncCounter()).toBe(before);

    expect(await heartbeat()).toBe(0);
    const check = await env.DB.prepare(`SELECT ${BASE64_IMAGES_LEFT_SQL} AS more`).all();
    expect(check.results).toEqual([{ more: 0 }]);
    // The look into the empty index, not a row per image.
    expect(check.meta.rows_read).toBeLessThanOrEqual(1);
  });

  it("are not converted for a request without a session", async () => {
    await create("memo", []);
    await insertedByPreviousRelease("memo", image("old")).run();
    const after: Promise<unknown>[] = [];
    expect((await call(sync, "/api/sync", { after })).status).toBe(401);
    expect(after).toEqual([]);
    expect(await base64Left()).toBe(1);
  });

  it("stay as they were when a step fails, and the sync that carried it has answered", async () => {
    const old = image("old");
    await create("memo", []);
    await insertedByPreviousRelease("memo", old).run();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const after: Promise<unknown>[] = [];
    const failing = racing(() => Promise.reject(new Error("D1_ERROR: database or disk is full: SQLITE_FULL")));
    const request = new Request(`${ORIGIN}/api/sync`, { headers: { Cookie: cookie } });
    expect((await sync(context(request, {}, { ...appEnv, DB: failing }, after))).status).toBe(200);
    await Promise.all(after);
    expect(log).toHaveBeenCalledOnce();
    await expect(served("old")).resolves.toEqual({ variant: "original", data: old.data });
    expect(await base64Left()).toBe(1);
  });
});

/** The test database, except that `race` runs between a conversion's read and its write. */
function racing(race: () => Promise<unknown>): D1Database {
  return {
    prepare(sql: string) {
      const statement = env.DB.prepare(sql);
      if (!/^\s*UPDATE memo_images/.test(sql)) return statement;
      return { bind: (...values: unknown[]) => ({ run: async () => (await race(), statement.bind(...values).run()) }) };
    },
    batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    withSession: (constraint: string) => env.DB.withSession(constraint)
  } as unknown as D1Database;
}

describe("a conversion that something else overtakes", () => {
  const old = image("raced");
  const replacement = image("raced");

  beforeEach(async () => {
    await create("memo", []);
    await insertedByPreviousRelease("memo", old).run();
  });

  const remove = () => env.DB.prepare("DELETE FROM memo_images WHERE id = 'raced'");

  it("does not bring back an image that was deleted", async () => {
    await convertNextImage(racing(() => remove().run()));
    await expect(stored("raced")).resolves.toBeNull();
  });

  it("leaves an image stored anew under the same id alone, as text or as bytes", async () => {
    await convertNextImage(racing(() => env.DB.batch([remove(), insertedByPreviousRelease("memo", replacement)])));
    await expect(served("raced")).resolves.toEqual({ variant: "original", data: replacement.data });
    await expect(served("raced", "thumb")).resolves.toEqual({ variant: "preview", data: replacement.thumb });
    expect(await base64Left()).toBe(1);

    const again = image("raced");
    await convertNextImage(
      racing(async () => {
        await env.DB.batch([remove(), env.DB.prepare("DELETE FROM memos")]);
        await create("memo", [again]);
      })
    );
    await expect(stored("raced")).resolves.toEqual(asBytes(again));
    await expect(served("raced")).resolves.toEqual({ variant: "original", data: again.data });
  });

  it("does not mix a new preview with an old original", async () => {
    await convertNextImage(racing(() => env.DB.prepare("UPDATE memo_images SET thumb_base64 = ?").bind(replacement.thumb).run()));
    await expect(served("raced", "thumb")).resolves.toEqual({ variant: "preview", data: replacement.thumb });
    await expect(served("raced")).resolves.toEqual({ variant: "original", data: old.data });
    expect(await base64Left()).toBe(1);
  });

  it("changes nothing the second time when two requests convert the same row", async () => {
    await convertNextImage(racing(() => convertNextImage(env.DB)));
    await expect(stored("raced")).resolves.toEqual(asBytes(old));
    await expect(served("raced")).resolves.toEqual({ variant: "original", data: old.data });
    await expect(served("raced", "thumb")).resolves.toEqual({ variant: "preview", data: old.thumb });
  });
});

describe("a notebook that is still being encrypted", () => {
  const sealed = image("photo");
  const inbox = "e2e1:inbox";
  const status = (value: string) => env.DB.prepare("UPDATE e2ee_state SET status = ?, sealed_inbox = ?").bind(value, inbox).run();

  beforeEach(async () => {
    await create("memo", []);
    await env.DB
      .prepare("INSERT INTO memo_images (id, memo_id, mime, width, height, bytes, data_base64, created_at) VALUES ('photo', 'memo', 'image/png', 1, 1, 3, 'AQID', ?)")
      .bind(DATE)
      .run();
    await status("migrating");
  });

  it("keeps readable images out of the conversion, and stores the sealed copy as bytes", async () => {
    await convertNextImage(env.DB);
    await expect(env.DB.prepare("SELECT data, data_base64 FROM memo_images").first()).resolves.toEqual({ data: null, data_base64: "AQID" });
    const { id: _id, ...body } = sealed;
    const put = await call(sealImageStep, "/api/e2ee/image/photo", { method: "PUT", cookie, params: { id: "photo" }, body: { inbox, ...body } });
    await expect(put.json()).resolves.toEqual({ sealed: 1 });
    await expect(stored("photo")).resolves.toEqual(asBytes(sealed));
    await status("active");
    await expect(served("photo")).resolves.toEqual({ variant: "original", data: sealed.data });
  });

  it("does not put a readable image back over its sealed copy", async () => {
    const seal = env.DB
      .prepare("UPDATE memo_images SET data_base64 = ?, thumb_base64 = ?, sealed_meta = ?, format = 'e2e1' WHERE id = 'photo'")
      .bind(sealed.data, sealed.thumb, sealed.meta);
    // As if the row had passed for a sealed one when it was read.
    await env.DB.prepare("UPDATE memo_images SET format = 'e2e1'").run();
    await convertNextImage(racing(() => seal.run()));
    await status("active");
    await expect(served("photo")).resolves.toEqual({ variant: "original", data: sealed.data });
    // What the earlier release sealed is converted like any other row of its.
    expect(await heartbeat()).toBe(1);
    await expect(stored("photo")).resolves.toEqual(asBytes(sealed));
  });
});
