/**
 * The public demo build (npm run build:demo). Its API is the real one, run by
 * a service worker over a private in-browser notebook (demo/sw.ts), so the
 * app must not ask for anything before that worker controls the page.
 */
import { DEMO_PASSCODE, DEMO_RESET_PATH, DEMO_WORKER_URL } from "../../demo/shared";

export const DEMO_MODE = import.meta.env.VITE_DEMO === "1";
export { DEMO_PASSCODE };

/**
 * The app itself keeps a worker at this scope too (sw/worker.ts), and an
 * origin may have served the app before. One scope holds one worker, so
 * registering the demo's replaces it; until then its presence says nothing
 * about who answers /api.
 */
function isDemoWorker(worker: ServiceWorker | null): boolean {
  return worker !== null && new URL(worker.scriptURL).pathname === DEMO_WORKER_URL;
}

/** Resolves once the demo's worker answers this page's /api requests. */
export async function startDemoSandbox(): Promise<void> {
  if (!("serviceWorker" in navigator)) throw new Error("This browser cannot run the demo: service workers are unavailable.");
  const container = navigator.serviceWorker;
  const registration = await container.register(DEMO_WORKER_URL, { scope: "/" });
  if (isDemoWorker(container.controller)) return;
  const claimed = new Promise<void>((resolve) => container.addEventListener("controllerchange", () => resolve(), { once: true }));
  // A first visit is claimed as the worker activates; a hard reload leaves
  // the page uncontrolled under an already active worker, which claims it
  // when asked.
  const ready = await container.ready;
  (ready.active ?? registration.active)?.postMessage("claim");
  await claimed;
}

/** Lays the demo notebook out afresh and reloads into it. */
export async function resetDemo(): Promise<void> {
  await fetch(DEMO_RESET_PATH, { method: "POST" });
  window.location.reload();
}
