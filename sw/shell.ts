// The worker's copy of the app: one cache per build, filled as a whole.
//
// A page and the files it names are only ever used together, so a build's
// cache counts once everything in it has arrived and been checked, which its
// last entry records. Until then the copy before it stays in charge.

/** One file of a build, as scripts/build-sw.mjs lists it; the page itself is "/". */
export interface ShellFile {
  path: string;
  /** Subresource Integrity hash of what runs or is laid out; the browser refuses anything else under that name. */
  integrity?: string;
}

const PREFIX = "memo-shell-";
/** Not a path the server has; its value is when the copy was completed. */
const COMPLETE = "/.memo-shell-complete";

export const PAGE = "/";

export function shellCacheName(build: string): string {
  return PREFIX + build;
}

/** Why an answer may not be kept, or null when it may. */
export function refusal(path: string, response: Pick<Response, "status" | "type" | "redirected" | "headers">): string | null {
  if (response.type !== "basic" || response.redirected) return "it came from somewhere else";
  if (response.status !== 200) return `it was answered with ${response.status}`;
  const type = response.headers.get("Content-Type") ?? "";
  if (path === PAGE) {
    if (!type.includes("text/html")) return `it is ${type || "of no type"}`;
    // Pages can serve the page without its middleware (a spent Functions
    // quota). Kept like that, it would run offline without its policy.
    return response.headers.has("Content-Security-Policy") ? null : "it has no Content-Security-Policy";
  }
  // The server answers a missing file outside /assets/ with the app's page.
  if (type.includes("text/html")) return "it is the page, not the file";
  if (path.endsWith(".js") && !type.includes("javascript")) return `it is ${type || "of no type"}`;
  if (path.endsWith(".css") && !type.includes("text/css")) return `it is ${type || "of no type"}`;
  return null;
}

/**
 * Whether a page belongs to this build: every asset it names is one of the
 * build's files. The names carry the content's hash, so a page a newer deploy
 * put there while this build was being fetched does not pass. (Compared by
 * what it names, not byte for byte: a zone may add a tag of its own.)
 */
export function belongsToBuild(html: string, files: readonly ShellFile[]): boolean {
  const paths = new Set(files.map((file) => file.path));
  const named = Array.from(html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)/g), ([, path]) => path);
  return named.some((path) => path.endsWith(".js")) && named.every((path) => paths.has(path));
}

export interface ShellStore {
  build: string;
  files: readonly ShellFile[];
  caches: CacheStorage;
  fetch: (path: string, init: RequestInit) => Promise<Response>;
}

async function completedAt(caches: CacheStorage, name: string): Promise<number | null> {
  if (!(await caches.has(name))) return null;
  const mark = await (await caches.open(name)).match(COMPLETE);
  return mark ? Number(await mark.text()) : null;
}

/** Fetch this build's files, all of them or none. Rejects when one is not what the build made. */
export async function fillShell({ build, files, caches, fetch }: ShellStore): Promise<void> {
  const name = shellCacheName(build);
  if ((await completedAt(caches, name)) !== null) return;
  // Leftovers of a fill that was cut short.
  await caches.delete(name);
  const cache = await caches.open(name);
  try {
    await Promise.all(
      files.map(async ({ path, integrity }) => {
        // no-cache: the HTTP cache may answer, once the server has confirmed it.
        const response = await fetch(path, { cache: "no-cache", redirect: "error", integrity });
        const issue = refusal(path, response);
        if (issue) throw new Error(`${path} cannot be kept: ${issue}.`);
        if (path === PAGE && !belongsToBuild(await response.clone().text(), files)) {
          throw new Error("The server is serving another build of the page.");
        }
        await cache.put(path, response);
      })
    );
    await cache.put(COMPLETE, new Response(String(Date.now())));
  } catch (cause) {
    await caches.delete(name);
    throw cause;
  }
}

/** One file of this build's copy, if the copy is whole. */
export async function fromShell({ build, caches }: Pick<ShellStore, "build" | "caches">, path: string): Promise<Response | undefined> {
  const name = shellCacheName(build);
  if ((await completedAt(caches, name)) === null) return undefined;
  return (await caches.open(name)).match(path);
}

/**
 * A file named by its content, from whichever build's copy has it: a tab
 * opened before a deploy still finds the parts it has yet to load.
 */
export async function fromAnyShell(caches: CacheStorage, url: string): Promise<Response | undefined> {
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX)) continue;
    const kept = await (await caches.open(name)).match(url, { ignoreVary: true });
    if (kept) return kept;
  }
  return undefined;
}

/** Called once this build's copy is whole: keep it and the one before it, for the tabs still running that one. */
export async function pruneShells({ build, caches }: Pick<ShellStore, "build" | "caches">): Promise<void> {
  const others: { name: string; at: number }[] = [];
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== shellCacheName(build)) others.push({ name, at: (await completedAt(caches, name)) ?? -1 });
  }
  others.sort((a, b) => b.at - a.at);
  const drop = others.filter(({ at }, index) => index > 0 || at < 0);
  await Promise.all(drop.map(({ name }) => caches.delete(name)));
}

export async function dropShells(caches: CacheStorage): Promise<void> {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(PREFIX)).map((name) => caches.delete(name)));
}
