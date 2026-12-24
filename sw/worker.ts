/// <reference lib="webworker" />
/**
 * Keeps a copy of the app itself, so that a load without a network has
 * something to run. It is not a cache in front of the server: online, every
 * page and every request to the API is the server's own answer, and the
 * notebook's data never passes through here.
 *
 * Built by scripts/build-sw.mjs into dist/sw.js with the list of the build's
 * files, so each deploy's worker differs and the browser installs it. To take
 * it off every device, deploy a build with VITE_OFFLINE=0, which puts
 * sw/retire.ts in its place (docs/deployment.md).
 *
 * The public demo has another worker at the same scope (demo/sw.ts). A scope
 * holds one worker, a build ships one of the two, and each page replaces the
 * other's before it relies on its own (src/lib/appShell.ts, src/lib/demo.ts).
 */
import { networkFirst, routeOf } from "./routes";
import { KEEP_SHELL_MESSAGE } from "./shared";
import { fillShell, fromAnyShell, fromShell, PAGE, pruneShells, type ShellFile, type ShellStore } from "./shell";

declare const self: ServiceWorkerGlobalScope;
/** Set by scripts/build-sw.mjs. */
declare const SHELL_BUILD: string;
declare const SHELL_FILES: ShellFile[];

const store: ShellStore = {
  build: SHELL_BUILD,
  files: SHELL_FILES,
  caches: self.caches,
  fetch: (path, init) => fetch(path, init)
};
const paths: ReadonlySet<string> = new Set(SHELL_FILES.map((file) => file.path));

/** Pages running from the copy: their files that keep their name come from it too, not from a newer build. */
const copiedClients = new Set<string>();

let filling: Promise<void> | null = null;
function fill(): Promise<void> {
  filling ??= fillShell(store).finally(() => {
    filling = null;
  });
  return filling;
}

self.addEventListener("install", (event) => {
  // Taking over at once is safe: assets are named by their content, and a
  // tab from the build before still finds its own in that build's copy.
  event.waitUntil(fill().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await pruneShells(store);
      // Starting the worker must not hold up the page's own request.
      await self.registration.navigationPreload?.enable();
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === KEEP_SHELL_MESSAGE) event.waitUntil(fill().catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const route = routeOf(request, self.location.origin, paths);
  if (route === "page") event.respondWith(page(event));
  else if (route === "asset") event.respondWith(fromAnyShell(self.caches, request.url).then((kept) => kept ?? fetch(request)));
  else if (route === "file") event.respondWith(file(event));
});

async function page(event: FetchEvent): Promise<Response> {
  const network = Promise.resolve(event.preloadResponse as Promise<Response | undefined>).then((preloaded) => preloaded ?? fetch(event.request));
  const { response, copied } = await networkFirst(network, () => fromShell(store, PAGE));
  if (copied) copiedClients.add(event.resultingClientId);
  return response;
}

async function file(event: FetchEvent): Promise<Response> {
  const copy = () => fromShell(store, new URL(event.request.url).pathname);
  if (copiedClients.has(event.clientId)) return (await copy()) ?? fetch(event.request);
  return (await networkFirst(fetch(event.request), copy)).response;
}
