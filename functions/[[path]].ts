import type { AppContext } from "./api/_utils/types";

/**
 * Every path no other function claims: a file in dist/, or the app's page.
 *
 * Pages already answers an unknown path with index.html. Workers static assets
 * can do so too, but then for a missing /assets/ file as well, and a browser
 * that asks for a script from the previous release must get a 404, not HTML
 * (wrangler.example.toml). So on Workers a miss arrives here as a 404 and is
 * answered with the page; on Pages the second fetch never happens.
 */
export async function onRequest(context: AppContext): Promise<Response> {
  const response = await context.next();
  if (response.status !== 404) return response;
  return context.env.ASSETS.fetch(new Request(new URL("/", context.request.url), context.request));
}
