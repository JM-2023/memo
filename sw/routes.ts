// Which requests the worker answers, and in what order it asks the network
// and its copy. Nothing here touches Cache Storage, so the tests can put
// every rule to the question without a browser (tests/appShellWorker.test.ts).

/**
 * page:  a navigation to the app. The network's answer, so an online load
 *        runs what the server serves now; the copy only when there is none.
 * asset: a file named by its content. A copy can never be stale.
 * file:  a file of the shell that keeps its name between builds
 *        (theme-init.js, the icons). Like a page.
 */
export type Route = "page" | "asset" | "file";

/** What Vite names after a file's content and the app's version (vite.config.ts); /assets/ort/ is a folder deeper. */
const CONTENT_NAMED = /^\/assets\/[^/]+-[\w-]{8}-v[^/]+\.[a-z0-9]+$/;

/** Null leaves the request to the browser, as if there were no worker. */
export function routeOf(request: Pick<Request, "method" | "mode" | "url">, origin: string, files: ReadonlySet<string>): Route | null {
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== origin) return null;
  const { pathname } = url;
  if (/^\/(?:api|mcp|assets\/ort)(?:\/|$)/.test(pathname)) return null;
  // The server answers every path that is not a file with the app.
  if (request.mode === "navigate") return pathname.includes(".") ? null : "page";
  if (CONTENT_NAMED.test(pathname)) return "asset";
  return files.has(pathname) ? "file" : null;
}

/** A connection that has said nothing for this long is as good as none. */
export const PATIENCE_MS = 8_000;

/**
 * The network's answer, whatever it is: a redirect to a sign-in page or an
 * error is the server's to give. The copy takes over only when the network
 * fails, or keeps silent for longer than `patience`; without a copy the
 * network's own outcome stands.
 */
export async function networkFirst(
  network: Promise<Response>,
  copy: () => Promise<Response | undefined>,
  patience = PATIENCE_MS
): Promise<{ response: Response; copied: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = network.catch(() => null);
  const silence = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), patience);
  });
  const response = await Promise.race([answer, silence]);
  clearTimeout(timer);
  if (response) return { response, copied: false };
  const copied = await copy().catch(() => undefined);
  if (copied) return { response: copied, copied: true };
  return { response: await network, copied: false };
}
