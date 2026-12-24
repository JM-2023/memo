import type { AppContext } from "../../api/_utils/types";
import { remoteMcp } from "../../api/_utils/remoteMcp";

/** What the MCP endpoint asks for (RFC 9728). */
export function onRequestGet(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
