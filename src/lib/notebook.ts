// What the API layer needs to know about the notebook on screen. The server
// cannot read a memo, so work it used to do with the text — renaming a tag,
// refusing an edit that would leave a memo empty — is done here, on the
// memos this device holds. App connects its sync state once.

import type { Memo, TagMeta } from "./types";

export interface NotebookSource {
  memo: (id: string) => Memo | undefined;
  /** Every memo, Trash included. */
  memos: () => Iterable<Memo>;
  tags: () => Iterable<TagMeta>;
  /** False while a cold start is still loading older memos. */
  complete: () => boolean;
  /** Pull what other devices changed. */
  refresh: () => Promise<void>;
}

let source: NotebookSource | null = null;

export function connectNotebook(next: NotebookSource | null): void {
  source = next;
}

export function connectedNotebook(): NotebookSource | null {
  return source;
}
