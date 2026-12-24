import { useCallback, useRef } from "react";
import { rippleSelectRange } from "../components/MemoCard";
import { useLatest } from "../hooks/useLatest";
import { announce } from "../lib/liveAnnouncer";
import type { OutboxQueue } from "../lib/outboxQueue";
import { selectionRange, selectionWithinVisibleIds, withSelectionRange } from "../lib/selection";
import type { Memo } from "../lib/types";
import { focusLocation, focusStranded } from "./feedFocus";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Navigation } from "./useNavigation";
import type { SelectionState } from "./useSelectionState";
import { useI18n } from "../lib/i18n";

interface SelectionDeps {
  notebook: Notebook;
  selection: SelectionState;
  dialogs: Dialogs;
  feed: Feed;
  nav: Navigation;
  sendQueue: OutboxQueue;
}

/**
 * Entering, leaving and picking in select mode.
 */
export function useSelection({ notebook, selection, dialogs, feed, nav, sendQueue }: SelectionDeps) {
  const { count, formatNumber, tr } = useI18n();
  const { moveFeed, syncStateRef } = notebook;
  const { pendingBatchTagRef, selected, setSelectMode, setSelected } = selection;
  const { confirmBatchDeleteRef, setBulkTagOpen, setConfirmBatchDelete, setTagMemoId } = dialogs;
  const { feedRef, visibleFeedIds } = feed;
  const { holdForOpenEdit } = nav;

  // Where a shift-click's range starts: the last card picked or unpicked.
  const selectAnchorRef = useRef<string | null>(null);
  // The picks as last rendered, for saying what a range pick changed.
  const selectedRef = useLatest(selected);
  const visibleFeedIdsRef = useLatest(visibleFeedIds);

  /**
   * Select mode swaps the whole breadcrumb row for the selection toolbar, as
   * one change of the chrome (lib/chromeMotion.ts): the fused location pill
   * morphs into the "已选 N 条" counter — they hold the same slot — the trail
   * folds away and the toolbar's pills cascade in, while the card checkboxes
   * pop in via their own CSS transitions.
   */
  const enterSelectMode = useCallback((firstId?: string) => {
    // A send still on its way is no pick: starting with it would wipe the
    // selection under way, and pruning the pick out of view would then end
    // select mode altogether.
    if (firstId && sendQueue.has(firstId) && !syncStateRef.current.memos.has(firstId)) return;
    if (holdForOpenEdit("select memos", "多选笔记")) return;
    selectAnchorRef.current = firstId ?? null;
    const active = document.activeElement;
    moveFeed("select", [], () => {
      setSelectMode(true);
      setSelected(new Set(firstId ? [firstId] : []));
      setConfirmBatchDelete(false);
      setBulkTagOpen(false);
      setTagMemoId(null);
      pendingBatchTagRef.current = null;
    });
    // The control that asked has gone from under focus — the location
    // pill (its menu handed focus back to it) or Trash's Select are
    // replaced by the toolbar, and a card's ⋯ turns inert under its
    // select overlay. Focus moves with the reader instead of falling to
    // <body>: onto the card they picked from, else Select all.
    if (!focusStranded(active)) return;
    const picked = firstId
      ? Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).find((slot) => slot.dataset.vt === `memo-${firstId}`)
      : null;
    const target =
      picked?.querySelector<HTMLElement>(".memo-select-overlay") ??
      document.querySelector<HTMLElement>(".select-all:not(:disabled)") ??
      document.querySelector<HTMLElement>(".select-exit");
    target?.focus({ preventScroll: true });
  }, [holdForOpenEdit, moveFeed, sendQueue]);

  const exitSelectMode = useCallback(() => {
    selectAnchorRef.current = null;
    const active = document.activeElement;
    // Read before the commit: a card's select overlay leaves the tree with it.
    const slot = active instanceof Element ? active.closest(".memo-slot") : null;
    moveFeed("select", [], () => {
      setSelectMode(false);
      setSelected(new Set());
      setConfirmBatchDelete(false);
      setBulkTagOpen(false);
      setTagMemoId(null);
      pendingBatchTagRef.current = null;
    });
    // Cancel, Escape on a pill or on a card: what held focus is gone. A
    // card hands it to its own ⋯ again; the toolbar, to the control the
    // mode was entered from.
    if (!focusStranded(active)) return;
    const card = slot?.isConnected ? slot.querySelector<HTMLElement>(".memo-menu-trigger:not([tabindex='-1'])") : null;
    if (card) card.focus({ preventScroll: true });
    else focusLocation();
  }, [moveFeed]);

  /**
   * Selection changes are instant setState — motion per card tap would get
   * in the way of rapid toggling. The one exception: while the delete pill
   * is armed, any selection change disarms it, and THAT label/width change
   * deserves the same morph arming got.
   */
  const mutateSelection = useCallback((apply: () => void) => {
    if (confirmBatchDeleteRef.current) {
      moveFeed("select", [], () => {
        setConfirmBatchDelete(false);
        apply();
      });
    } else {
      apply();
    }
  }, [moveFeed]);

  const toggleSelect = useCallback(
    (memo: Memo, extend = false) => {
      const anchor = selectAnchorRef.current;
      selectAnchorRef.current = memo.id;
      const ids = visibleFeedIdsRef.current;
      const range = extend ? selectionRange(ids, anchor, memo.id) : null;
      if (range) {
        // Shift-click, or a long press on touch: every card from the anchor
        // to this one takes the state this one is toggled to, rippling out
        // from the anchor. Cards far off screen change too, so the outcome
        // is said aloud.
        rippleSelectRange(feedRef.current, range);
        const said = withSelectionRange(selectionWithinVisibleIds(selectedRef.current, ids), range, memo.id);
        const total = formatNumber(said.next.size);
        announce(
          said.on
            ? tr(`Selected ${count(range.length, "memo")}, ${total} in all`, `已选中 ${count(range.length, "memo")}，共 ${total} 条`)
            : tr(`Deselected ${count(range.length, "memo")}, ${total} still selected`, `已取消选择 ${count(range.length, "memo")}，还剩 ${total} 条`)
        );
        mutateSelection(() => setSelected((current) => withSelectionRange(current, range, memo.id).next));
        return;
      }
      mutateSelection(() =>
        setSelected((current) => {
          const next = new Set(current);
          if (next.has(memo.id)) next.delete(memo.id);
          else next.add(memo.id);
          return next;
        })
      );
    },
    [mutateSelection, count, formatNumber, tr]
  );

  return { toggleSelect, enterSelectMode, mutateSelection, exitSelectMode };
}

export type Selection = ReturnType<typeof useSelection>;
