import type { AppContext } from "../_utils/types";
import { signIn } from "./login";

/** This route accepts only a proof, including while the notebook is being upgraded. */
export function onRequestPost(context: AppContext): Promise<Response> {
  return signIn(context, true);
}
