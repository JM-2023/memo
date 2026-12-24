import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MemoJson } from "../functions/api/_utils/memos";
import type { AppContext } from "../functions/api/_utils/types";
import { onRequestDelete as revoke, onRequestPut as updateAccess } from "../functions/api/access/[id]";
import { onRequestGet as listShares, onRequestPost as changeShares } from "../functions/api/access/[id]/shares";
import { onRequestGet as listAccess, onRequestPost as createAccess } from "../functions/api/access/index";
import { onRequestGet as agentImage } from "../functions/api/agent/images/[id]";
import { onRequestDelete as agentTrash, onRequestPut as agentEdit } from "../functions/api/agent/memos/[id]";
import { onRequestPost as agentFetch } from "../functions/api/agent/memos/fetch";
import { onRequestGet as agentIndex, onRequestPost as agentCreate } from "../functions/api/agent/memos/index";
import { onRequestGet as agentSession } from "../functions/api/agent/session";
import { onRequestPut as updateMemo } from "../functions/api/memos/[id]";
import { onRequestPost as createMemo } from "../functions/api/memos/index";
import { onRequestGet as sync } from "../functions/api/sync";
import {
  accessSecret,
  importMemoKey,
  memoKeyBytes,
  openBundle,
  openMemoText,
  openSharedMemoKey,
  randomBytes,
  sealAccessRecord,
  sealBundle,
  sealMemoText,
  sealToInbox,
  shareMemoKey,
  toBase64,
  type AccessSecret
} from "../src/lib/e2ee";
import { call, clearDatabase, openText, sealedImage, sealText, signedInNotebook, storeAsBase64, type CallOptions, type TestNotebook } from "./notebook";

let cookie = "";
let notebook: TestNotebook;

beforeEach(async () => {
  await clearDatabase();
  const signedIn = await signedInNotebook();
  notebook = signedIn;
  cookie = signedIn.cookie;
});

interface TestAccess {
  id: string;
  secret: AccessSecret;
  bearer: string;
  rev: number;
}

const RULES = {
  readScope: "none",
  canImages: false,
  canCreate: false,
  editScope: "none",
  trashScope: "none",
  dailyWrites: null as number | null,
  expiresAt: null as string | null
};

async function issue(rules: Partial<typeof RULES>, id = "assistant"): Promise<TestAccess> {
  const secret = await accessSecret(randomBytes(32));
  const response = await call(createAccess, "/api/access", {
    cookie,
    body: {
      id,
      token: secret.token,
      rules: { ...RULES, ...rules },
      record: await sealAccessRecord(notebook.keys, id, { name: "Test" }),
      bundle: await sealBundle(secret.open, id, { v: 1, name: "Test", policy: { read: "none" }, inbox: notebook.keys.inboxPublic })
    }
  });
  expect(response.status).toBe(200);
  return { id, secret, bearer: `${id}.${secret.token}`, rev: ((await response.json()) as { key: { rev: number } }).key.rev };
}

async function write(id: string, text: string, images: unknown[] = []): Promise<MemoJson> {
  const response = await call(createMemo, "/api/memos", { cookie, body: { id, content: await sealText(notebook.keys, id, text), images } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { memo: MemoJson }).memo;
}

async function share(access: TestAccess, memoIds: string[], remove: string[] = [], rev = access.rev): Promise<Response> {
  const seqs = new Map((await env.DB.prepare("SELECT id, seq FROM memos").all<{ id: string; seq: number }>()).results.map((row) => [row.id, row.seq]));
  const add = await Promise.all(
    memoIds.map(async (id) => ({ id, seq: seqs.get(id) ?? 1, key: await shareMemoKey(access.secret.open, access.id, id, await memoKeyBytes(notebook.keys, id)) }))
  );
  return call(changeShares, `/api/access/${access.id}/shares`, { cookie, params: { id: access.id }, body: { rev, add, remove } });
}

/** A new memo as an assistant that cannot read would send it. */
async function draft(access: TestAccess, id: string, text: string) {
  const key = randomBytes(32);
  return {
    id,
    content: await sealMemoText(await importMemoKey(key), id, text),
    sealedKey: await sealToInbox(notebook.keys.inboxPublic, id, key),
    share: await shareMemoKey(access.secret.open, access.id, id, key)
  };
}

type Handler = (context: AppContext) => Promise<Response>;

async function agent<T>(handler: Handler, path: string, access: TestAccess, options: CallOptions = {}): Promise<{ status: number; body: T & { code?: string } }> {
  const response = await call(handler, path, { bearer: access.bearer, ...options });
  return { status: response.status, body: (await response.json()) as T & { code?: string } };
}

const readable = async (access: TestAccess) =>
  (await agent<{ memos: [string, number][] }>(agentIndex, "/api/agent/memos", access)).body.memos.map(([id]) => id).sort();
const fetchMemos = (access: TestAccess, ids: string[]) =>
  agent<{ memos: (MemoJson & { share: string | null; own: boolean })[]; more: string[] }>(agentFetch, "/api/agent/memos/fetch", access, { body: { ids } });
const edit = (access: TestAccess, id: string, body: unknown) =>
  agent<{ seq: number }>(agentEdit, `/api/agent/memos/${id}`, access, { method: "PUT", params: { id }, body });
const trash = (access: TestAccess, id: string, seq: number) =>
  agent<{ seq: number }>(agentTrash, `/api/agent/memos/${id}?expectedSeq=${seq}`, access, { method: "DELETE", params: { id } });
const create = (access: TestAccess, body: unknown) => agent<{ id: string; seq: number; idempotent?: boolean }>(agentCreate, "/api/agent/memos", access, { body });

describe("an access key is its own way in", () => {
  it("opens its bundle, and neither side's credentials work on the other", async () => {
    const access = await issue({ canCreate: true });
    const session = await agent<{ bundle: string; writesLeft: number | null }>(agentSession, "/api/agent/session", access);
    expect(session.status).toBe(200);
    await expect(openBundle(access.secret.open, access.id, session.body.bundle)).resolves.toMatchObject({ inbox: notebook.keys.inboxPublic });
    expect(session.body.writesLeft).toBeNull();

    expect((await call(sync, "/api/sync", { bearer: access.bearer })).status).toBe(401);
    expect((await call(listAccess, "/api/access", { bearer: access.bearer })).status).toBe(401);
    expect((await call(agentSession, "/api/agent/session", { cookie })).status).toBe(401);
    const other = await accessSecret(randomBytes(32));
    expect((await call(agentSession, "/api/agent/session", { bearer: `${access.id}.${other.token}` })).status).toBe(401);
  });

  it("stops at once when paused, expired or revoked", async () => {
    const access = await issue({ readScope: "all" });
    const set = (body: unknown) => call(updateAccess, `/api/access/${access.id}`, { method: "PUT", cookie, params: { id: access.id }, body });
    const codeNow = async () => (await agent(agentSession, "/api/agent/session", access)).body.code;
    expect(await codeNow()).toBeUndefined();
    expect((await set({ paused: true, expectedRev: access.rev })).status).toBe(200);
    expect(await codeNow()).toBe("ACCESS_KEY_PAUSED");
    expect((await set({ paused: false, expectedRev: access.rev })).status).toBe(409);
    expect(await codeNow()).toBe("ACCESS_KEY_PAUSED");
    expect((await set({ paused: false, expectedRev: access.rev + 1 })).status).toBe(200);
    expect(await codeNow()).toBeUndefined();
    await env.DB.prepare("UPDATE access_keys SET expires_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").bind(access.id).run();
    expect(await codeNow()).toBe("ACCESS_KEY_EXPIRED");
    expect((await call(revoke, `/api/access/${access.id}`, { method: "DELETE", cookie, params: { id: access.id } })).status).toBe(200);
    expect(await codeNow()).toBe("ACCESS_KEY_INVALID");
  });

  it("refuses rules that contradict themselves", async () => {
    const body = async (rules: Record<string, unknown>) => ({
      id: "odd",
      token: (await accessSecret(randomBytes(32))).token,
      rules: { ...RULES, ...rules },
      record: await sealText(notebook.keys, "x", "x"),
      bundle: await sealText(notebook.keys, "x", "x")
    });
    for (const rules of [{ editScope: "own" }, { trashScope: "readable" }, { canImages: true }, { dailyWrites: 0 }, { readScope: "some" }]) {
      expect((await call(createAccess, "/api/access", { cookie, body: await body(rules) })).status).toBe(400);
    }
  });
});

describe("write-only", () => {
  it("adds memos only the owner can open, and reads nothing", async () => {
    await write("secret", "the owner's secret");
    const access = await issue({ canCreate: true });
    const added = await create(access, { ...(await draft(access, "from-ai", "an idea #inbox")), share: undefined });
    expect(added.status).toBe(200);
    // A lost answer is retried with the same id, once written it is not written twice.
    expect((await create(access, { ...(await draft(access, "from-ai", "an idea #inbox")), share: undefined })).body).toMatchObject({
      seq: added.body.seq,
      idempotent: true
    });

    for (const response of [
      await agent(agentIndex, "/api/agent/memos", access),
      await fetchMemos(access, ["secret", "from-ai"]),
      await edit(access, "from-ai", { expectedSeq: added.body.seq, content: await sealText(notebook.keys, "x", "x") }),
      await trash(access, "from-ai", added.body.seq)
    ]) {
      expect(response.status).toBe(403);
      expect(response.body.code).toBe("ACCESS_DENIED");
    }

    const page = (await (await call(sync, "/api/sync", { cookie })).json()) as { memos: MemoJson[] };
    const memo = page.memos.find((item) => item.id === "from-ai")!;
    expect(memo.origin).toBe(access.id);
    await expect(openText(notebook.keys, memo)).resolves.toBe("an idea #inbox");
  });

  it("refuses readable text and a memo the owner could not open", async () => {
    const access = await issue({ canCreate: true });
    const good = await draft(access, "bad", "text");
    expect((await create(access, { ...good, content: "readable" })).body.code).toBe("NOT_ENCRYPTED");
    expect((await create(access, { ...good, sealedKey: undefined })).body.code).toBe("NOT_ENCRYPTED");
    expect((await create(access, { ...good, content: `e2e1:${"A".repeat(200_000)}` })).body.code).toBe("MEMO_CONTENT_TOO_LONG");
  });

  it("counts writes against the daily limit, not failed attempts", async () => {
    const access = await issue({ canCreate: true, dailyWrites: 2 });
    const taken = await write("taken", "x");
    expect((await create(access, await draft(access, taken.id, "x"))).status).toBe(409);
    const adds = await Promise.all([1, 2, 3, 4].map(async (n) => create(access, await draft(access, `n-${n}`, "x"))));
    expect(adds.map((add) => add.status).sort()).toEqual([200, 200, 429, 429]);
    expect((await agent<{ writesLeft: number }>(agentSession, "/api/agent/session", access)).body.writesLeft).toBe(0);
    // Tomorrow starts from zero.
    await env.DB.prepare("UPDATE access_keys SET writes_day = '2020-01-01' WHERE id = ?").bind(access.id).run();
    expect((await create(access, await draft(access, "n-5", "x"))).status).toBe(200);
  });
});

describe("only the memos the owner shared", () => {
  it("reads shared memos with their own keys, and nothing around them", async () => {
    await write("work-1", "plan #work");
    await write("diary", "dear diary");
    await write("work-2", "notes #work", [await sealedImage(notebook.keys, "work-2", "photo", [1, 2])]);
    const access = await issue({ readScope: "listed" });
    expect(await readable(access)).toEqual([]);
    expect((await share(access, ["work-1", "work-2", "no-such-memo"])).status).toBe(200);
    expect(await readable(access)).toEqual(["work-1", "work-2"]);

    const { body } = await fetchMemos(access, ["work-1", "work-2", "diary"]);
    expect(body.memos.map((memo) => memo.id).sort()).toEqual(["work-1", "work-2"]);
    const memo = body.memos.find((item) => item.id === "work-1")!;
    const key = await importMemoKey(await openSharedMemoKey(access.secret.open, access.id, memo.id, memo.share!));
    await expect(openMemoText(key, memo.id, memo.content)).resolves.toBe("plan #work");
    // That key opens that memo only.
    const diary = await env.DB.prepare("SELECT content FROM memos WHERE id = 'diary'").first<{ content: string }>();
    await expect(openMemoText(key, "diary", diary!.content)).rejects.toThrow();

    // Images are a separate permission: not even their number shows.
    expect(body.memos.every((item) => item.images.length === 0)).toBe(true);
    expect((await agent(agentImage, "/api/agent/images/photo", access, { params: { id: "photo" } })).body.code).toBe("ACCESS_DENIED");

    // Untagged: the owner's device takes it back.
    await share(access, [], ["work-1"]);
    expect(await readable(access)).toEqual(["work-2"]);
    expect((await fetchMemos(access, ["work-1"])).body.memos).toEqual([]);
    await expect((await call(listShares, "/api/access/assistant/shares", { cookie, params: { id: access.id } })).json()).resolves.toEqual({
      ids: ["work-2"]
    });
  });

  it("answers an unchanged notebook without listing it, and notices every kind of change", async () => {
    await write("a", "a");
    const access = await issue({ readScope: "listed" });
    const index = async (rev = "") =>
      (await agent<{ rev: string; unchanged?: boolean }>(agentIndex, `/api/agent/memos?rev=${rev}`, access)).body;
    let { rev } = await index();
    expect((await index(rev)).unchanged).toBe(true);
    await share(access, ["a"]);
    ({ rev } = await index(rev));
    expect((await index(rev)).unchanged).toBe(true);
    await write("b", "b");
    expect((await index(rev)).unchanged).toBeUndefined();
  });

  it("takes a memo back with the edit that changes its text, until a device has read the new one", async () => {
    const memo = await write("a", "plan #work");
    const [first, second] = [await issue({ readScope: "listed", editScope: "readable" }), await issue({ readScope: "listed" }, "other")];
    for (const access of [first, second]) await share(access, ["a"]);

    const pinned = await call(updateMemo, "/api/memos/a", { method: "PUT", cookie, params: { id: "a" }, body: { expectedSeq: memo.seq, pinned: true } });
    const { seq } = ((await pinned.json()) as { memoPatch: { seq: number } }).memoPatch;
    expect(await readable(first)).toEqual(["a"]);

    // An assistant's edit keeps its own access and ends everyone else's.
    const edited = await edit(first, "a", { expectedSeq: seq, content: await sealText(notebook.keys, "a", "plan, revised #work") });
    expect(edited.status).toBe(200);
    expect([await readable(first), await readable(second)]).toEqual([["a"], []]);

    const untagged = await call(updateMemo, "/api/memos/a", {
      method: "PUT",
      cookie,
      params: { id: "a" },
      body: { expectedSeq: edited.body.seq, content: await sealText(notebook.keys, "a", "private now") }
    });
    expect(untagged.status).toBe(200);
    expect(await readable(first)).toEqual([]);
    expect((await fetchMemos(first, ["a"])).body.memos).toEqual([]);
  });

  it("does not share a memo by a version of it that is gone", async () => {
    const memo = await write("a", "plan #work");
    const access = await issue({ readScope: "listed" });
    const key = await shareMemoKey(access.secret.open, access.id, "a", await memoKeyBytes(notebook.keys, "a"));
    await call(updateMemo, "/api/memos/a", {
      method: "PUT",
      cookie,
      params: { id: "a" },
      body: { expectedSeq: memo.seq, content: await sealText(notebook.keys, "a", "private now") }
    });
    const late = await call(changeShares, "/api/access/assistant/shares", {
      cookie,
      params: { id: access.id },
      body: { rev: access.rev, add: [{ id: "a", seq: memo.seq, key }] }
    });
    expect(late.status).toBe(200);
    expect(await readable(access)).toEqual([]);
  });

  it("does not share by rules that have been replaced", async () => {
    await write("a", "a");
    const access = await issue({ readScope: "listed" });
    await share(access, ["a"]);
    const updated = await call(updateAccess, `/api/access/${access.id}`, {
      method: "PUT",
      cookie,
      params: { id: access.id },
      body: {
        expectedRev: access.rev,
        rules: { ...RULES, readScope: "listed" },
        record: await sealAccessRecord(notebook.keys, access.id, {}),
        bundle: await sealBundle(access.secret.open, access.id, { v: 1, name: "", policy: {}, inbox: "" })
      }
    });
    // New rules start from nothing shared; a slower device still on the old ones is refused.
    await expect(updated.json()).resolves.toMatchObject({ key: { rev: access.rev + 1, shared: 0 } });
    expect((await share(access, ["a"])).status).toBe(409);
    expect(await readable(access)).toEqual([]);
    expect((await share(access, ["a"], [], access.rev + 1)).status).toBe(200);
    expect(await readable(access)).toEqual(["a"]);
  });

  it("rejects a stale or unversioned settings save without deleting the current shares", async () => {
    await write("a", "a");
    const access = await issue({ readScope: "listed" });
    const { id } = access;
    const record = await sealAccessRecord(notebook.keys, id, { name: "Current" });
    const bundle = await sealBundle(access.secret.open, id, { v: 1, name: "Current", policy: {}, inbox: "" });
    const save = (body: unknown) => call(updateAccess, `/api/access/${id}`, { method: "PUT", cookie, params: { id }, body });
    const snapshot = await env.DB.prepare("SELECT n AS cursor, sync_epoch AS syncEpoch FROM sync_counter WHERE id = 1").first<{ cursor: number; syncEpoch: string }>();
    if (!snapshot) throw new Error("Missing sync counter");
    const latest = { rules: { ...RULES, readScope: "listed" }, record, bundle, expectedRev: access.rev, snapshot };
    expect((await save(latest)).status).toBe(200);
    expect((await share(access, ["a"], [], access.rev + 1)).status).toBe(200);

    const obsolete = { rules: { ...RULES, readScope: "all" }, record: await sealAccessRecord(notebook.keys, id, { name: "Old" }), bundle };
    expect((await save(obsolete)).status).toBe(400);
    const stale = await save({ ...obsolete, expectedRev: access.rev });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({ code: "VERSION_CONFLICT" });
    const versioned = { ...obsolete, expectedRev: access.rev + 1 };
    expect((await save({ ...versioned, snapshot: { cursor: snapshot.cursor } })).status).toBe(400);
    expect((await save({ ...versioned, snapshot: { ...snapshot, syncEpoch: "different" } })).status).toBe(409);
    await write("b", "another device wrote this");
    expect((await save({ ...versioned, snapshot })).status).toBe(409);
    await expect((await call(listAccess, "/api/access", { cookie })).json()).resolves.toMatchObject({
      keys: [{ id, record, rev: access.rev + 1, readScope: "listed", shared: 1 }]
    });
    expect(await readable(access)).toEqual(["a"]);
    await call(revoke, `/api/access/${id}`, { method: "DELETE", cookie, params: { id } });
    expect((await save(latest)).status).toBe(404);
  });

  it("reads back its own memos and may change only those", async () => {
    const mine = await write("mine", "the owner's");
    const access = await issue({ readScope: "listed", canCreate: true, editScope: "own", trashScope: "own" });
    await share(access, ["mine"]);
    const added = await create(access, await draft(access, "its", "draft"));
    expect(await readable(access)).toEqual(["its", "mine"]);
    const fetched = (await fetchMemos(access, ["its", "mine"])).body.memos;
    expect(fetched.map((memo) => [memo.id, memo.own]).sort()).toEqual([
      ["its", true],
      ["mine", false]
    ]);

    const its = fetched.find((memo) => memo.id === "its")!;
    const key = await importMemoKey(await openSharedMemoKey(access.secret.open, access.id, "its", its.share!));
    const content = await sealMemoText(key, "its", "draft, improved");
    expect((await edit(access, "mine", { expectedSeq: mine.seq, content })).body.code).toBe("MEMO_NOT_FOUND");
    expect((await trash(access, "mine", mine.seq)).body.code).toBe("MEMO_NOT_FOUND");
    expect((await edit(access, "its", { expectedSeq: added.body.seq, content: "readable" })).body.code).toBe("NOT_ENCRYPTED");
    const edited = await edit(access, "its", { expectedSeq: added.body.seq, content });
    expect(edited.status).toBe(200);
    expect((await edit(access, "its", { expectedSeq: added.body.seq, content })).body.code).toBe("VERSION_CONFLICT");

    const page = (await (await call(sync, "/api/sync", { cookie })).json()) as { memos: MemoJson[] };
    await expect(openText(notebook.keys, page.memos.find((memo) => memo.id === "its")!)).resolves.toBe("draft, improved");

    expect((await trash(access, "its", edited.body.seq)).status).toBe(200);
    // Trash is the owner's: the key neither sees the memo there nor deletes it for good.
    expect(await readable(access)).toEqual(["mine"]);
    await expect(env.DB.prepare("SELECT deleted_at IS NOT NULL AS trashed FROM memos WHERE id = 'its'").first()).resolves.toEqual({ trashed: 1 });
  });
});

describe("everything", () => {
  it("reads and edits any memo outside Trash, images included when allowed", async () => {
    const photo = await sealedImage(notebook.keys, "a", "photo", [1, 2]);
    const memo = await write("a", "a", [photo]);
    await write("b", "b");
    const access = await issue({ readScope: "all", canImages: true, editScope: "readable" });
    expect(await readable(access)).toEqual(["a", "b"]);
    expect((await fetchMemos(access, ["a"])).body.memos[0].images).toEqual(memo.images);
    const image = await call(agentImage, "/api/agent/images/photo", { bearer: access.bearer, params: { id: "photo" } });
    expect(image.status).toBe(200);
    expect(image.headers.get("X-Memo-Id")).toBe("a");
    expect(toBase64(new Uint8Array(await image.arrayBuffer()))).toBe(photo.data);
    // The same bytes from a row an earlier release wrote.
    await storeAsBase64(photo);
    const older = await call(agentImage, "/api/agent/images/photo", { bearer: access.bearer, params: { id: "photo" } });
    expect(toBase64(new Uint8Array(await older.arrayBuffer()))).toBe(photo.data);
    expect((await edit(access, "a", { expectedSeq: memo.seq, content: await sealText(notebook.keys, "a", "a+") })).status).toBe(200);
    expect((await create(access, await draft(access, "c", "c"))).body.code).toBe("ACCESS_DENIED");
    await env.DB.prepare("UPDATE memos SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = 'b'").run();
    expect(await readable(access)).toEqual(["a"]);
  });
});
