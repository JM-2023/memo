// The app-shell worker's rules (sw/), without a browser: which requests it
// answers, when a copy may stand in for the network, and what may be kept.

import { afterEach, describe, expect, it, vi } from "vitest";
import { networkFirst, PATIENCE_MS, routeOf } from "../sw/routes";
import { belongsToBuild, dropShells, fillShell, fromAnyShell, fromShell, PAGE, pruneShells, refusal, type ShellFile } from "../sw/shell";

const ORIGIN = "https://notes.example";

/** Cache Storage as far as the worker uses it, in memory. */
function memoryCaches(): CacheStorage {
  const stores = new Map<string, Map<string, Response>>();
  const urlOf = (key: RequestInfo | URL) => new URL(key instanceof Request ? key.url : String(key), ORIGIN).href;
  return {
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
    keys: async () => [...stores.keys()],
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name)!;
      return {
        match: async (key: RequestInfo | URL) => entries.get(urlOf(key))?.clone(),
        put: async (key: RequestInfo | URL, response: Response) => void entries.set(urlOf(key), response)
      } as unknown as Cache;
    }
  } as unknown as CacheStorage;
}

function answered(body: string, type: string, init: { status?: number; redirected?: boolean; type?: ResponseType; headers?: Record<string, string> } = {}): Response {
  const response = new Response(body, { status: init.status ?? 200, headers: { "Content-Type": type, ...init.headers } });
  Object.defineProperty(response, "type", { value: init.type ?? "basic" });
  Object.defineProperty(response, "redirected", { value: init.redirected ?? false });
  return response;
}

const page = (entry: string) =>
  `<!doctype html><link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png" /><script src="/theme-init.js"></script><script type="module" crossorigin src="/assets/index-${entry}-v3.1.0.js"></script>`;

/** A deployment: its files, and what the server answers for anything else. */
function deployment(entry: string) {
  const files: ShellFile[] = [
    { path: PAGE },
    { path: "/theme-init.js" },
    { path: "/assets/icons/apple-touch-icon.png" },
    { path: `/assets/index-${entry}-v3.1.0.js` },
    { path: `/assets/StatsModal-${entry}-v3.1.0.js` }
  ];
  const answer = (path: string): Response => {
    if (path === PAGE) return answered(page(entry), "text/html; charset=utf-8", { headers: { "Content-Security-Policy": "default-src 'self'" } });
    if (files.some((file) => file.path === path)) return answered(`${path} of ${entry}`, path.endsWith(".png") ? "image/png" : "text/javascript");
    return path.startsWith("/assets/") ? answered("Not found", "text/html", { status: 404 }) : answered(page(entry), "text/html");
  };
  return { build: entry, files, answer };
}
const A = deployment("AAAAAAAA");
const B = deployment("BBBBBBBB");

const store = (caches: CacheStorage, from: typeof A, server: (path: string) => Response | Promise<Response> = from.answer) => ({
  build: from.build,
  files: from.files,
  caches,
  fetch: vi.fn(async (path: string, _init: RequestInit) => server(path))
});

afterEach(() => {
  vi.useRealTimers();
});

describe("which requests the worker answers", () => {
  const files = new Set(["/", "/theme-init.js", "/assets/icons/icon-192.png", "/assets/index-5aX7TKUJ-v3.0.1.css"]);
  const route = (path: string, mode = "no-cors", method = "GET") => routeOf({ url: new URL(path, ORIGIN).href, mode: mode as RequestMode, method }, ORIGIN, files);

  it("takes a page load, whatever its query", () => {
    expect(route("/", "navigate")).toBe("page");
    expect(route("/?source=pwa", "navigate")).toBe("page");
    expect(route("/any/path/the/app/answers", "navigate")).toBe("page");
  });

  it("never touches the API, the MCP downloads, the model's runtime or another origin", () => {
    for (const mode of ["navigate", "cors", "no-cors"]) {
      for (const path of [
        "/api/sync?since=3",
        "/api",
        "/api/export",
        "/mcp/memo-mcp.mjs",
        "/mcp/memo.mcpb",
        "/assets/ort/1.26.0/ort-wasm-simd-threaded.wasm",
        "/assets/ort/1.26.0/ort-wasm-simd-threaded.mjs",
        "https://huggingface.co/model",
        "https://elsewhere.example/assets/index-5aX7TKUJ-v3.0.1.css"
      ]) {
        expect(route(path, mode), `${mode} ${path}`).toBeNull();
      }
    }
  });

  it("answers only reads", () => {
    for (const method of ["POST", "PUT", "DELETE", "HEAD"]) expect(route("/", "navigate", method)).toBeNull();
  });

  it("knows files named by their content, this build's or not, from files that keep their name", () => {
    for (const path of ["/assets/index-5aX7TKUJ-v3.0.1.css", "/assets/ShareDialog-Dto_iu6--v3.0.1.js", "/assets/index.esm-DwoHwzQb-v3.1.0-beta.1.js", "/assets/STIXTwoMath-tfF5U0vx-v2.9.0.woff2"]) {
      expect(route(path), path).toBe("asset");
    }
    expect(route("/theme-init.js")).toBe("file");
    expect(route("/assets/icons/icon-192.png")).toBe("file");
    expect(route("/assets/icons/unknown.png")).toBeNull();
  });

  it("leaves a file opened as a page, and its own script, to the browser", () => {
    for (const path of ["/sw.js", "/robots.txt", "/favicon.svg"]) expect(route(path, "navigate"), path).toBeNull();
    expect(route("/sw.js")).toBeNull();
  });
});

describe("network first", () => {
  const copy = async () => new Response("copy");

  it("gives the server's answer whatever it is, and does not look at the copy", async () => {
    const look = vi.fn(copy);
    for (const status of [200, 404, 503]) {
      const { response, copied } = await networkFirst(Promise.resolve(new Response("server", { status })), look);
      expect([response.status, copied]).toEqual([status, false]);
    }
    expect(look).not.toHaveBeenCalled();
  });

  it("falls back when there is no network", async () => {
    const { response, copied } = await networkFirst(Promise.reject(new TypeError("offline")), copy);
    expect([await response.text(), copied]).toEqual(["copy", true]);
  });

  it("falls back when the network says nothing for too long, and no earlier", async () => {
    vi.useFakeTimers();
    let answer!: (response: Response) => void;
    const settled = vi.fn();
    const result = networkFirst(new Promise<Response>((resolve) => (answer = resolve)), copy);
    void result.then(settled);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await (await result).response.text()).toBe("copy");
    answer(new Response("late"));
  });

  it("leaves the network's own outcome when there is no copy", async () => {
    await expect(networkFirst(Promise.reject(new TypeError("offline")), async () => undefined)).rejects.toThrow("offline");
    vi.useFakeTimers();
    const slow = new Promise<Response>((resolve) => setTimeout(() => resolve(new Response("slow")), PATIENCE_MS * 2));
    const result = networkFirst(slow, async () => Promise.reject(new Error("storage denied")));
    await vi.advanceTimersByTimeAsync(PATIENCE_MS * 2);
    expect(await (await result).response.text()).toBe("slow");
  });
});

describe("what may be kept", () => {
  it("refuses errors, redirects, other origins' answers and the page under a file's name", () => {
    const js = "/assets/index-AAAAAAAA-v3.1.0.js";
    expect(refusal(js, answered("", "text/javascript"))).toBeNull();
    expect(refusal(js, answered("", "application/javascript; charset=utf-8"))).toBeNull();
    expect(refusal(js, answered("", "text/javascript", { status: 404 }))).toMatch("404");
    expect(refusal(js, answered("", "text/javascript", { status: 206 }))).toMatch("206");
    expect(refusal(js, answered("", "text/javascript", { redirected: true }))).not.toBeNull();
    for (const type of ["opaque", "opaqueredirect", "cors", "error"] as const) expect(refusal(js, answered("", "text/javascript", { type }))).not.toBeNull();
    for (const path of [js, "/theme-init.js", "/assets/icons/icon-192.png", "/manifest.webmanifest", "/assets/x-AAAAAAAA-v1.woff2"]) {
      expect(refusal(path, answered("<!doctype html>", "text/html; charset=utf-8")), path).not.toBeNull();
    }
    expect(refusal("/assets/index-AAAAAAAA-v3.1.0.css", answered("", "text/plain"))).not.toBeNull();
  });

  it("keeps the page only with its Content-Security-Policy", () => {
    expect(refusal(PAGE, A.answer(PAGE))).toBeNull();
    expect(refusal(PAGE, answered(page("AAAAAAAA"), "text/html"))).toMatch("Content-Security-Policy");
    expect(refusal(PAGE, answered("{}", "application/json", { headers: { "Content-Security-Policy": "x" } }))).not.toBeNull();
  });

  it("knows a page of another build by the files it names", () => {
    expect(belongsToBuild(page("AAAAAAAA"), A.files)).toBe(true);
    expect(belongsToBuild(page("BBBBBBBB"), A.files)).toBe(false);
    expect(belongsToBuild("<!doctype html><p>Sign in to the network</p>", A.files)).toBe(false);
    // A zone may add a tag of its own.
    expect(belongsToBuild(`${page("AAAAAAAA")}<script src="/cdn-cgi/scripts/x.js"></script>`, A.files)).toBe(true);
  });
});

describe("a build's copy", () => {
  it("is every file of the build, asked for past the HTTP cache and never through a redirect", async () => {
    const caches = memoryCaches();
    const shell = store(caches, A);
    await fillShell(shell);
    expect(shell.fetch).toHaveBeenCalledTimes(A.files.length);
    for (const [, init] of shell.fetch.mock.calls) expect(init).toMatchObject({ cache: "no-cache", redirect: "error" });
    for (const { path } of A.files) expect(await (await fromShell(shell, path))?.text()).toBe(await A.answer(path).text());
    expect((await fromShell(shell, PAGE))?.headers.get("Content-Security-Policy")).toBe("default-src 'self'");
    // Whole already: nothing is fetched twice.
    await fillShell(shell);
    expect(shell.fetch).toHaveBeenCalledTimes(A.files.length);
  });

  it.each<[string, (path: string) => Response | Promise<Response>]>([
    ["a file is missing", (path) => (path.includes("StatsModal") ? answered("Not found", "text/html", { status: 404 }) : B.answer(path))],
    ["the network goes away half-way", (path) => (path.includes("StatsModal") ? Promise.reject(new TypeError("offline")) : B.answer(path))],
    ["a newer deploy has replaced the page", (path) => (path === PAGE ? A.answer(PAGE) : B.answer(path))],
    ["the server answers with the page for everything", () => B.answer(PAGE)]
  ])("is all or nothing: when %s, the copy before it stays as it was", async (_when, server) => {
    const caches = memoryCaches();
    await fillShell(store(caches, A));
    await expect(fillShell(store(caches, B, server))).rejects.toThrow();
    expect(await caches.keys()).toEqual(["memo-shell-AAAAAAAA"]);
    expect(await fromShell(store(caches, B), PAGE)).toBeUndefined();
    expect(await (await fromShell(store(caches, A), PAGE))?.text()).toBe(page("AAAAAAAA"));
  });

  it("is not used while it is being filled, and is started over after being cut short", async () => {
    const caches = memoryCaches();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const filling = fillShell(store(caches, A, async (path) => (path.includes("StatsModal") ? held.then(() => A.answer(path)) : A.answer(path))));
    await vi.waitFor(async () => expect(await caches.has("memo-shell-AAAAAAAA")).toBe(true));
    expect(await fromShell(store(caches, A), PAGE)).toBeUndefined();
    release();
    await filling;
    expect(await fromShell(store(caches, A), PAGE)).toBeDefined();

    // The browser stopped the worker before the last file.
    const half = await caches.open("memo-shell-BBBBBBBB");
    await half.put(PAGE, answered("stale", "text/html"));
    expect(await fromShell(store(caches, B), PAGE)).toBeUndefined();
    await fillShell(store(caches, B));
    expect(await (await fromShell(store(caches, B), PAGE))?.text()).toBe(page("BBBBBBBB"));
  });

  it("comes back after logging out has cleared Cache Storage", async () => {
    const caches = memoryCaches();
    await fillShell(store(caches, A));
    for (const name of await caches.keys()) await caches.delete(name);
    expect(await fromShell(store(caches, A), PAGE)).toBeUndefined();
    await fillShell(store(caches, A));
    expect(await fromShell(store(caches, A), PAGE)).toBeDefined();
  });

  it("outlives the next deploy for the tabs still open, and no longer", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000 });
    const caches = memoryCaches();
    const C = deployment("CCCCCCCC");
    await caches.open("somebody-else");
    const oldChunk = `${ORIGIN}/assets/StatsModal-AAAAAAAA-v3.1.0.js`;

    await fillShell(store(caches, A));
    await pruneShells(store(caches, A));
    vi.setSystemTime(2_000);
    await fillShell(store(caches, B));
    await pruneShells(store(caches, B));
    expect(await (await fromAnyShell(caches, oldChunk))?.text()).toBe("/assets/StatsModal-AAAAAAAA-v3.1.0.js of AAAAAAAA");

    vi.setSystemTime(3_000);
    await caches.open("memo-shell-HALFDONE");
    await fillShell(store(caches, C));
    await pruneShells(store(caches, C));
    expect(await caches.keys()).toEqual(["somebody-else", "memo-shell-BBBBBBBB", "memo-shell-CCCCCCCC"]);
    expect(await fromAnyShell(caches, oldChunk)).toBeUndefined();

    await dropShells(caches);
    expect(await caches.keys()).toEqual(["somebody-else"]);
  });
});
