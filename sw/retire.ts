/// <reference lib="webworker" />
/**
 * The kill switch: what /sw.js is in a build made with VITE_OFFLINE=0. A
 * browser that has the real worker (sw/worker.ts) fetches this one on its
 * next online load; it removes the copies of the app and then itself. Open
 * tabs keep running and are simply without a worker from their next load on.
 *
 * Deleting /sw.js would not do: Pages answers the missing file with the
 * app's page, which a browser refuses as a worker, and it keeps the old one.
 */
import { dropShells } from "./shell";

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(dropShells(self.caches).then(() => self.registration.unregister()));
});
