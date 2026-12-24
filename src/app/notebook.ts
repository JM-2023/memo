import type { RefObject } from "react";
import type { FeedIntent, FeedMotionResult } from "../lib/feedMotion";
import type { PurgedMemo, SyncState } from "../lib/syncState";
import type { Memo, TagMeta } from "../lib/types";
import type { ToastOptions } from "./toasts";

/**
 * What every action on memos goes through: the notebook as it stands, the
 * ways a change reaches it (and the other tabs), and the way a failure is
 * told. Handed whole to the hooks in this folder.
 */
export interface Notebook {
  /** The latest synced state, for a callback that outlived its render. */
  syncStateRef: RefObject<SyncState>;
  applySyncChanges: (changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => void;
  /** Pull what the server has that this device doesn't. */
  runSync: () => Promise<void>;
  /** Tell this device's other tabs to do the same. */
  notifyPeers: () => void;
  /** A request that may find the session gone: that answer ends it here. */
  guard: <T>(action: () => Promise<T>) => Promise<T | undefined>;
  /** Commit a change with the feed's motion (lib/feedMotion). */
  moveFeed: (intent: FeedIntent, ids: Iterable<string>, apply: () => void) => FeedMotionResult;
  showToast: (text: string, tone?: "error" | "info", options?: ToastOptions) => number;
}
