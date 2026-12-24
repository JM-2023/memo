import { useMemo, useRef } from "react";
import { applyOptimisticLayer } from "../lib/optimisticMemos";
import { type Outbox, sendStatesOf, unsentMemos } from "../lib/outbox";
import { countsByDay } from "../lib/stats";
import { buildTagTree, type TagNode, tagsByRecentUse, tagsOf } from "../lib/tags";
import type { SyncStatus } from "../lib/useSync";
import type { MemoActions } from "./useMemoActions";
import type { Records } from "./useRecords";
import { useI18n } from "../lib/i18n";

interface NotebookViewsDeps {
  records: Records;
  memoActions: MemoActions;
  pinnedTags: Map<string, string>;
  outbox: Outbox;
  syncStatus: SyncStatus;
}

/**
 * What the sidebar, the tag suggestions and the feed all count from.
 */
export function useNotebookViews({ records, memoActions, pinnedTags, outbox, syncStatus }: NotebookViewsDeps) {
  const { locale } = useI18n();
  const { memos, syncState } = records;
  const { optimisticMemos } = memoActions;

  // What the reader sees: server truth with in-flight pin/trash/restore
  // guesses laid over it, and the sends the server does not have yet.
  // (`memos` itself stays the truth that snapshots save.)
  const unsent = useMemo(() => unsentMemos(outbox, syncState.memos), [outbox, syncState.memos]);
  const sendStates = useMemo(() => sendStatesOf(outbox, syncState.memos, syncStatus.online), [outbox, syncState.memos, syncStatus.online]);
  const shownMemos = useMemo(
    () => applyOptimisticLayer(unsent.length > 0 ? [...unsent, ...memos] : memos, optimisticMemos),
    [unsent, memos, optimisticMemos]
  );
  const activeMemos = useMemo(() => shownMemos.filter((memo) => !memo.deletedAt), [shownMemos]);
  // Server truth without the guesses. Anything that changes state or does
  // costly work off the active list (clearing a vanished tag filter, the
  // semantic index) reads this one, so a failed trash rolls back cleanly.
  const confirmedActiveMemos = useMemo(() => memos.filter((memo) => !memo.deletedAt), [memos]);
  const trashedMemos = useMemo(
    () => shownMemos.filter((memo) => memo.deletedAt).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? "")),
    [shownMemos]
  );

  const { tree: tagTree, uniqueTagCount } = useMemo(
    () => buildTagTree(activeMemos, pinnedTags, locale),
    [activeMemos, pinnedTags, locale]
  );
  // Each tag's memo count, its subtree's included — the sidebar's figures,
  // for a chip's hover tip in the feed.
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const walk = (nodes: TagNode[]) => {
      for (const node of nodes) {
        counts.set(node.path, node.count);
        walk(node.children);
      }
    };
    walk(tagTree);
    return counts;
  }, [tagTree]);
  // The chip whose count the tip is showing.
  const tagTipRef = useRef<HTMLElement | null>(null);
  const knownTags = useMemo(() => {
    const set = new Set<string>();
    for (const memo of activeMemos) for (const tag of tagsOf(memo)) set.add(tag);
    return [...set].sort((a, b) => a.localeCompare(b, locale));
  }, [activeMemos, locale]);
  // The editors' tag list offers the tags used most recently first.
  const suggestTags = useMemo(() => tagsByRecentUse(activeMemos, locale), [activeMemos, locale]);
  const byDay = useMemo(() => countsByDay(activeMemos), [activeMemos]);
  // The earliest local day with a memo: the range calendar's floor.
  const minDay = useMemo(() => {
    let min: string | null = null;
    for (const key of byDay.keys()) if (min === null || key < min) min = key;
    return min;
  }, [byDay]);

  return {
    confirmedActiveMemos, unsent, activeMemos, trashedMemos, sendStates, knownTags, tagTree, tagTipRef, tagCounts, minDay, uniqueTagCount,
    byDay, suggestTags
  };
}

export type NotebookViews = ReturnType<typeof useNotebookViews>;
