/** Shared by the app-shell worker (sw/worker.ts) and the page (src/lib/appShell.ts). */

/** At the root, so its scope is the whole app. */
export const SHELL_WORKER_URL = "/sw.js";

/** The page's word to fetch the copy again if it is gone: logging out clears Cache Storage. */
export const KEEP_SHELL_MESSAGE = "keep-shell";
