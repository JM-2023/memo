import { describe, expect, it, vi } from "vitest";
import { onRequest } from "../functions/_middleware";
import type { AppContext, AppEnv } from "../functions/api/_utils/types";

function context(url: string, next: () => Promise<Response>, env: Partial<AppEnv> = {}): AppContext {
  return {
    request: new Request(url),
    env: env as AppEnv,
    functionPath: new URL(url).pathname,
    params: {},
    data: {},
    waitUntil() {},
    passThroughOnException() {},
    next
  } as AppContext;
}

describe("Pages canonical host routing", () => {
  it("redirects only the configured production Pages hostname", async () => {
    const env = {
      CANONICAL_HOST: "notes.example",
      PRODUCTION_PAGES_HOST: "project.pages.dev"
    };
    const productionNext = vi.fn(async () => new Response("unexpected"));
    const production = await onRequest(context("https://project.pages.dev/api/status?check=1", productionNext, env));

    expect(production.status).toBe(301);
    expect(production.headers.get("Location")).toBe("https://notes.example/api/status?check=1");
    expect(productionNext).not.toHaveBeenCalled();

    const previewNext = vi.fn(async () => new Response("preview-ok"));
    const preview = await onRequest(context("https://a1b2c3.project.pages.dev/api/status", previewNext, env));

    expect(preview.status).toBe(200);
    await expect(preview.text()).resolves.toBe("preview-ok");
    expect(previewNext).toHaveBeenCalledOnce();
  });

  it("keeps Pages hosts unchanged when deployment host variables are absent", async () => {
    const next = vi.fn(async () => new Response("unconfigured"));
    const response = await onRequest(context("https://project.pages.dev/api/status", next));

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("unconfigured");
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("the app-shell worker", () => {
  it("is asked for again on every check, whatever an asset server or a zone would let a browser keep", async () => {
    const next = async () => new Response("", { headers: { "Content-Type": "text/javascript", "Cache-Control": "public, max-age=14400" } });
    const worker = await onRequest(context("https://notes.example/sw.js", next));
    expect(worker.headers.get("Cache-Control")).toBe("no-cache");
    const page = await onRequest(context("https://notes.example/", next));
    expect(page.headers.get("Cache-Control")).toBe("public, max-age=14400");
  });

  it("may run, and the page may have a manifest, under the policy the kept page carries on", async () => {
    const response = await onRequest(context("https://notes.example/", async () => new Response("<!doctype html>")));
    const policy = new Map(
      response.headers
        .get("Content-Security-Policy")!
        .split("; ")
        .map((directive) => [directive.split(" ")[0], directive.split(" ").slice(1)] as const)
    );
    expect(policy.get("worker-src")).toContain("'self'");
    expect(policy.get("manifest-src")).toEqual(["'self'"]);
    expect(policy.get("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
  });
});
