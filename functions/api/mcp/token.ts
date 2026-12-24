import type { AppContext } from "../_utils/types";
import { remoteMcp } from "../_utils/remoteMcp";

/** OAuth: an authorization code for the access key it was made from. */
export function onRequestPost(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
