import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { onRequestPost as login } from "../functions/api/auth/login";
import { onRequestGet as authStatus } from "../functions/api/auth/status";
import { onRequestGet as bootstrap } from "../functions/api/bootstrap";
import { onRequestGet as backup } from "../functions/api/e2ee/backup";
import { onRequestPost as begin } from "../functions/api/e2ee/begin";
import { onRequestPost as complete } from "../functions/api/e2ee/complete";
import { onRequestGet as getImage, onRequestPut as putImage } from "../functions/api/e2ee/image/[id]";
import { onRequestPost as sealMemos } from "../functions/api/e2ee/memos";
import { onRequestGet as pending } from "../functions/api/e2ee/pending";
import { onRequestGet as state } from "../functions/api/e2ee/state";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { onRequestGet as sync } from "../functions/api/sync";
import type { MemoJson } from "../functions/api/_utils/memos";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";
import { memoKeyOf, openImageMeta, openTagPath, sealTagPath, tagIdOf, unwrapNotebookKey } from "../src/lib/e2ee";
import { appEnv, call, clearDatabase, context, cookieHeader, fakeSealed, newNotebook, openText, ORIGIN, sealedImage, sealText, syncCounter } from "./notebook";

const PASSCODE = "2468";
// scripts/hash-password.mjs output for that passcode.
const PASSCODE_HASH = "pbkdf2_sha256$100000$TVh2XScglI00FfAJLGo8hQ$JXYxwXBPyeBTRFnYTnPTNjgqCsgmJR770BqqETkAqQE";
const ENC_KEY = "0123456789abcdef".repeat(4);
const DATE = "2026-07-13T00:00:00.000Z";

/** The row format of releases that encrypted on the server. */
async function serverSealed(text: string): Promise<string> {
  const raw = Uint8Array.from(ENC_KEY.match(/../g)!, (hex) => parseInt(hex, 16));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  return `enc1:${btoa(String.fromCharCode(...iv, ...sealed))}`;
}

let cookie = "";

beforeEach(async () => {
  await clearDatabase();
  await env.DB.batch([
    env.DB.prepare("UPDATE sync_counter SET n = 3"),
    env.DB.prepare("INSERT INTO auth_state (id, password_hash, session_generation, updated_at) VALUES (1, ?, 3, ?)").bind(PASSCODE_HASH, DATE),
    env.DB
      .prepare("INSERT INTO memos (id, content, content_format, created_at, updated_at, seq) VALUES ('m-enc', ?, 'enc1', ?, ?, 1)")
      .bind(await serverSealed("sealed by the server #work"), DATE, DATE),
    env.DB
      .prepare("INSERT INTO memos (id, content, content_format, created_at, updated_at, deleted_at, seq) VALUES ('m-plain', 'never sealed', 'plain', ?, ?, ?, 2)")
      .bind(DATE, DATE, DATE),
    env.DB
      .prepare(
        `INSERT INTO memo_images (id, memo_id, mime, width, height, bytes, data_base64, thumb_mime, thumb_base64, created_at)
         VALUES ('photo', 'm-enc', 'image/png', 4, 3, 3, 'AQID', 'image/webp', 'CQg=', ?)`
      )
      .bind(DATE),
    env.DB.prepare("INSERT INTO tag_meta (path, pinned_at, updated_at, seq) VALUES ('work', ?, ?, 3)").bind(DATE, DATE)
  ]);
  const response = await call(login, "/api/auth/login", { body: { password: PASSCODE } });
  expect(response.status).toBe(200);
  await expect(response.clone().json()).resolves.toMatchObject({ mode: "legacy" });
  cookie = cookieHeader(response.headers.get("Set-Cookie")!);
});

async function codeOf(response: Response): Promise<string> {
  return ((await response.json()) as { code: string }).code;
}

const withKey: AppEnv = { ...appEnv, MEMO_ENC_KEY: ENC_KEY };

async function readPending(bindings: AppEnv = withKey) {
  const response = await pending(context(new Request(`${ORIGIN}/api/e2ee/pending`, { headers: { Cookie: cookie } }), {}, bindings) as AppContext);
  return (await response.json()) as {
    memos: { id: string; content: string }[];
    images: { id: string; memoId: string; mime: string; width: number; height: number; bytes: number }[];
    tags: { path: string; pinnedAt: string }[];
  };
}

describe("upgrading a notebook the server could read", () => {
  it("serves no data before the upgrade, only the way into it", async () => {
    for (const [handler, path] of [[bootstrap, "/api/bootstrap"], [sync, "/api/sync"]] as const) {
      const response = await call(handler, path, { cookie });
      expect(response.status).toBe(409);
      expect(await codeOf(response)).toBe("E2EE_SETUP_REQUIRED");
    }
    const write = await call(createMemo, "/api/memos", { cookie, body: { id: "early", content: fakeSealed() } });
    expect(await codeOf(write)).toBe("E2EE_SETUP_REQUIRED");
    await expect((await call(authStatus, "/api/auth/status")).json()).resolves.toMatchObject({ mode: "legacy", kdf: null });
    await expect((await call(state, "/api/e2ee/state", { cookie })).json()).resolves.toEqual({
      mode: "legacy",
      remaining: { memos: 2, images: 1 },
      sealed: { memos: 0, images: 0 },
      keys: null
    });
  });

  it("hands its owner a readable copy first, and nobody else", async () => {
    const read = (headers: Record<string, string>) =>
      backup(context(new Request(`${ORIGIN}/api/e2ee/backup`, { headers }), {}, withKey) as AppContext);
    expect((await read({})).status).toBe(401);
    await expect((await read({ Cookie: cookie })).json()).resolves.toEqual({
      memos: [
        {
          id: "m-enc",
          content: "sealed by the server #work",
          createdAt: DATE,
          updatedAt: DATE,
          pinnedAt: null,
          deletedAt: null,
          images: [{ id: "photo", mime: "image/png", width: 4, height: 3 }]
        },
        { id: "m-plain", content: "never sealed", createdAt: DATE, updatedAt: DATE, pinnedAt: null, deletedAt: DATE, images: [] }
      ],
      tags: [{ path: "work", pinnedAt: DATE }],
      total: 2,
      whole: true,
      nextAfter: null
    });
    expect((await call(getImage, "/api/e2ee/image/photo", { cookie, params: { id: "photo" } })).status).toBe(200);
  });

  it("needs the current passcode, not just a session, to choose the keys", async () => {
    const { setup } = await newNotebook();
    expect((await call(begin, "/api/e2ee/begin", { body: { password: PASSCODE, setup } })).status).toBe(401);
    expect(await codeOf(await call(begin, "/api/e2ee/begin", { cookie, body: { password: "1357", setup } }))).toBe("WRONG_CURRENT_PASSCODE");
    await expect(env.DB.prepare("SELECT status FROM e2ee_state").first()).resolves.toBeNull();
  });

  it("seals text, images and tag names, then switches the passcode in one step", async () => {
    const notebook = await newNotebook();
    const { keys } = notebook;
    const inbox = notebook.setup.sealedInbox;
    expect((await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup: notebook.setup } })).status).toBe(200);
    // Nothing is sealed yet, so starting over (a closed tab) is still fine.
    expect((await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup: notebook.setup } })).status).toBe(200);

    const work = await readPending();
    expect(work.memos).toEqual([
      { id: "m-enc", content: "sealed by the server #work" },
      { id: "m-plain", content: "never sealed" }
    ]);
    expect(work.images).toEqual([{ id: "photo", memoId: "m-enc", mime: "image/png", width: 4, height: 3, bytes: 3 }]);
    expect(work.tags).toEqual([{ path: "work", pinnedAt: DATE }]);

    const readable = await call(sealMemos, "/api/e2ee/memos", { cookie, body: { inbox, memos: work.memos } });
    expect(await codeOf(readable)).toBe("NOT_ENCRYPTED");
    const memos = await Promise.all(work.memos.map(async ({ id, content }) => ({ id, content: await sealText(keys, id, content) })));
    const first = await call(sealMemos, "/api/e2ee/memos", { cookie, body: { inbox, memos } });
    await expect(first.json()).resolves.toEqual({ sealed: 2 });
    // A repeated page (its answer was lost) changes nothing.
    const replay = await call(sealMemos, "/api/e2ee/memos", { cookie, body: { inbox, memos: [{ id: "m-enc", content: fakeSealed() }] } });
    await expect(replay.json()).resolves.toEqual({ sealed: 0 });

    // The keys can no longer be swapped: these rows would be lost.
    const swap = await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup: (await newNotebook()).setup } });
    expect(await codeOf(swap)).toBe("E2EE_IN_PROGRESS");
    // Another device can carry on with the passcode chosen at the start.
    const resumed = (await (await call(state, "/api/e2ee/state", { cookie })).json()) as {
      mode: string;
      remaining: unknown;
      keys: { wrappedKey: string };
    };
    expect(resumed).toMatchObject({ mode: "migrating", remaining: { memos: 0, images: 1 } });
    await expect(unwrapNotebookKey(notebook.passcode.wrap, "passcode", resumed.keys.wrappedKey)).resolves.toEqual(notebook.notebookKey);

    // An image is still readable: not done, and the old passcode still signs in.
    const early = await call(complete, "/api/e2ee/complete", { cookie, body: { inbox, tags: [] } });
    expect(await codeOf(early)).toBe("E2EE_NOT_FINISHED");
    expect((await call(login, "/api/auth/login", { body: { password: PASSCODE } })).status).toBe(200);

    const image = await call(getImage, "/api/e2ee/image/photo", { cookie, params: { id: "photo" } });
    await expect(image.json()).resolves.toEqual({ data: "AQID", thumb: "CQg=", thumbMime: "image/webp" });
    const { id: _id, ...sealed } = await sealedImage(keys, "m-enc", "photo", [1, 2, 3], [9, 8]);
    expect((await call(putImage, "/api/e2ee/image/photo", { method: "PUT", cookie, params: { id: "photo" }, body: { inbox, ...sealed } })).status).toBe(200);
    expect((await call(getImage, "/api/e2ee/image/photo", { cookie, params: { id: "photo" } })).status).toBe(404);

    const before = await env.DB.prepare("SELECT n, sync_epoch FROM sync_counter").first<{ n: number; sync_epoch: string }>();
    const tagId = await tagIdOf(keys, "work");
    const finished = await call(complete, "/api/e2ee/complete", {
      cookie,
      body: { inbox, tags: [{ id: tagId, sealedPath: await sealTagPath(keys, tagId, "work"), pinnedAt: DATE }] }
    });
    expect(finished.status).toBe(200);
    const fresh = cookieHeader(finished.headers.get("Set-Cookie")!);

    // The old passcode and the old session are over; the new proof signs in.
    expect((await call(sync, "/api/sync", { cookie })).status).toBe(401);
    expect(await codeOf(await call(login, "/api/auth/login", { body: { password: PASSCODE } }))).toBe("CLIENT_OUTDATED");
    expect((await call(login, "/api/auth/login", { body: { proof: notebook.setup.proof } })).status).toBe(200);

    const after = await env.DB.prepare("SELECT n, sync_epoch FROM sync_counter").first<{ n: number; sync_epoch: string }>();
    expect(after!.n).toBe(before!.n + 1);
    // Devices with a copy from before throw it away and load everything again.
    expect(after!.sync_epoch).not.toBe(before!.sync_epoch);

    const page = (await (await call(bootstrap, "/api/bootstrap", { cookie: fresh })).json()) as {
      memos: MemoJson[];
      tags: { id: string; sealedPath: string }[];
    };
    const byId = new Map(page.memos.map((memo) => [memo.id, memo]));
    await expect(openText(keys, byId.get("m-enc")!)).resolves.toBe("sealed by the server #work");
    await expect(openText(keys, byId.get("m-plain")!)).resolves.toBe("never sealed");
    // An upgrade is not an edit.
    expect(byId.get("m-enc")).toMatchObject({ seq: 1, createdAt: DATE, updatedAt: DATE });
    await expect(openImageMeta(await memoKeyOf(keys, "m-enc"), "photo", byId.get("m-enc")!.images[0].meta)).resolves.toMatchObject({
      mime: "image/png"
    });
    await expect(openTagPath(keys, page.tags[0].id, page.tags[0].sealedPath)).resolves.toBe("work");

    // Nothing readable is left anywhere in the database.
    const dump = JSON.stringify([
      (await env.DB.prepare("SELECT * FROM memos").all()).results,
      (await env.DB.prepare("SELECT * FROM memo_images").all()).results,
      (await env.DB.prepare("SELECT * FROM tag_meta").all()).results
    ]);
    await expect(
      env.DB.prepare("SELECT data_base64, thumb_base64, hex(substr(data, 1, 1)) AS data, hex(substr(thumb, 1, 1)) AS thumb FROM memo_images").all()
    ).resolves.toMatchObject({ results: [{ data_base64: "", thumb_base64: null, data: "01", thumb: "01" }] });
    for (const trace of ["never sealed", "enc1:", "work", "AQID", "image/png", "image/webp"]) expect(dump).not.toContain(trace);
  });

  it("turns away every step taken with keys that were replaced", async () => {
    const mine = await newNotebook();
    const theirs = await newNotebook();
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup: mine.setup } });
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup: theirs.setup } });
    const memos = [{ id: "m-enc", content: await sealText(mine.keys, "m-enc", "x") }];
    const { id: _id, ...image } = await sealedImage(mine.keys, "m-enc", "photo", [1, 2, 3], [9, 8]);
    const steps = (inbox: string | undefined) => [
      call(sealMemos, "/api/e2ee/memos", { cookie, body: { inbox, memos } }),
      call(putImage, "/api/e2ee/image/photo", { method: "PUT", cookie, params: { id: "photo" }, body: { inbox, ...image } }),
      call(complete, "/api/e2ee/complete", { cookie, body: { inbox, tags: [] } })
    ];
    for (const inbox of [mine.setup.sealedInbox, undefined]) {
      for (const answer of await Promise.all(steps(inbox))) expect([answer.status, await codeOf(answer)]).toEqual([409, "E2EE_REPLACED"]);
    }
    expect(await readPending()).toMatchObject({ memos: [{ id: "m-enc" }, { id: "m-plain" }], images: [{ id: "photo" }] });
  });

  it("signs in with the new passcode's proof while it runs, and says what the proof is made from", async () => {
    const { setup } = await newNotebook();
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup } });
    await expect((await call(authStatus, "/api/auth/status", {})).json()).resolves.toMatchObject({ mode: "migrating", kdf: setup.kdf });
    const answer = await call(login, "/api/auth/login", { body: { proof: setup.proof } });
    await expect(answer.json()).resolves.toEqual({ ok: true, mode: "migrating" });
    expect((await call(state, "/api/e2ee/state", { cookie: cookieHeader(answer.headers.get("Set-Cookie")!) })).status).toBe(200);
    expect((await call(login, "/api/auth/login", { body: { proof: (await newNotebook()).setup.proof } })).status).toBe(401);
  });

  it("finishes at once for a notebook with nothing in it", async () => {
    await env.DB.batch(["memos", "memo_images", "tag_meta"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
    const { setup } = await newNotebook();
    expect(await codeOf(await call(complete, "/api/e2ee/complete", { cookie, body: { tags: [] } }))).toBe("E2EE_NOT_FINISHED");
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup } });
    const before = await syncCounter();
    expect((await call(complete, "/api/e2ee/complete", { cookie, body: { inbox: setup.sealedInbox, tags: [] } })).status).toBe(200);
    expect(await syncCounter()).toBe(before + 1);
  });

  it("stages encrypted pins on D1 and refuses incomplete or duplicate sets without discarding the originals", async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM memos"),
      env.DB.prepare("DELETE FROM memo_images"),
      env.DB.prepare("INSERT INTO tag_meta (path, pinned_at, updated_at, seq) VALUES ('notes', ?, ?, 3)").bind(DATE, DATE)
    ]);
    const { setup, keys } = await newNotebook();
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup } });
    const pin = async (path: string) => {
      const id = await tagIdOf(keys, path);
      return { id, sealedPath: await sealTagPath(keys, id, path), pinnedAt: DATE };
    };
    const [work, notes] = await Promise.all([pin("work"), pin("notes")]);
    const post = (tagPage: number, tag: typeof work, moreTags = false) =>
      call(complete, "/api/e2ee/complete", { cookie, body: { inbox: setup.sealedInbox, tagPage, pageTags: [tag], moreTags } });
    expect((await post(1, work)).status).toBe(409);
    expect((await post(0, notes, true)).status).toBe(200);
    expect((await post(0, notes, true)).status).toBe(200);
    expect((await post(1, notes)).status).toBe(409);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tag_meta WHERE sealed_path IS NULL").first("n")).toBe(2);
    expect((await post(1, work)).status).toBe(200);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM tag_meta WHERE sealed_path IS NOT NULL").first("n")).toBe(2);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM app_settings WHERE key GLOB 'e2ee-tags:*'").first("n")).toBe(0);
  });

  it("stops, rather than losing text, when the old server key is missing or wrong", async () => {
    const { setup } = await newNotebook();
    await call(begin, "/api/e2ee/begin", { cookie, body: { password: PASSCODE, setup } });
    await expect(readPending({ ...appEnv, MEMO_ENC_KEY: undefined })).rejects.toThrow("MEMO_ENC_KEY is missing");
    await expect(readPending({ ...appEnv, MEMO_ENC_KEY: "f".repeat(64) })).rejects.toThrow("could not be decrypted");
  });
});
