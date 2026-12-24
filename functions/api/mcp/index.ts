import type { AppContext } from "../_utils/types";
import { remoteMcp } from "../_utils/remoteMcp";

/** The MCP endpoint. Anything but a POST is answered with a 405, which is how MCP says there is no stream. */
export function onRequestPost(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}

export function onRequest(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
