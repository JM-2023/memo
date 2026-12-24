import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBase64, keysFromPasscode, memoKeyOf, newRecoveryCode, openImage, openImageMeta, openMemoText, openNotebook, unwrapNotebookKey } from "../src/lib/e2ee";
import type { NotebookSetup } from "../src/lib/sealed";
import { backupBeforeUpgrade, beginUpgrade, getUpgradeState, resumeUpgrade, runUpgrade } from "../src/lib/upgrade";
import { lockVault, openedVault } from "../src/lib/vault";
import { openTags } from "../src/lib/wire";

const STAMP = "2026-01-01T00:00:00.000Z";

/** The upgrade's server side (functions/api/e2ee/), as far as the client can tell. */
class LegacyServer {
  setup: NotebookSetup | null = null;
  finished: { id: string; sealedPath: string; pinnedAt: string }[] | null = null;
  readonly requests: string[] = [];
  /** Answers a request with a failure before it is handled. */
  failNext: ((path: string) => Response | null) | null = null;
  readonly sealedMemos = new Map<string, string>();
  readonly sealedImages = new Map<string, { data: string; meta: string; thumb?: string }>();
  constructor(
    readonly memos: Map<string, string>,
    readonly images: Map<string, { memoId: string; mime: string; data: string; thumb: string | null }>
  ) {}

  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const path = String(input);
    const failure = this.failNext?.(path);
    if (failure) return failure;
    this.requests.push(`${init?.method ?? "GET"} ${path}`);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    const imageId = path.match(/^\/api\/e2ee\/image\/(.+)$/)?.[1];
    if (imageId) {
      if (init?.method === "PUT") {
        this.sealedImages.set(imageId, body as { data: string; meta: string; thumb?: string });
        this.images.delete(imageId);
        return answer({ ok: true });
      }
      const image = this.images.get(imageId);
      return image ? answer({ data: image.data, thumb: image.thumb, thumbMime: image.thumb && "image/webp" }) : answer({ code: "IMAGE_NOT_FOUND", error: "" }, 404);
    }
    switch (path.split("?")[0]) {
      case "/api/e2ee/begin":
        if (body.password !== "2468") return answer({ code: "WRONG_CURRENT_PASSCODE", error: "" }, 401);
        this.setup = body.setup as NotebookSetup;
        return answer({ ok: true });
      case "/api/e2ee/state":
        return answer({
          mode: this.finished ? "active" : this.setup ? "migrating" : "legacy",
          remaining: { memos: this.memos.size, images: this.images.size },
          sealed: { memos: this.sealedMemos.size, images: this.sealedImages.size },
          keys: this.setup
        });
      case "/api/e2ee/pending":
        return answer({
          memos: [...this.memos].slice(0, 2).map(([id, content]) => ({ id, content })),
          images: [...this.images].slice(0, 2).map(([id, image]) => ({ id, memoId: image.memoId, mime: image.mime, width: 3, height: 2, bytes: 4 })),
          tags: [{ path: "work/项目", pinnedAt: STAMP }]
        });
      case "/api/e2ee/memos":
        for (const { id, content } of body.memos as { id: string; content: string }[]) {
          this.sealedMemos.set(id, content);
          this.memos.delete(id);
        }
        return answer({ sealed: this.sealedMemos.size });
      case "/api/e2ee/complete":
        if (this.memos.size + this.images.size > 0) return answer({ code: "E2EE_NOT_FINISHED", error: "" }, 409);
        this.finished = body.tags as LegacyServer["finished"];
        return answer({ ok: true, cacheKey: btoa(String.fromCharCode(...new Uint8Array(32).fill(5))) });
      case "/api/e2ee/backup": {
        const page = [...this.memos].map(([id, content]) => ({
          id,
          content,
          createdAt: STAMP,
          updatedAt: STAMP,
          pinnedAt: null,
          deletedAt: null,
          images: [...this.images].filter(([, image]) => image.memoId === id).map(([key, { mime }]) => ({ id: key, mime, width: 3, height: 2 }))
        }));
        const at = path.includes("after=") ? 1 : 0;
        return answer({ memos: at ? page.slice(1) : page.slice(0, 1), tags: at ? undefined : [{ path: "work/项目", pinnedAt: STAMP }], total: page.length, whole: this.sealedMemos.size + this.sealedImages.size === 0, nextAfter: at ? null : "c1" });
      }
    }
    return answer({ code: "NOT_FOUND", error: "" }, 404);
  };
}

let server: LegacyServer;

beforeEach(() => {
  lockVault();
  server = new LegacyServer(
    new Map([
      ["m1", "secret one #work"],
      ["m2", ""],
      ["m3", "第三条"]
    ]),
    new Map([
      ["i1", { memoId: "m2", mime: "image/png", data: "AQIDBA==", thumb: "BQY=" }],
      ["i2", { memoId: "m3", mime: "image/jpeg", data: "BwgJCg==", thumb: null }]
    ])
  );
  vi.stubGlobal("fetch", vi.fn(server.fetch));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the upgrade to end-to-end encryption", () => {
  it("seals every memo, image and pinned tag so the new passcode opens them, and leaves the notebook open", async () => {
    const recoveryCode = newRecoveryCode();
    const job = await beginUpgrade("2468", "Memo-2026-x", recoveryCode);
    const progress: number[] = [];
    await runUpgrade(job, (done) => progress.push(done));

    expect(progress.at(-1)).toBe(5);
    expect(openedVault()).not.toBeNull();

    // From what the server ended up with, and the new passcode, alone.
    const setup = server.setup!;
    const { wrap } = await keysFromPasscode("Memo-2026-x", setup.kdf);
    const keys = await openNotebook(await unwrapNotebookKey(wrap, "passcode", setup.wrappedKey), setup.sealedInbox);
    for (const [id, text] of [["m1", "secret one #work"], ["m2", ""], ["m3", "第三条"]]) {
      await expect(openMemoText(await memoKeyOf(keys, id), id, server.sealedMemos.get(id))).resolves.toBe(text);
    }
    const first = server.sealedImages.get("i1")!;
    const key = await memoKeyOf(keys, "m2");
    await expect(openImage(key, "i1", "full", fromBase64(first.data))).resolves.toEqual({ mime: "image/png", bytes: new Uint8Array([1, 2, 3, 4]) });
    await expect(openImage(key, "i1", "thumb", fromBase64(first.thumb!))).resolves.toEqual({ mime: "image/webp", bytes: new Uint8Array([5, 6]) });
    await expect(openImageMeta(key, "i1", first.meta)).resolves.toEqual({ mime: "image/png", width: 3, height: 2, bytes: 4 });
    expect(server.sealedImages.get("i2")!.thumb).toBeUndefined();
    await expect(openTags(keys, server.finished!.map((tag) => ({ ...tag, seq: 1 })))).resolves.toMatchObject([{ path: "work/项目", pinnedAt: STAMP }]);
  });

  it("carries on after being cut short, with the new passcode or the recovery code and nothing else", async () => {
    const recoveryCode = newRecoveryCode();
    const job = await beginUpgrade("2468", "Memo-2026-x", recoveryCode);
    server.failNext = (path) => (path.startsWith("/api/e2ee/image/") ? new Response('{"code":"AUTH_REQUIRED","error":""}', { status: 401 }) : null);
    await expect(runUpgrade(job)).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
    server.failNext = null;
    expect(openedVault()).toBeNull();

    const state = await getUpgradeState();
    expect(state).toMatchObject({ mode: "migrating", remaining: { memos: 1, images: 2 }, sealed: { memos: 2, images: 0 } });
    await expect(resumeUpgrade(state.keys!, "2468")).rejects.toMatchObject({ code: "INVALID_LOGIN" });
    await expect(resumeUpgrade(state.keys!, newRecoveryCode())).rejects.toMatchObject({ code: "INVALID_LOGIN" });
    await expect(resumeUpgrade(state.keys!, "Memo-2026-x")).resolves.toEqual(job);
    const resumed = await resumeUpgrade(state.keys!, recoveryCode.toLowerCase());
    expect(resumed).toEqual(job);

    await runUpgrade(resumed);
    expect(server.finished).toHaveLength(1);
    // What was sealed before the break was not done twice.
    expect(server.requests.filter((request) => request === "POST /api/e2ee/memos")).toHaveLength(2);
  });

  it("rides out a dropped request, and stops instead of spinning when nothing gets sealed", async () => {
    const job = await beginUpgrade("2468", "Memo-2026-x", newRecoveryCode());
    let drops = 1;
    server.failNext = (path) => (path === "/api/e2ee/memos" && drops-- > 0 ? new Response("", { status: 503 }) : null);
    await runUpgrade(job);
    expect(server.finished).toHaveLength(1);

    server.memos.set("stuck", "never sealed");
    server.failNext = (path) => (path === "/api/e2ee/memos" ? new Response('{"sealed":0}') : null);
    await expect(runUpgrade(job)).rejects.toThrow("did not advance");
  });

  it("starts only with the current passcode", async () => {
    await expect(beginUpgrade("1111", "Memo-2026-x", newRecoveryCode())).rejects.toMatchObject({ code: "WRONG_CURRENT_PASSCODE" });
    expect(server.setup).toBeNull();
  });

  it("keeps long legacy text in the backup and reports what cannot be imported unchanged", async () => {
    const long = "古".repeat(40_001);
    server.memos.set("long", long);
    const warn = vi.fn();
    const file = JSON.parse(await (await backupBeforeUpgrade(undefined, warn)).text());
    expect(file.memos.at(-1).content).toBe(long);
    expect(warn).toHaveBeenCalledExactlyOnceWith({ count: 1, ids: ["long"] });
  });

  it("saves a readable backup beforehand, images included", async () => {
    const progress = vi.fn();
    const file = JSON.parse(await (await backupBeforeUpgrade(progress)).text()) as Record<string, unknown>;
    expect(file).toMatchObject({
      format: "memo-backup",
      version: 1,
      tags: [{ path: "work/项目", pinnedAt: STAMP }],
      memos: [
        { id: "m1", content: "secret one #work", images: [] },
        { id: "m2", content: "", images: [{ id: "i1", mime: "image/png", width: 3, height: 2, dataBase64: "AQIDBA==" }] },
        { id: "m3", content: "第三条", images: [{ id: "i2", dataBase64: "BwgJCg==" }] }
      ]
    });
    expect(progress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]]);
  });
});
