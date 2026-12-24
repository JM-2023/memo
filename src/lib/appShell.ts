// The page's side of the worker that keeps the app itself on this device
// (sw/worker.ts), so a reload without a network still has something to load.
// The worker never sees a memo: the notebook's own copy is lib/cache.ts's.

import { KEEP_SHELL_MESSAGE, SHELL_WORKER_URL } from "../../sw/shared";
import { onOfflineKept } from "./offlineUnlock";

const DROPPED_KEY = "memo:worker-dropped";

/** Undefined over plain HTTP and in some private windows, whatever the DOM types say. */
function workers(): ServiceWorkerContainer | undefined {
  return navigator.serviceWorker;
}

function isShellWorker(worker: ServiceWorker): boolean {
  return new URL(worker.scriptURL).pathname === SHELL_WORKER_URL;
}

/**
 * An origin that served the public demo keeps the demo's worker, which
 * answers /api with a notebook of its own; behind it this app would never
 * reach its server. One scope holds one worker, so the demo's has to go
 * before anything is fetched. Resolves true when the page must be loaded
 * again to be rid of it; tried once in a row, so it can never loop.
 */
export async function dropForeignWorker(): Promise<boolean> {
  const controller = workers()?.controller;
  try {
    if (!controller || isShellWorker(controller)) {
      sessionStorage.removeItem(DROPPED_KEY);
      return false;
    }
    if (sessionStorage.getItem(DROPPED_KEY)) return false;
    sessionStorage.setItem(DROPPED_KEY, "1");
    const registration = await workers()?.getRegistration();
    return (await registration?.unregister()) === true;
  } catch {
    return false;
  }
}

/** Install or update the worker once the page has what it needs for itself. */
export function registerAppShell(): void {
  const container = workers();
  if (!container) return;
  const register = () => {
    container.register(SHELL_WORKER_URL, { updateViaCache: "none" }).then(
      () => keepAppShell(),
      // Refused by the browser, or no worker at that address: the app runs
      // as it does without one, and only an offline reload is lost.
      () => undefined
    );
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
  // Signing in again after a logout, without a reload in between.
  onOfflineKept(() => void keepAppShell());
}

/** Have the worker make sure its copy is whole. */
export async function keepAppShell(): Promise<void> {
  try {
    const worker = (await workers()?.getRegistration())?.active;
    if (worker && isShellWorker(worker)) worker.postMessage(KEEP_SHELL_MESSAGE);
  } catch {
    // Best-effort, like the registration.
  }
}
