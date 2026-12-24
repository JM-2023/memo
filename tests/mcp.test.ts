// The app, the server and the MCP server together: the owner's client code
// and the assistant's tools, both talking to the real handlers (demo/api.ts)
// over sql.js.

import { readdirSync, readFileSync } from "node:fs";
import { get } from "node:http";
import { resolve } from "node:path";
import { text as readText } from "node:stream/consumers";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import initSqlJs, { type Database } from "sql.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answer } from "../demo/api";
import { ShimDatabase } from "../demo/d1";
import { remoteMcp } from "../functions/api/_utils/remoteMcp";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";
import { listen } from "../mcp/listen";
import { AgentNotebook, serverUrl } from "../mcp/notebook";
import { createServer } from "../mcp/server";
import { accessKeyString, carryTagRename, createAccessKey, forgetAccessKeys, listAccessKeys, pauseAccessKey, revokeAccessKey, syncAccessShares, updateAccessKey, type AccessKey } from "../src/lib/accessKeys";
import { DEFAULT_POLICY, parseAccessKey, type AccessPolicy } from "../src/lib/accessPolicy";
import { bootstrap, createMemo, setupPassword, updateMemo } from "../src/lib/api";
import { newRecoveryCode } from "../src/lib/e2ee";
import { connectNotebook } from "../src/lib/notebook";
import { removeTag, renameTag } from "../src/lib/tagOps";
import type { Memo, NewImagePayload } from "../src/lib/types";
import { lockVault } from "../src/lib/vault";

const ORIGIN = "http://localhost";
const migrations = resolve(import.meta.dirname, "../migrations");

let sqlite: Database;
let env: AppEnv;
/** Every request body and answer that crossed the wire, for looking for leaks. */
let wire: string[];
/** May answer a request itself, instead of the server or after it. */
let intercept: ((path: string, method: string, forward: () => Promise<Response>) => Promise<Response> | null) | null;

beforeEach(async () => {
  const SQL = await initSqlJs();
  sqlite = new SQL.Database();
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(resolve(migrations, file), "utf8"));
  env = { DB: new ShimDatabase(sqlite, () => undefined) as unknown as D1Database, SESSION_SECRET: "test-secret-test-secret-test-secret" };
  wire = [];
  intercept = null;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(String(input), ORIGIN), init as RequestInit);
    const { pathname } = new URL(request.url);
    if (/^\/(?:api\/mcp|\.well-known)(?:\/|$)/.test(pathname)) return remoteMcp({ request, env, waitUntil: () => undefined } as unknown as AppContext);
    const forward = async () => {
      wire.push(String(init?.body ?? ""));
      const response = await answer(env, request, !request.headers.has("Authorization"), () => undefined);
      wire.push(await response.clone().text());
      return response;
    };
    return (await intercept?.(pathname, request.method, forward)) ?? forward();
  });
  await setupPassword("correct-horse-9", newRecoveryCode());
  connectNotebook({
    memo: (id) => memos.find((memo) => memo.id === id),
    memos: () => memos,
    tags: () => [],
    complete: () => true,
    refresh: async () => {
      const page = await bootstrap();
      memos = page.memos;
      return { cursor: page.cursor, syncEpoch: page.syncEpoch };
    }
  });
});

afterEach(() => {
  connectNotebook(null);
  forgetAccessKeys();
  lockVault();
  sqlite.close();
  vi.unstubAllGlobals();
});

// ---- The owner ----

let memos: Memo[] = [];

/** What the open app does after any change: load it, and bring the shares in step. */
async function appSettles(): Promise<Memo[]> {
  memos = (await bootstrap()).memos;
  await syncAccessShares(memos);
  return memos;
}

async function write(id: string, content: string, images: NewImagePayload[] = []): Promise<void> {
  await createMemo(id, content, images);
}

async function rewrite(id: string, content: string): Promise<void> {
  await updateMemo(id, { expectedSeq: memos.find((memo) => memo.id === id)!.seq, content });
}

const photo: NewImagePayload = { id: "photo", dataBase64: btoa("not really a photo"), mime: "image/png", width: 3, height: 2, previewUrl: "" };

// ---- The assistant ----

interface Assistant {
  tools: () => Promise<string[]>;
  call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError: boolean; content: CallToolResult["content"] }>;
  listChanged: () => number;
}

/** On the user's computer, unless a transport leads to a server elsewhere. */
async function connect(key: AccessKey, remote?: StreamableHTTPClientTransport): Promise<Assistant> {
  const client = new Client({ name: "test", version: "1" });
  let changes = 0;
  client.setNotificationHandler((await import("@modelcontextprotocol/sdk/types.js")).ToolListChangedNotificationSchema, () => {
    changes += 1;
  });
  if (remote) await client.connect(remote);
  else {
    const { server, prepare } = createServer(new AgentNotebook(parseAccessKey(accessKeyString(key, ORIGIN)!)!));
    await prepare().catch(() => undefined);
    const [near, far] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(near), client.connect(far)]);
  }
  return {
    tools: async () => (await client.listTools()).tools.map((tool) => tool.name).sort(),
    listChanged: () => changes,
    call: async (name, args = {}) => {
      const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
      const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("");
      return { text, isError: result.isError === true, content: result.content };
    }
  };
}

async function grant(change: Partial<AccessPolicy>, name = "Claude"): Promise<{ key: AccessKey; ai: Assistant }> {
  const key = await createAccessKey(name, { ...DEFAULT_POLICY, create: false, ...change });
  await appSettles();
  return { key, ai: await connect(key) };
}

const idsIn = (text: string) => [...text.matchAll(/^\[([\w-]+)\]/gm)].map((match) => match[1]).sort();
const seen = async (ai: Assistant) => idsIn((await ai.call("search_memos", { limit: 50 })).text);

describe("a write-only key", () => {
  it("offers no way to read, and its memos open for the owner alone", async () => {
    await write("diary", "dear diary #private");
    const { ai, key } = await grant({ read: "none", create: true, stampTag: "ai/inbox" });
    expect(await ai.tools()).toEqual(["create_memo", "memo_access_info"]);
    expect((await ai.call("memo_access_info")).text).toMatch(/Can’t read anything[\s\S]*adds memos tagged #ai\/inbox/);

    wire = [];
    const added = await ai.call("create_memo", { content: "An idea worth keeping", tags: ["#ideas"] });
    expect(added).toMatchObject({ isError: false });
    expect(added.text).toContain("can't read it back");
    expect(wire.join("\n")).not.toMatch(/worth keeping|ideas|ai\/inbox/);

    const memo = (await appSettles()).find((item) => item.id !== "diary")!;
    expect(memo).toMatchObject({ content: "An idea worth keeping\n#ideas\n#ai/inbox", origin: key.id });
    // The owner may change what it wrote, images included, like any other memo.
    await updateMemo(memo.id, { expectedSeq: memo.seq, content: "An idea I kept", addImages: [photo] });
    expect((await appSettles()).find((item) => item.id === memo.id)).toMatchObject({ content: "An idea I kept", images: [{ mime: "image/png", width: 3 }] });
    expect((await ai.call("search_memos")).isError).toBe(true);
  });

  it("holds to its daily limit and says so", async () => {
    const { ai } = await grant({ create: true, dailyWrites: 1 });
    expect((await ai.call("create_memo", { content: "one" })).isError).toBe(false);
    const second = await ai.call("create_memo", { content: "two" });
    expect(second).toMatchObject({ isError: true });
    expect(second.text).toContain("limit of writes for today (1,");
    expect((await ai.call("memo_access_info")).text).toContain("0 writes left today");
  });
});

describe("a key for some tags", () => {
  it("sees those memos and hears nothing of the rest", async () => {
    await write("w1", "plan the launch #work");
    await write("w2", "salary talk #work/pay");
    await write("home", "buy milk #home");
    const { ai } = await grant({ read: "tags", tags: ["work"], exclude: ["work/pay"] });
    expect(await ai.tools()).toEqual(["get_memos", "list_tags", "memo_access_info", "search_memos"]);
    expect(await seen(ai)).toEqual(["w1"]);
    expect((await ai.call("list_tags")).text).toBe("1 memo, 1 tag:\n#work 1");
    expect((await ai.call("get_memos", { ids: ["w2"] })).text).toContain("no such memo that you can read");
    const info = (await ai.call("memo_access_info")).text;
    expect(info).toContain("keeps some tags out of your reach");
    expect(info).not.toContain("pay");
  });

  it("follows the owner's edits: a memo opens when tagged, and closes with the very edit that untags it", async () => {
    await write("a", "draft");
    const { ai } = await grant({ read: "tags", tags: ["work"] });
    expect(await seen(ai)).toEqual([]);
    await rewrite("a", "draft #work");
    await appSettles();
    expect(await seen(ai)).toEqual(["a"]);

    await rewrite("a", "draft, private after all");
    // No device has looked at the shares yet.
    expect(await seen(ai)).toEqual([]);
    expect((await ai.call("get_memos", { ids: ["a"] })).text).toContain("no such memo");
  });

  it("closes a memo with the edit that gives it an excluded tag, which only the server can enforce", async () => {
    await write("a", "about work");
    const { ai } = await grant({ read: "all", exclude: ["private"] });
    expect(await seen(ai)).toEqual(["a"]);
    await rewrite("a", "about me #private");
    expect(await seen(ai)).toEqual([]);
    await appSettles();
    expect(await seen(ai)).toEqual([]);
    await rewrite("a", "about work again");
    await appSettles();
    expect(await seen(ai)).toEqual(["a"]);
  });

  it("changes hands when the rules do, without a new key", async () => {
    await write("w", "x #work");
    await write("h", "y #home");
    const { ai, key } = await grant({ read: "tags", tags: ["work"] });
    expect(await seen(ai)).toEqual(["w"]);
    const changed = await updateAccessKey(key, "Claude", { ...key.policy, tags: ["home"], create: true });
    await appSettles();
    expect(await seen(ai)).toEqual(["h"]);
    expect(await ai.tools()).toContain("create_memo");
    expect(ai.listChanged()).toBeGreaterThan(0);

    await updateAccessKey(changed, "Claude", { ...DEFAULT_POLICY });
    expect((await ai.call("search_memos")).text).toContain("no longer allows this");
    expect(await ai.tools()).toEqual(["create_memo", "memo_access_info"]);
  });

  it("reads back what it wrote as long as that is within its rules", async () => {
    const { ai } = await grant({ read: "tags", tags: ["ai"], create: true, stampTag: "ai", edit: "own", trash: "own" });
    const id = /\[([\w-]+)\]/.exec((await ai.call("create_memo", { content: "- [ ] first draft" })).text)![1];
    await write("mine", "the owner's #ai");
    await appSettles();
    expect(await seen(ai)).toEqual([id, "mine"].sort());

    const edited = await ai.call("edit_memo", { id, replacements: [{ old_text: "- [ ] first draft", new_text: "- [x] final" }], append: "Done." });
    expect(edited.text).toContain("- [x] final\n#ai\nDone.");
    expect((await appSettles()).find((memo) => memo.id === id)?.content).toBe("- [x] final\n#ai\nDone.");
    expect((await ai.call("edit_memo", { id, replacements: [{ old_text: "#ai", new_text: "" }] })).text).toContain("Keep the tag");
    expect((await ai.call("edit_memo", { id: "mine", append: "x" })).text).toContain("only edit memos it wrote itself");
    expect((await ai.call("trash_memo", { id: "mine" })).isError).toBe(true);
    expect((await ai.call("trash_memo", { id })).isError).toBe(false);
    expect((await appSettles()).find((memo) => memo.id === id)?.deletedAt).not.toBeNull();
    expect(await seen(ai)).toEqual(["mine"]);

    const outside = await grant({ read: "tags", tags: ["work"], create: true }, "Other");
    expect((await outside.ai.call("create_memo", { content: "untagged" })).text).toContain("outside what you may read");
    await appSettles();
    expect(await seen(outside.ai)).toEqual([]);
  });
});

describe("a key for everything", () => {
  it("searches, pages, and reads whole memos", async () => {
    await write("long", `start ${"filler ".repeat(200)}needle in here ${"filler ".repeat(200)}`);
    await write("b", "second memo about cats #pets/cats");
    await write("c", "第三条 关于猫 #pets");
    const { ai } = await grant({ read: "all" });
    expect(await seen(ai)).toEqual(["b", "c", "long"]);
    expect(idsIn((await ai.call("search_memos", { tag: "#pets" })).text)).toEqual(["b", "c"]);
    expect(idsIn((await ai.call("search_memos", { query: "猫" })).text)).toEqual(["c"]);
    expect((await ai.call("search_memos", { query: "dogs" })).text).toBe("No memo you can read matches.");
    expect((await ai.call("search_memos", { to: "2001-01-01" })).text).toBe("No memo you can read matches.");
    const hit = (await ai.call("search_memos", { query: "NEEDLE" })).text;
    expect(hit).toContain("needle in here");
    expect(hit).toContain("get_memos has the whole text");
    expect((await ai.call("get_memos", { ids: ["long"] })).text.length).toBeGreaterThan(2_800);
    const page = (await ai.call("search_memos", { limit: 2 })).text;
    expect(page).toContain("3 memos found, showing 1–2 (next: offset 2).");
    expect(idsIn((await ai.call("search_memos", { limit: 2, offset: 2 })).text)).toHaveLength(1);
    expect((await ai.call("search_memos", { offset: 9 })).text).toContain("past the end");
  });

  it("opens memos other keys wrote, and images only when they are allowed", async () => {
    await write("pic", "look", [photo]);
    const writer = await grant({ create: true }, "Writer");
    await writer.ai.call("create_memo", { content: "from the writer" });
    const { ai, key } = await grant({ read: "all" });
    expect((await ai.call("search_memos", { query: "from the writer" })).text).toContain("1 memo found");
    expect((await ai.call("get_memos", { ids: ["pic"] })).text).not.toContain("photo");
    expect(await ai.tools()).not.toContain("get_memo_image");

    await updateAccessKey(key, "Claude", { ...key.policy, images: true });
    expect((await ai.call("get_memos", { ids: ["pic"] })).text).toContain("image photo (3×2)");
    expect((await ai.call("get_memo_image", { image_id: "photo" })).content).toEqual([{ type: "image", mimeType: "image/png", data: photo.dataBase64 }]);
    expect((await ai.call("get_memo_image", { image_id: "other" })).isError).toBe(true);
  });

  it("never sends the server anything readable, nor gets its own keys from it readable", async () => {
    await write("m", "the secret plan");
    const { ai } = await grant({ read: "all", edit: "readable" });
    await ai.call("search_memos", { query: "secret" });
    await ai.call("edit_memo", { id: "m", append: "and its sequel" });
    expect(wire.join("\n")).not.toMatch(/secret plan|sequel|Claude/);
    expect(wire.length).toBeGreaterThan(10);
  });

  it("asks only for what changed", async () => {
    await write("a", "a");
    await write("b", "b");
    const { ai } = await grant({ read: "all" });
    await seen(ai);
    const paths: string[] = [];
    intercept = (path) => {
      paths.push(path);
      return null;
    };
    await seen(ai);
    expect(paths).toEqual(["/api/agent/session", "/api/agent/memos"]);
    intercept = null;
    await rewrite("a", "a, changed");
    wire = [];
    expect((await ai.call("get_memos", { ids: ["a"] })).text).toContain("a, changed");
    expect(wire).toContain('{"ids":["a"]}');
  });
});

describe("edits and lost answers", () => {
  it("does not append twice when the owner changes the memo after an edit whose reply was lost", async () => {
    await write("m", "list:");
    const { ai } = await grant({ read: "all", edit: "readable" });
    let puts = 0;
    intercept = (path, method, forward) => {
      if (method !== "PUT" || path !== "/api/agent/memos/m" || ++puts > 1) return null;
      return (async () => {
        await forward();
        await appSettles();
        await rewrite("m", "renamed list:\none");
        throw new TypeError("connection reset");
      })();
    };
    const result = await ai.call("edit_memo", { id: "m", append: "one" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("may already have been saved");
    expect(puts).toBe(2); // Only the retry at the same sequence.
    expect((await appSettles())[0].content).toBe("renamed list:\none");
    expect((await listAccessKeys())[0].writesToday).toBe(1);
  });

  it("makes an edit once when the answer is lost, and again on newer text after a conflict", async () => {
    await write("m", "list:");
    const { ai } = await grant({ read: "all", edit: "readable" });
    await seen(ai);
    let lost = 0;
    intercept = (path, method, forward) => {
      if (method !== "PUT" || lost++ > 0) return null;
      return forward().then(() => {
        throw new TypeError("connection reset");
      });
    };
    expect((await ai.call("edit_memo", { id: "m", append: "one" })).isError).toBe(false);
    intercept = null;
    expect((await appSettles())[0].content).toBe("list:\none");

    // The owner's edit lands between the assistant's read and its write.
    let raced = false;
    intercept = (path, method) => {
      if (method !== "PUT" || raced || !path.startsWith("/api/agent/")) return null;
      raced = true;
      return (async () => {
        await rewrite("m", "list, renamed:\none");
        return new Response('{"code":"VERSION_CONFLICT","error":""}', { status: 409 });
      })();
    };
    expect((await ai.call("edit_memo", { id: "m", append: "two" })).isError).toBe(false);
    expect((await appSettles())[0].content).toBe("list, renamed:\none\ntwo");
  });

  it("refuses text that isn't there, or is there twice, and changes nothing", async () => {
    await write("m", "same same");
    const { ai } = await grant({ read: "all", edit: "readable" });
    expect((await ai.call("edit_memo", { id: "m", replacements: [{ old_text: "other", new_text: "" }] })).text).toContain("doesn't contain");
    expect((await ai.call("edit_memo", { id: "m", replacements: [{ old_text: "same", new_text: "" }] })).text).toContain("more than once");
    expect((await ai.call("edit_memo", { id: "m", replacements: [{ old_text: "same same", new_text: "" }] })).text).toContain("can't be empty");
    expect((await ai.call("edit_memo", { id: "m" })).isError).toBe(true);
    expect((await appSettles())[0].content).toBe("same same");
  });
});

describe("a tag that changes across the notebook", () => {
  it("keeps the original tag rules when another device uses the destination after the last pull", async () => {
    await write("old", "report #work");
    const { ai, key } = await grant({ read: "tags", tags: ["work"] });
    const { cursor, syncEpoch } = await bootstrap();
    await write("new", "already here #home");
    await expect(carryTagRename("work", "home", false, { cursor, syncEpoch })).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    expect((await listAccessKeys())[0]).toMatchObject({ rev: key.rev, shared: 1, policy: { tags: ["work"] } });
    await appSettles();
    expect(await seen(ai)).toEqual(["old"]);
    const current = await bootstrap();
    await expect(carryTagRename("work", "other", false, { cursor: current.cursor, syncEpoch: "different" })).rejects.toMatchObject({ status: 409 });
    await carryTagRename("work", "other", false, { cursor: current.cursor, syncEpoch });
    expect((await listAccessKeys())[0]).toMatchObject({ rev: key.rev + 1, shared: 0, policy: { tags: ["other"] } });
  });

  it("keeps hidden memos hidden through a rename, a rename cut short, and its undo", async () => {
    for (let index = 0; index < 32; index += 1) await write(`s${index}`, `secret ${index} #private/diary`);
    await write("open", "hello #work");
    const { ai } = await grant({ read: "all", exclude: ["private"] });
    expect(await seen(ai)).toEqual(["open"]);

    // The second of two pages never arrives.
    let pages = 0;
    intercept = (path) => (path === "/api/memos/batch" && ++pages === 2 ? Promise.reject(new TypeError("offline")) : null);
    await expect(renameTag("private", "personal")).rejects.toMatchObject({ status: 0 });
    intercept = null;
    await appSettles();
    expect(memos.filter((memo) => memo.content.includes("#personal/diary"))).toHaveLength(30);
    expect(await seen(ai)).toEqual(["open"]);

    await renameTag("private", "personal");
    await appSettles();
    expect(await seen(ai)).toEqual(["open"]);
    await write("later", "another #personal/diary");
    await appSettles();
    expect(await seen(ai)).toEqual(["open"]);

    await renameTag("personal", "private");
    await appSettles();
    expect(await seen(ai)).toEqual(["open"]);
  });

  it("renames nothing if a key's rules can't follow", async () => {
    await write("s", "secret #private");
    const { ai } = await grant({ read: "all", exclude: ["private"] });
    await appSettles();
    intercept = (path, method) => (method === "PUT" && path.startsWith("/api/access/") ? Promise.reject(new TypeError("offline")) : null);
    await expect(renameTag("private", "personal")).rejects.toMatchObject({ status: 0 });
    intercept = null;
    expect((await appSettles())[0].content).toBe("secret #private");
    expect(await seen(ai)).toEqual([]);
  });

  it("takes a key's readable tag along to a new name, but not into a tag already in use", async () => {
    await write("w", "report #work");
    await write("h", "groceries #home");
    const { ai, key } = await grant({ read: "tags", tags: ["work"], create: true, stampTag: "work/ai" });
    await renameTag("work", "job");
    await appSettles();
    expect(await seen(ai)).toEqual(["w"]);
    expect((await listAccessKeys()).find(({ id }) => id === key.id)?.policy).toMatchObject({ tags: ["job"], stampTag: "job/ai" });

    // #home was never meant for it.
    await renameTag("job", "home");
    await appSettles();
    expect(await seen(ai)).toEqual([]);
  });

  it("keeps a newly synced target outside the assistant's readable tags and omits Undo", async () => {
    await write("w", "report #work");
    const { ai, key } = await grant({ read: "tags", tags: ["work"] });
    await write("later", "private #home/diary");
    expect(memos.map(({ id }) => id)).not.toContain("later");
    const result = await renameTag("work", "home");
    expect(result.merged).toBe(true);
    expect(result.undo).toBeUndefined();
    await appSettles();
    expect(await seen(ai)).toEqual([]);
    expect((await listAccessKeys()).find(({ id }) => id === key.id)?.policy.tags).toEqual(["work"]);
  });

  it("leaves tags in place when an access rule could not be opened", async () => {
    await write("one", "memo #private");
    await grant({ read: "all", exclude: ["private"] });
    sqlite.run("UPDATE access_keys SET owner_record = 'unreadable'");
    await expect(renameTag("private", "other")).rejects.toMatchObject({ code: "TAG_ACCESS_UNREADABLE" });
    await expect(removeTag("private")).rejects.toMatchObject({ code: "TAG_ACCESS_UNREADABLE" });
    expect((await bootstrap()).memos[0].content).toBe("memo #private");
  });

  it("asks before removing a tag that keeps memos from an assistant", async () => {
    await write("s", "secret #private/diary");
    const { ai } = await grant({ read: "all", exclude: ["private"] }, "Desk");
    await appSettles();
    for (const path of ["private", "private/diary"]) {
      await expect(removeTag(path)).rejects.toMatchObject({ code: "TAG_HIDDEN_FROM_AI", params: { keys: "Desk" } });
    }
    expect((await appSettles())[0].content).toBe("secret #private/diary");
    expect(await seen(ai)).toEqual([]);
    await removeTag("private", undefined, true);
    await appSettles();
    expect(await seen(ai)).toEqual(["s"]);
  });
});

describe("the owner's say", () => {
  it("keeps a renamed tag private when a form opened earlier saves only the key's name", async () => {
    await write("open", "normal memo");
    await write("s", "secret #private");
    const { key, ai } = await grant({ read: "all", exclude: ["private"] });
    await renameTag("private", "personal");
    await appSettles();
    await expect(updateAccessKey(key, "New name", key.policy)).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    const [current] = await listAccessKeys();
    expect(current).toMatchObject({ rev: key.rev + 1, name: key.name, policy: { exclude: ["personal", "private"] }, shared: 1 });
    expect(await seen(ai)).toEqual(["open"]);
    await appSettles();
    expect(await seen(ai)).toEqual(["open"]);
  });

  it("pauses, resumes and revokes at once", async () => {
    await write("m", "x");
    const { ai, key } = await grant({ read: "all" });
    const paused = await pauseAccessKey(key, true);
    expect((await ai.call("search_memos")).text).toBe("The owner has paused this access key.");
    await pauseAccessKey(paused, false);
    expect(await seen(ai)).toEqual(["m"]);
    await revokeAccessKey(key.id);
    expect((await ai.call("search_memos")).text).toContain("was revoked");
    expect(await listAccessKeys()).toEqual([]);
  });

  it("shows each key's rules and secret on any of the owner's devices, and nowhere else", async () => {
    const { key } = await grant({ read: "tags", tags: ["work"], create: true }, "Laptop");
    const [listed] = await listAccessKeys();
    expect(listed).toMatchObject({ id: key.id, name: "Laptop", secret: key.secret, policy: key.policy, shared: 0 });
    const stored = JSON.stringify(sqlite.exec("SELECT * FROM access_keys"));
    expect(stored).not.toMatch(/Laptop|work/);
    expect(stored).not.toContain(key.secret);
  });

  it("offers the tools once a paused or unreachable notebook answers", async () => {
    await write("m", "x");
    const key = await pauseAccessKey((await grant({ read: "all" })).key, true);
    const ai = await connect(key);
    expect(await ai.tools()).toEqual(["memo_access_info"]);
    expect((await ai.call("memo_access_info")).text).toContain("paused");
    await pauseAccessKey(key, false);
    await ai.call("memo_access_info");
    expect(await ai.tools()).toContain("search_memos");
  });
});

describe("where the key is sent", () => {
  it("is https, or this very machine", () => {
    expect(serverUrl("https://memo.example/x")).toBe("https://memo.example");
    expect(serverUrl("http://localhost:8788")).toBe("http://localhost:8788");
    expect(() => serverUrl("http://memo.example")).toThrow("https://");
    expect(() => serverUrl("http://localhost.example")).toThrow("https://");
  });
});

describe("away from the user's computer", () => {
  const ENDPOINT = new URL("/api/mcp", ORIGIN);
  const bearer = (key: AccessKey) => ({ Authorization: `Bearer ${accessKeyString(key, ORIGIN)}` });
  const remote = (key: AccessKey, url = ENDPOINT) => connect(key, new StreamableHTTPClientTransport(url, { requestInit: { headers: bearer(key) } }));
  const post = (headers: Record<string, string>) =>
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })
    });

  it("follows the same rules on the site itself, and leaves nothing behind there", async () => {
    await write("w", "plan the launch #work");
    await write("h", "buy oat milk #home");
    const { key } = await grant({ read: "tags", tags: ["work"], create: true, stampTag: "work", edit: "own" });
    const ai = await remote(key);
    expect(await ai.tools()).toEqual(["create_memo", "edit_memo", "get_memos", "list_tags", "memo_access_info", "search_memos"]);
    expect(await seen(ai)).toEqual(["w"]);
    expect((await ai.call("get_memos", { ids: ["h"] })).text).toContain("no such memo");
    expect((await ai.call("create_memo", { content: "written far away" })).isError).toBe(false);
    expect((await ai.call("search_memos", { query: "far away" })).text).toContain("1 memo found");
    expect((await appSettles()).map((memo) => memo.content)).toContain("written far away\n#work");

    // One memo costs one memo: a request that starts from nothing doesn't open the notebook for it.
    const paths: string[] = [];
    intercept = (path) => {
      paths.push(path);
      return null;
    };
    const opened = vi.spyOn(crypto.subtle, "decrypt");
    expect((await ai.call("get_memos", { ids: ["w"] })).text).toContain("plan the launch");
    // The key's rules, the memo's key, and its text.
    expect(opened).toHaveBeenCalledTimes(3);
    opened.mockRestore();
    expect(paths).toEqual([]);

    // Rules changed meanwhile hold from the next call on.
    await updateAccessKey(key, "Claude", { ...DEFAULT_POLICY });
    expect((await ai.call("search_memos")).text).toContain("no longer allows this");
    expect(await ai.tools()).toEqual(["create_memo", "memo_access_info"]);

    const stored = Buffer.from(sqlite.export()).toString("latin1");
    expect(stored).toContain(key.id);
    for (const readable of ["launch", "oat milk", "far away", "memokey1_", key.secret!]) expect(stored).not.toContain(readable);
  });

  it("tells time where the owner is", async () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValueOnce({ timeZone: "Pacific/Kiritimati" } as Intl.ResolvedDateTimeFormatOptions);
    const { key } = await grant({ read: "all" });
    await write("m", "late thought");
    sqlite.run("UPDATE memos SET created_at = '2026-03-01T11:30:00.000Z'");
    const ai = await remote(key);
    expect((await ai.call("memo_access_info")).text).toContain("time zone Pacific/Kiritimati");
    expect((await ai.call("search_memos", { from: "2026-03-02", to: "2026-03-02" })).text).toContain("[m] 2026-03-02 01:30");
    expect((await ai.call("search_memos", { to: "2026-03-01" })).text).toBe("No memo you can read matches.");
  });

  it("turns away what is not a working key, and says where to sign in", async () => {
    const { key } = await grant({ create: true });
    const nobody = await post({});
    expect(nobody.status).toBe(401);
    expect(nobody.headers.get("WWW-Authenticate")).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`);
    expect((await post({ Authorization: "Bearer memokey1_nonsense" })).status).toBe(401);
    expect((await post({ Authorization: accessKeyString(key, "https://elsewhere.example")! })).status).toBe(200);
    expect((await fetch(ENDPOINT)).status).toBe(405);

    const paused = await pauseAccessKey(key, true);
    expect((await (await remote(paused)).call("memo_access_info")).text).toContain("paused this access key");
    await revokeAccessKey(key.id);
    const gone = await post(bearer(key));
    expect(gone.status).toBe(401);
    expect(gone.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
  });

  describe("an app that can only sign in", () => {
    const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

    function app(redirectUrl = CALLBACK, name = "Claude") {
      const kept: { client?: OAuthClientInformationMixed; tokens?: OAuthTokens; verifier?: string; page?: URL } = {};
      const provider: OAuthClientProvider = {
        redirectUrl,
        clientMetadata: { client_name: name, redirect_uris: [redirectUrl] },
        state: () => "the state",
        clientInformation: () => kept.client,
        saveClientInformation: (client) => void (kept.client = client),
        tokens: () => kept.tokens,
        saveTokens: (tokens) => void (kept.tokens = tokens),
        redirectToAuthorization: (page) => void (kept.page = page),
        saveCodeVerifier: (verifier) => void (kept.verifier = verifier),
        codeVerifier: () => kept.verifier!
      };
      return { kept, provider };
    }

    const submit = (page: URL, key: string, headers: Record<string, string> = {}) =>
      fetch(page, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams({ key }).toString() });
    /** Where the page sends the browser on to. */
    const onward = (html: string) => new URL(/http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)![1].replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code))));

    async function startSignIn(redirectUrl?: string, name?: string) {
      const { kept, provider } = app(redirectUrl, name);
      const transport = new StreamableHTTPClientTransport(ENDPOINT, { authProvider: provider });
      await expect(new Client({ name: "app", version: "1" }).connect(transport)).rejects.toThrow(/Unauthorized/);
      return { kept, provider, transport, page: kept.page! };
    }

    it("gets the key from a page that asks for it, and uses it from then on", async () => {
      await write("m", "worth finding");
      const { key } = await grant({ read: "all" });
      const { kept, provider, transport, page } = await startSignIn();
      const asked = await fetch(page);
      expect(asked.headers.get("Content-Type")).toContain("text/html");
      expect(await asked.text()).toMatch(/<strong>claude\.ai<\/strong>, which calls itself “Claude”/);
      expect(await (await submit(page, "memokey1_half")).text()).toContain("not a complete access key");

      const next = onward(await (await submit(page, ` ${accessKeyString(key, ORIGIN)}\n`, { Origin: ORIGIN })).text());
      expect(next.origin + next.pathname).toBe(CALLBACK);
      expect(Object.fromEntries(next.searchParams)).toMatchObject({ state: "the state", iss: ORIGIN });
      // The address the browser goes to does not give the key away.
      expect(next.href).not.toContain(key.secret!);
      expect(next.href).not.toContain("memokey1_");
      await transport.finishAuth(next.searchParams.get("code")!);
      expect(kept.tokens?.access_token).toBe(accessKeyString(key, ORIGIN));
      const ai = await connect(key, new StreamableHTTPClientTransport(ENDPOINT, { authProvider: provider }));
      expect(await seen(ai)).toEqual(["m"]);
    });

    it("gives a code's key only to the app that asked, and only for a minute", async () => {
      const { key } = await grant({ create: true });
      const { kept, page } = await startSignIn();
      const code = onward(await (await submit(page, accessKeyString(key, ORIGIN)!)).text()).searchParams.get("code")!;
      const redeem = (change: Record<string, string>) =>
        fetch(new URL("/api/mcp/token", ORIGIN), {
          method: "POST",
          body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: kept.client!.client_id, code_verifier: kept.verifier!, redirect_uri: CALLBACK, ...change }).toString()
        });
      for (const change of [{ code_verifier: "a".repeat(43) }, { client_id: "someone" }, { redirect_uri: "https://evil.example/" }, { code: `${code.slice(0, -6)}AAAAA=` }, { grant_type: "password" }] as Record<string, string>[]) {
        expect((await redeem(change)).status, JSON.stringify(change)).toBe(400);
      }
      expect((await redeem({})).status).toBe(200);
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
      try {
        expect((await redeem({})).status).toBe(400);
      } finally {
        vi.useRealTimers();
      }

      const renew = () => fetch(new URL("/api/mcp/token", ORIGIN), { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: accessKeyString(key, ORIGIN)! }).toString() });
      expect(await (await renew()).json()).toMatchObject({ access_token: accessKeyString(key, ORIGIN) });
      await revokeAccessKey(key.id);
      expect(await (await renew()).json()).toMatchObject({ error: "invalid_grant" });
    });

    it("sends nothing to an address the app did not register, and points out one it doesn't know", async () => {
      const { key } = await grant({ create: true });
      const { page } = await startSignIn("https://notes-helper.example/back", '<img src=x onerror="alert(1)">');
      const html = await (await fetch(page)).text();
      expect(html).toContain("<strong>notes-helper.example</strong>");
      expect(html).toContain("MEMO doesn’t know this address");
      expect(html).not.toContain("<img");
      expect((await submit(page, accessKeyString(key, ORIGIN)!, { Origin: "https://evil.example" })).status).toBe(400);

      const moved = new URL(page);
      moved.searchParams.set("redirect_uri", "https://evil.example/");
      const refused = await submit(moved, accessKeyString(key, ORIGIN)!);
      expect(refused.status).toBe(400);
      expect(await refused.text()).not.toContain("evil");
      const unproven = new URL(page);
      unproven.searchParams.delete("code_challenge");
      expect((await fetch(unproven, { redirect: "manual" })).status).toBe(400);

      const register = (uri: string) => fetch(new URL("/api/mcp/register", ORIGIN), { method: "POST", body: JSON.stringify({ redirect_uris: [uri] }) });
      for (const uri of ["http://notes.example/", "javascript:alert(1)", "https://claude.ai@evil.example/", "app://back", "nonsense"]) expect((await register(uri)).status, uri).toBe(400);
      expect((await register("http://localhost:9999/callback")).status).toBe(201);
    });
  });

  it("runs on another machine, which holds no key and asks the notebook for sealed memos", async () => {
    const toNotebook = globalThis.fetch;
    vi.unstubAllGlobals();
    const network = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => (/^http:\/\/127\.0\.0\.1:/.test(String(input)) ? network(input, init) : toNotebook(input, init)));
    await write("w", "plan the launch #work");
    const { key } = await grant({ read: "tags", tags: ["work"], create: true });
    const url = new URL(await listen(ORIGIN, "127.0.0.1", 0));
    const ai = await remote(key, url);
    wire = [];
    expect(await seen(ai)).toEqual(["w"]);
    expect((await ai.call("create_memo", { content: "from the other machine" })).isError).toBe(false);
    expect(wire.join("\n")).not.toMatch(/launch|other machine/);
    expect((await appSettles()).map((memo) => memo.content)).toContain("from the other machine");

    // Behind something that adds HTTPS, it names the address the outside uses.
    const described = await new Promise<string>((resolve, reject) =>
      get(new URL("/.well-known/oauth-protected-resource/mcp", url), { headers: { Host: "mcp.example" } }, (response) => void readText(response).then(resolve, reject))
    );
    expect(JSON.parse(described)).toMatchObject({ resource: "https://mcp.example/mcp", authorization_servers: ["https://mcp.example"] });
    expect((await network(new URL("/", url))).status).toBe(404);
    expect((await network(url, { method: "POST", body: "{}" })).status).toBe(401);
  });
});
