import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestHarness, type TestHarness } from "wrangler";
import { createSessionCookie } from "../functions/api/_utils/auth";
import type { AppEnv } from "../functions/api/_utils/types";
import { createNotebook, keysFromRecoveryCode, newRecoveryCode, randomBytes, toBase64, wrapNotebookKey } from "../src/lib/e2ee";
import type { NotebookSetup } from "../src/lib/sealed";

// The deployment itself: wrangler.example.toml as it stands, the functions
// compiled as `npm run build` compiles them, and what public/ adds to a build,
// run by workerd with Cloudflare's own asset router in front. Pages gave all of
// this for free; on Workers it depends on the configuration.

const root = resolve(import.meta.dirname, "..");
const SECRET = "worker-deployment-test-secret";
const ORIGIN = "https://notes.example";
const PAGE = "<!doctype html><title>MEMO</title>";

let site: string;
let server: TestHarness;

const get = (path: string, init?: Parameters<TestHarness["fetch"]>[1]) => server.fetch(ORIGIN + path, { redirect: "manual", ...init });

/** Only functions/_middleware.ts sets a CSP, so its absence shows the Worker was not asked. */
const ranTheWorker = (response: Awaited<ReturnType<typeof get>>) => response.headers.has("Content-Security-Policy");

beforeAll(async () => {
  site = mkdtempSync(join(tmpdir(), "memo-worker-"));
  cpSync(join(root, "wrangler.example.toml"), join(site, "wrangler.toml"));
  cpSync(join(root, "migrations"), join(site, "migrations"), { recursive: true });
  cpSync(join(root, "public"), join(site, "dist"), { recursive: true });
  mkdirSync(join(site, "dist", "mcp"), { recursive: true });
  writeFileSync(join(site, "dist", "index.html"), PAGE);
  writeFileSync(join(site, "dist", "assets", "index-abc.js"), "export {};");
  writeFileSync(join(site, "dist", "mcp", "memo-mcp.mjs"), "export {};");

  const [command, ...args] = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts["build:worker"] as string).split(" ");
  expect(command).toBe("wrangler");
  execFileSync(
    process.execPath,
    [join(root, "node_modules/wrangler/bin/wrangler.js"), ...args.map((arg) => arg.replace("=dist-worker", `=${join(site, "dist-worker")}`))],
    { cwd: root, stdio: "pipe", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }
  );

  server = createTestHarness({ root: site, workers: [{ configPath: "wrangler.toml", secrets: { SESSION_SECRET: SECRET } }] });
  await server.listen();
  await server.getWorker().applyD1Migrations("DB");
}, 60_000);

afterAll(async () => {
  await server?.close();
  rmSync(site, { recursive: true, force: true });
});

describe("the app as a Worker", () => {
  it("answers every API route from its function, behind the middleware", async () => {
    const api = join(root, "functions", "api");
    const files = readdirSync(api, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts") && !file.startsWith("_utils"));
    const routes = files.flatMap((file) => {
      const path = `/api/${file.replace(/\.ts$/, "").replace(/(^|\/)index$/, "").replaceAll("[id]", "some-id")}`;
      const methods = [...readFileSync(join(api, file), "utf8").matchAll(/^export (?:async )?function onRequest(Get|Post|Put|Patch|Delete)\b/gm)];
      return methods.map(([, method]) => ({ path, method: method.toUpperCase() }));
    });
    expect(new Set(routes.map((route) => route.path)).size).toBe(files.length);

    for (const { path, method } of routes) {
      const response = await get(path, {
        method,
        ...(method === "GET" ? {} : { body: "{}", headers: { "Content-Type": "application/json", Origin: ORIGIN } })
      });
      const label = `${method} ${path}`;
      // Most refuse a signed-out request with an empty body, each in its own
      // words. A route the build lost would give the page, or a 405.
      expect([404, 405, 500], label).not.toContain(response.status);
      expect(await response.text(), label).not.toBe(PAGE);
      expect(ranTheWorker(response), label).toBe(true);
      expect(response.headers.get("Cache-Control"), label).toBe("no-store");
      expect(response.headers.get("X-Frame-Options"), label).toBe("DENY");
    }
  });

  it("answers assistants that connect by address, and says where they sign in", async () => {
    const refused = await get("/api/mcp", { method: "POST", body: "{}" });
    expect(refused.status).toBe(401);
    const described = /resource_metadata="([^"]+)"/.exec(refused.headers.get("WWW-Authenticate") ?? "")?.[1];
    expect(described).toBe(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`);
    expect(await (await get(new URL(described!).pathname)).json()).toMatchObject({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ORIGIN] });
    for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/api/mcp"]) {
      expect(await (await get(path)).json(), path).toMatchObject({ issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/api/mcp/authorize`, code_challenge_methods_supported: ["S256"] });
    }
    expect((await get("/api/mcp")).status).toBe(405);
    expect((await get("/api/mcp/authorize")).headers.get("Content-Type")).toBe("text/html; charset=utf-8");
  });

  it("gives the app's page to every path that is not a file", async () => {
    for (const path of ["/", "/memo/some-id", "/memo/some-id/", "/no-such.txt?q=1", "/assets", "/api", "/api/no-such-route"]) {
      for (const headers of [{}, { "Sec-Fetch-Mode": "navigate", Accept: "text/html" }]) {
        const response = await get(path, { headers });
        expect(response.status, path).toBe(200);
        expect(await response.text(), path).toBe(PAGE);
        expect(response.headers.get("Content-Type"), path).toBe("text/html; charset=utf-8");
        expect(response.headers.get("Referrer-Policy"), path).toBe("same-origin");
        expect(response.headers.get("X-Robots-Tag"), path).toContain("noindex");
        expect(ranTheWorker(response), path).toBe(true);
      }
    }
    expect((await get("/memo/some-id", { method: "POST" })).status).toBe(405);
    expect((await get("/api/auth/status", { method: "DELETE" })).status).toBe(405);
  });

  it("lets the browser keep the page while it is unchanged", async () => {
    const etag = (await get("/memo/some-id")).headers.get("ETag");
    expect(etag).toBeTruthy();
    const again = await get("/memo/some-id", { headers: { "If-None-Match": etag! } });
    expect(again.status).toBe(304);
    expect(ranTheWorker(again)).toBe(true);
  });

  it("serves files without running the Worker, with the headers of _headers", async () => {
    for (const path of ["/assets/index-abc.js", "/mcp/memo-mcp.mjs", "/favicon.svg", "/robots.txt", "/theme-init.js"]) {
      const response = await get(path);
      expect(response.status, path).toBe(200);
      expect(ranTheWorker(response), path).toBe(false);
      expect(response.headers.get("X-Robots-Tag"), path).toBe("noindex, nofollow, noarchive, noimageindex");
      expect(response.headers.get("X-Content-Type-Options"), path).toBe("nosniff");
      expect(response.headers.get("Cache-Control"), path).toBe("public, max-age=0, must-revalidate");
    }
  });

  it("answers a missing asset with a real 404, never the page", async () => {
    for (const headers of [{}, { "Sec-Fetch-Mode": "navigate", Accept: "text/html" }]) {
      const response = await get("/assets/index-old.js", { headers });
      expect(response.status).toBe(404);
      expect(await response.text()).toContain("Asset not found");
      expect(ranTheWorker(response)).toBe(false);
    }
  });

  it("keeps the build's own manifests to itself", async () => {
    for (const path of ["/_routes.json", "/_headers", "/.assetsignore"]) expect(await (await get(path)).text(), path).toBe(PAGE);
  });

  it("redirects the second hostname to the canonical one", async () => {
    const response = await server.fetch("https://your-worker.your-subdomain.workers.dev/api/auth/status?check=1", { redirect: "manual" });
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe(`${ORIGIN}/api/auth/status?check=1`);
  });

  it("sets a notebook up on localhost, and renews a session that is getting old", async () => {
    const { notebookKey, inboxPublic, sealedInbox } = await createNotebook();
    const unlock = await keysFromRecoveryCode(newRecoveryCode());
    const setup: NotebookSetup = {
      kdf: { alg: "argon2id", salt: toBase64(randomBytes(16)), m: 19_456, t: 2, p: 1 },
      proof: unlock.proof,
      wrappedKey: await wrapNotebookKey(unlock.wrap, "passcode", notebookKey),
      recoveryProof: unlock.proof,
      recoveryWrappedKey: await wrapNotebookKey(unlock.wrap, "recovery", notebookKey),
      inboxPublic,
      sealedInbox
    };
    const created = await server.fetch("http://localhost/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost" },
      body: JSON.stringify(setup)
    });
    expect(created.status).toBe(200);
    expect(created.headers.get("Set-Cookie")).toContain("HttpOnly; Secure; SameSite=Lax");

    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() - 15 * 24 * 60 * 60 * 1000);
    const cookie = (await createSessionCookie({ SESSION_SECRET: SECRET } as AppEnv, 0)).split(";")[0];
    clock.mockRestore();
    const synced = await get("/api/sync", { headers: { Cookie: cookie } });
    expect(synced.status).toBe(200);
    expect(synced.headers.get("Set-Cookie")).toContain("Max-Age=2592000");
    expect(synced.headers.get("Set-Cookie")).not.toContain(cookie);
  });
});
