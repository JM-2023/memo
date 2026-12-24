import type { AppContext } from "../_utils/types";
import { remoteMcp } from "../_utils/remoteMcp";

/** The page where the owner gives an assistant its access key. */
export function onRequestGet(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}

export function onRequestPost(context: AppContext): Promise<Response> {
  return remoteMcp(context);
}
