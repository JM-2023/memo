import type { AppContext } from "../_utils/types";
import { remoteMcp } from "../_utils/remoteMcp";

/** OAuth: an assistant introduces itself. */
export function onRequestPost(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
