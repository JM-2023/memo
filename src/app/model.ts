import { ApiError } from "../lib/api";
import type { Memo, SortKey } from "../lib/types";

/** `upgrade`: signed in to a notebook the server can still read, which this app encrypts before it opens. */
export type Phase = "checking" | "error" | "login" | "upgrade" | "ready";

/** The session is good, but the server holds this notebook in a form it can read: encrypt it first. */
export const needsUpgrade = (cause: unknown) => cause instanceof ApiError && cause.code === "E2EE_SETUP_REQUIRED";

/** Cold-start pages still arriving after the first one rendered. */
export interface BootstrapLoad {
  /** Memos at the frozen cursor, from the first page; null if unknown. */
  total: number | null;
  /** Pages keep failing; the next attempt resumes from the same cursor. */
  failed: boolean;
}

export interface BootstrapJob {
  after: string;
  snapshot: number;
  syncEpoch: string;
  failures: number;
  timer: number;
  running: boolean;
}

/** Retries of a failed background page; the notice says so from the second miss. */
export const BOOTSTRAP_RETRY_MAX_MS = 30_000;
export const BOOTSTRAP_FAILED_AFTER = 2;

export type View = "memos" | "trash" | "review";

export interface PendingBatchTag {
  /** Which entry point armed it — the selection toolbar or one card's menu. */
  scope: "selection" | "memo";
  tag: string;
  changed: Memo[];
  retryIds: string[];
  failedCount: number;
  firstFailure: string | null;
  alreadyTagged: number;
  targetCount: number;
}

export const SORT_KEYS: SortKey[] = ["created-desc", "created-asc", "updated-desc", "updated-asc"];
export const EMPTY_TAGS: string[] = [];
export const NO_REVIEW_IDS: readonly string[] = [];

export const SORT_COMPARATORS: Record<SortKey, (a: Memo, b: Memo) => number> = {
  "created-desc": (a, b) => b.createdAt.localeCompare(a.createdAt),
  "created-asc": (a, b) => a.createdAt.localeCompare(b.createdAt),
  "updated-desc": (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  "updated-asc": (a, b) => a.updatedAt.localeCompare(b.updatedAt)
};

export function loadSortKey(): SortKey {
  const stored = localStorage.getItem("memo-sort");
  return SORT_KEYS.includes(stored as SortKey) ? (stored as SortKey) : "created-desc";
}

/** How many feed rows render before the scroll sentinel asks for more. Every
 * lens change renders one page before anything can move, so the page is as
 * short as the sentinel's 1200px of lookahead allows: some 5,000px of text
 * cards, three to six screens. */
export const FEED_PAGE = 40;

/** Above this many memos a batch move to Trash asks once (naming the count)
 * before it runs; at or below it the toast's Undo is the safety net. */
export const BATCH_TRASH_CONFIRM_AT = 20;

/** At or under this many rows the feed renders every card for real instead
 * of letting content-visibility hold unvisited slots at their estimated
 * height. A small list — a tag with a handful of memos — must report its
 * true height: placeholder estimates run about double a typical text card,
 * so a 16-memo tag promised five screens of scroll and delivered three,
 * with the difference materializing away under the reader. Rendering a
 * couple dozen cards outright costs nothing; the skip optimization exists
 * for hundred-row feeds, which stay above this line. */
export const SMALL_FEED = 24;
