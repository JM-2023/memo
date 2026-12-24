import type { AppContext } from "../../api/_utils/types";
import { remoteMcp } from "../../api/_utils/remoteMcp";

/** How an assistant finds the sign-in (RFC 8414). */
export function onRequestGet(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
