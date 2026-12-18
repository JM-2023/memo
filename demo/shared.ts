/** Shared by the demo's service worker (demo/sw.ts) and the app (src/lib/demo.ts). */

/** The demo notebook's passcode; the sign-in screen fills it in. */
export const DEMO_PASSCODE = "demo";

/** POST here and the service worker lays the demo notebook out afresh. */
export const DEMO_RESET_PATH = "/api/demo/reset";

/** The service worker's URL, at the root so its scope covers /api/. */
export const DEMO_WORKER_URL = "/demo-sw.js";
