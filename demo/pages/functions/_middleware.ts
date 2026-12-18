/**
 * The public demo's only Pages Function. The demo's API runs in the
 * visitor's browser (demo/sw.ts), so the server holds no data and no routes:
 * it keeps the app's own middleware (canonical-host redirect, security
 * headers, CSP) and answers an /api request that reached it — the worker not
 * running yet, or not at all — with a plain 503 instead of the SPA page.
 */
import { onRequest as appMiddleware } from "../../../functions/_middleware";
import type { AppContext } from "../../../functions/api/_utils/types";

export async function onRequest(context: AppContext): Promise<Response> {
  if (new URL(context.request.url).pathname.startsWith("/api/")) {
    const answer = async () =>
      new Response(JSON.stringify({ code: "DEMO_OFFLINE", error: "The demo runs in your browser. Reload the page to start it." }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
      });
    return appMiddleware({ ...context, next: answer } as AppContext);
  }
  return appMiddleware(context);
}
