import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_REQUEST_TIMEOUT_MS,
  API_UPLOAD_TIMEOUT_MAX_MS,
  ApiError,
  AuthRequiredError,
  batchMemos,
  createMemo,
  getAuthStatus,
  isSessionRevoked,
  lastAuthLossWasRevocation,
  requestTimeoutMs,
  syncSince,
  updateMemo
} from "../src/lib/api";
import { memoKeyOf, openMemoText, type NotebookKeys } from "../src/lib/e2ee";
import { connectNotebook } from "../src/lib/notebook";
import type { Memo } from "../src/lib/types";
import { lockVault } from "../src/lib/vault";
import { openTestVault, sealedMemo } from "./notebook";

let keys: NotebookKeys;
beforeEach(async () => {
  keys = await openTestVault();
});

function abortablePendingFetch(_input: string | URL | Request, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener(
      "abort",
      () => reject(init.signal?.reason ?? new DOMException("Aborted", "AbortError")),
      { once: true }
    );
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("API request lifetime", () => {
  it("turns an indefinitely pending request into a typed timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(abortablePendingFetch));

    const request = getAuthStatus();
    const failure = expect(request).rejects.toMatchObject<ApiError>({ code: "REQUEST_TIMEOUT", status: 408 });
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);

    await failure;
  });

  it("keeps the timeout active while the response body is being read", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: string | URL | Request, init?: RequestInit) =>
        Promise.resolve({
          ok: true,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
            })
        } as Response)
      )
    );

    const request = getAuthStatus();
    const failure = expect(request).rejects.toMatchObject({ code: "REQUEST_TIMEOUT", status: 408 });
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);

    await failure;
  });

  it("preserves a caller abort instead of reporting it as a timeout", async () => {
    vi.stubGlobal("fetch", vi.fn(abortablePendingFetch));
    const controller = new AbortController();

    const request = syncSince(10, { signal: controller.signal });
    controller.abort(new DOMException("Stopped", "AbortError"));

    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("API uploads", () => {
  /** Sealing the body is real work on a real clock; the request follows it. */
  async function untilSent(sent: () => boolean) {
    const deadline = performance.now() + 4_000;
    while (!sent() && performance.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
    if (!sent()) throw new Error("The request was not sent");
  }

  function pendingImages(count: number, chars: number) {
    return Array.from({ length: count }, (_, index) => ({
      id: `image-${index}`,
      dataBase64: "A".repeat(chars),
      mime: "image/webp",
      width: 1600,
      height: 1200,
      previewUrl: `blob:${index}`
    }));
  }

  it("scales the request lifetime with the body size, up to a ceiling", () => {
    expect(requestTimeoutMs(0)).toBe(API_REQUEST_TIMEOUT_MS);
    expect(requestTimeoutMs(1_000_000)).toBe(API_REQUEST_TIMEOUT_MS + 15_000);
    expect(requestTimeoutMs(11_000_000)).toBe(API_UPLOAD_TIMEOUT_MAX_MS);
  });

  it("does not give up on a large upload at the base 30s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fetchMock = vi.fn(abortablePendingFetch);
    vi.stubGlobal("fetch", fetchMock);

    const request = createMemo("big-upload", "", pendingImages(3, 900_000));
    let settled = false;
    void request.catch(() => undefined).finally(() => (settled = true));
    await untilSent(() => fetchMock.mock.calls.length > 0);
    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS + 1_000);
    expect(settled).toBe(false);

    const failure = expect(request).rejects.toMatchObject({ code: "REQUEST_TIMEOUT" });
    await vi.advanceTimersByTimeAsync(requestTimeoutMs(String(fetchMock.mock.calls[0][1]?.body).length));
    await failure;
  });

  it("reports an unreachable server as a typed network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));

    await expect(getAuthStatus()).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
  });

  it("sends image saves over XHR with upload progress and keeps typed server errors", async () => {
    const sent: { method: string; path: string; body: string | null }[] = [];
    class FakeXhr {
      status = 0;
      statusText = "";
      responseText = "";
      responseType = "";
      upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      onloadend: (() => void) | null = null;
      private method = "";
      private path = "";
      open(method: string, path: string) {
        this.method = method;
        this.path = path;
      }
      setRequestHeader() {}
      abort() {}
      send(body: string | null) {
        sent.push({ method: this.method, path: this.path, body });
        queueMicrotask(() => {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 });
          this.upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 });
          this.status = 507;
          this.responseText = JSON.stringify({ code: "STORAGE_FULL", error: "The D1 database is full." });
          this.onload?.();
          this.onloadend?.();
        });
      }
    }
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const progress: number[] = [];

    await expect(
      createMemo("with-image", "photo", pendingImages(1, 12), { onUploadProgress: (fraction) => progress.push(fraction) })
    ).rejects.toMatchObject({ code: "STORAGE_FULL", status: 507 });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", path: "/api/memos" });
    const body = JSON.parse(sent[0].body ?? "{}") as { id: string; content: string; images: unknown[] };
    expect(body.id).toBe("with-image");
    expect(body.images).toHaveLength(1);
    // Nothing readable leaves the device: not the text, not the bytes, not what kind of file it is.
    expect(sent[0].body).not.toMatch(/photo|AAAAAAAA|image\/webp|1600/);
    await expect(openMemoText(await memoKeyOf(keys, "with-image"), "with-image", body.content)).resolves.toBe("photo");
    expect(progress).toEqual([0.25, 1]);
  });

  it("turns an XHR network failure into the same typed network error", async () => {
    class OfflineXhr {
      upload = { onprogress: null };
      responseType = "";
      onerror: (() => void) | null = null;
      onloadend: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      abort() {}
      send() {
        queueMicrotask(() => {
          this.onerror?.();
          this.onloadend?.();
        });
      }
    }
    vi.stubGlobal("XMLHttpRequest", OfflineXhr);

    await expect(
      updateMemo("memo-1", { expectedSeq: 1, addImages: pendingImages(1, 12) }, { onUploadProgress: () => undefined })
    ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  describe("XHR upload lifetime", () => {
    // An XHR that never finishes on its own: the test drives its upload events,
    // and abort() fires onabort/onloadend the way a browser does.
    class ControlledXhr {
      static last: ControlledXhr | null = null;
      upload: {
        onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null;
        onload: (() => void) | null;
      } = { onprogress: null, onload: null };
      responseType = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      onloadend: (() => void) | null = null;
      aborted = false;
      constructor() {
        ControlledXhr.last = this;
      }
      open() {}
      setRequestHeader() {}
      bodyLength = 0;
      send(body: string | null) {
        this.bodyLength = body?.length ?? 0;
      }
      abort() {
        this.aborted = true;
        this.onabort?.();
        this.onloadend?.();
      }
      progress(loaded: number, total: number) {
        this.upload.onprogress?.({ lengthComputable: true, loaded, total });
      }
    }

    async function startUpload() {
      ControlledXhr.last = null;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      vi.stubGlobal("XMLHttpRequest", ControlledXhr);
      const images = pendingImages(3, 900_000);
      const request = createMemo("slow-upload", "", images, { onUploadProgress: () => undefined });
      let settled = false;
      void request.catch(() => undefined).finally(() => (settled = true));
      await untilSent(() => (ControlledXhr.last?.bodyLength ?? 0) > 0);
      const xhr = ControlledXhr.last as unknown as ControlledXhr;
      return { request, xhr, isSettled: () => settled, lifetime: requestTimeoutMs(xhr.bodyLength) };
    }

    it("keeps an upload that is still sending past the size-scaled ceiling", async () => {
      const { xhr, isSettled } = await startUpload();
      // 230s of slow but steady progress, past the 180s ceiling.
      for (let step = 1; step < 24; step += 1) {
        await vi.advanceTimersByTimeAsync(10_000);
        xhr.progress(step, 24);
      }
      expect(23 * 10_000).toBeGreaterThan(API_UPLOAD_TIMEOUT_MAX_MS);
      expect(isSettled()).toBe(false);
      expect(xhr.aborted).toBe(false);
      xhr.abort();
    });

    it("reports an upload that stops making progress as a connection problem", async () => {
      const { request, xhr } = await startUpload();
      await vi.advanceTimersByTimeAsync(5_000);
      xhr.progress(10, 100);

      const failure = expect(request).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
      await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);
      await failure;
      expect(xhr.aborted).toBe(true);
    });

    it("bounds the wait for the reply once the body is out with REQUEST_TIMEOUT", async () => {
      const { request, xhr, isSettled, lifetime } = await startUpload();
      xhr.progress(100, 100);
      xhr.upload.onload?.();
      await vi.advanceTimersByTimeAsync(lifetime - 1_000);
      expect(isSettled()).toBe(false);

      const failure = expect(request).rejects.toMatchObject({ code: "REQUEST_TIMEOUT", status: 408 });
      await vi.advanceTimersByTimeAsync(1_000);
      await failure;
      expect(xhr.aborted).toBe(true);
    });
  });
});

describe("memo changes", () => {
  const plain = (id: string, overrides: Partial<Memo> = {}): Memo => ({
    id,
    content: `text of ${id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    pinnedAt: null,
    deletedAt: null,
    seq: 1,
    images: [],
    ...overrides
  });
  function notebookOf(...memos: Memo[]) {
    connectNotebook({
      memo: (id) => memos.find((memo) => memo.id === id),
      memos: () => memos,
      tags: () => [],
      complete: () => true,
      refresh: async () => ({ cursor: 1, syncEpoch: "test" })
    });
  }
  afterEach(() => connectNotebook(null));

  it("opens the memo a save lost to, so the conflict can be shown", async () => {
    notebookOf(plain("m1"));
    const current = await sealedMemo(keys, { id: "m1", content: "written elsewhere", seq: 5 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "VERSION_CONFLICT", error: "Changed", current }), { status: 409 })));
    await expect(updateMemo("m1", { expectedSeq: 1, content: "mine" })).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
      current: { id: "m1", content: "written elsewhere", seq: 5 }
    });
  });

  it("checks the limits the server can no longer see, before anything is sent", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    notebookOf(plain("m1"), plain("broken", { unreadable: true }));
    await expect(createMemo("new", "  ", [])).rejects.toMatchObject({ code: "MEMO_EMPTY" });
    await expect(createMemo("new", "x".repeat(40_001), [])).rejects.toMatchObject({ code: "MEMO_CONTENT_TOO_LONG", params: { max: 40_000 } });
    await expect(updateMemo("m1", { expectedSeq: 1, content: "" })).rejects.toMatchObject({ code: "MEMO_EMPTY" });
    await expect(updateMemo("broken", { expectedSeq: 1, content: "over it" })).rejects.toMatchObject({ code: "MEMO_UNREADABLE" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends no text for an edit that changed nothing", async () => {
    notebookOf(plain("m1"));
    const fetchMock = vi.fn(async (_input: unknown, _init?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await updateMemo("m1", { expectedSeq: 1, content: "text of m1", pinned: true });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ pinned: true, expectedSeq: 1 });
  });

  it("asks for the passcode instead of sending anything while the notebook is locked", async () => {
    lockVault();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createMemo("new", "text", [])).rejects.toMatchObject({ name: "AuthRequiredError", params: { reason: "locked" } });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("memo batch requests", () => {
  const items = (n: number): Memo[] =>
    Array.from({ length: n }, (_, index) => ({
      id: `m${index}`,
      content: `text ${index}`,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      pinnedAt: null,
      deletedAt: null,
      seq: index + 1,
      images: []
    }));
  const jsonResponse = (status: number, body: unknown) =>
    ({ ok: status < 400, status, json: () => Promise.resolve(body) }) as Response;

  it("chunks a large selection and reports settled items after each request", async () => {
    const fetchMock = vi.fn((_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { items: { id: string; expectedSeq: number }[] };
      return Promise.resolve(
        jsonResponse(200, {
          patches: body.items.map((item) => ({ id: item.id, deletedAt: "2026-01-01T00:00:00.000Z", seq: 900 })),
          purged: [],
          failed: []
        })
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const progress: number[] = [];

    const result = await batchMemos("trash", items(450), { onProgress: (settled) => progress.push(settled) });

    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as { items: unknown[] });
    expect(bodies.map((body) => body.items.length)).toEqual([200, 200, 50]);
    expect(bodies[0].items[0]).toEqual({ id: "m0", expectedSeq: 1 });
    expect(progress).toEqual([200, 400, 450]);
    expect(result.patches).toHaveLength(450);
    expect(result.failed).toEqual([]);
  });

  it("tags on this device and sends the new text sealed, in smaller chunks", async () => {
    const sent: { op: string; items: { id: string; expectedSeq: number; content: string }[] }[] = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as (typeof sent)[number];
      sent.push(body);
      return jsonResponse(200, { written: body.items.map(({ id }) => ({ id, seq: 900, updatedAt: "2026-01-02T00:00:00.000Z" })), stale: [], failed: [] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const already = { ...items(1)[0], id: "tagged", content: "has #work" };

    const result = await batchMemos("tag", [...items(31), already], { tag: "work" });

    expect(sent.map((body) => [body.op, body.items.length])).toEqual([["rewrite", 30], ["rewrite", 1]]);
    expect(JSON.stringify(sent)).not.toContain("work");
    const [first] = sent[0].items;
    await expect(openMemoText(await memoKeyOf(keys, "m0"), "m0", first.content)).resolves.toBe(result.memos[0].content);
    expect(result.memos[0]).toMatchObject({ id: "m0", seq: 900 });
    expect(result.memos[0].content).toMatch(/^text 0\s+#work$/);
    expect(result.unchanged).toEqual(["tagged"]);
  });

  it("does a memo again from its new text when another device got there first", async () => {
    const changed = await sealedMemo(keys, { id: "m0", content: "rewritten elsewhere", seq: 7 });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { written: [], stale: [changed], failed: [] }))
      .mockResolvedValueOnce(jsonResponse(200, { written: [{ id: "m0", seq: 8, updatedAt: "2026-01-02T00:00:00.000Z" }], stale: [], failed: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await batchMemos("tag", items(1), { tag: "work" });

    expect((JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as { items: { expectedSeq: number }[] }).items[0].expectedSeq).toBe(7);
    expect(result.memos).toHaveLength(1);
    expect(result.memos[0].content).toMatch(/^rewritten elsewhere\s+#work$/);
  });

  it("keeps committed chunks and fails the rest when a request fails, but rethrows a lost session", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { patches: [{ id: "m0", deletedAt: null, seq: 5 }], purged: [], failed: [] }))
      .mockResolvedValueOnce(jsonResponse(500, { code: "INTERNAL_ERROR", error: "boom" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await batchMemos("restore", items(450));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.patches).toEqual([{ id: "m0", deletedAt: null, seq: 5 }]);
    expect(result.failed).toHaveLength(250);
    expect(result.failed[0]).toMatchObject({ id: "m200", code: "INTERNAL_ERROR" });

    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonResponse(401, { code: "AUTH_REQUIRED", error: "Authentication required" }))));
    await expect(batchMemos("trash", items(2))).rejects.toBeInstanceOf(AuthRequiredError);
  });
});

describe("auth loss reasons", () => {
  function respond401(params?: Record<string, string>) {
    const body = JSON.stringify({ code: "AUTH_REQUIRED", error: "Authentication required", ...(params ? { params } : {}) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 401 })));
  }

  it("tells a revoked session from one that merely expired", async () => {
    respond401({ reason: "revoked" });
    const revoked = await syncSince(0).catch((cause: unknown) => cause);
    expect(isSessionRevoked(revoked)).toBe(true);
    expect(lastAuthLossWasRevocation()).toBe(true);

    respond401();
    const expired = await syncSince(0).catch((cause: unknown) => cause);
    expect(expired).toBeInstanceOf(AuthRequiredError);
    expect(isSessionRevoked(expired)).toBe(false);
    expect(lastAuthLossWasRevocation()).toBe(false);
  });
});
