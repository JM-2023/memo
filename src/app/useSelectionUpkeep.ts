import { useEffect, useEffectEvent, useLayoutEffect } from "react";
import { layerCount } from "../lib/layerStack";
import { selectionWithinVisibleIds } from "../lib/selection";
import { focusLocation } from "./feedFocus";
import type { Notebook } from "./notebook";
import type { ConfirmArming } from "./useConfirmArming";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Lens } from "./useLens";
import type { Selection } from "./useSelection";
import type { SelectionState } from "./useSelectionState";
import type { Toasts } from "./useToasts";
import { useI18n } from "../lib/i18n";

interface SelectionUpkeepDeps {
  lens: Lens;
  selection: SelectionState;
  dialogs: Dialogs;
  toaster: Toasts;
  notebook: Notebook;
  feed: Feed;
  selecting: Selection;
  arming: ConfirmArming;
}

/**
 * Select mode's keys, and the picks a changing feed takes away.
 */
export function useSelectionUpkeep({ lens, selection, dialogs, toaster, notebook, feed, selecting, arming }: SelectionUpkeepDeps) {
  const { count, tr } = useI18n();
  const { view } = lens;
  const { batchBusy, restoreLocationFocusRef, selectMode, selected, setSelectMode, setSelected } = selection;
  const { confirmBatchDelete, setConfirmBatchDelete } = dialogs;
  const { dismissToast, selectionNoticeRef } = toaster;
  const { showToast } = notebook;
  const { visibleFeedIds, visibleSelected } = feed;
  const { exitSelectMode, mutateSelection } = selecting;
  const { setBatchDeleteArm } = arming;

  // Select mode's keys: ⌘/Ctrl+A takes every memo in the list, Delete or
  // Backspace arms the batch delete (focus goes to its pill, so Enter
  // confirms and leaving it disarms) — never on its own, held or not. A
  // field or a dialog keeps its own keys; the rest are the app's.
  const onSelectKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || (view !== "memos" && view !== "trash")) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
    if (layerCount() > 0 || document.querySelector("[aria-modal='true']")) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && !event.shiftKey && event.key.toLowerCase() === "a") {
      event.preventDefault();
      if (visibleFeedIds.length > 0) mutateSelection(() => setSelected(new Set(visibleFeedIds)));
      return;
    }
    if (command || (event.key !== "Delete" && event.key !== "Backspace")) return;
    event.preventDefault();
    if (event.repeat || batchBusy || visibleSelected.size === 0) return;
    if (!confirmBatchDelete) setBatchDeleteArm(true);
    document.querySelector<HTMLElement>(".select-delete:not(:disabled)")?.focus({ preventScroll: true });
  });

  // Escape backs out of select mode (view switches already clear it inside
  // their own transitions; this is the keyboard path).
  useEffect(() => {
    if (!selectMode) return;
    function onKey(event: KeyboardEvent) {
      // An Escape that cancels an IME candidate belongs to the IME.
      if (event.key === "Escape" && !event.isComposing) exitSelectMode();
      else onSelectKey(event);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, exitSelectMode]);

  // A filter change can hide a selected memo. Prune against the rendered feed
  // so a later batch action can never affect a card the user can no longer
  // see — and say so, since the picks left the count without a click. A
  // batch in flight is exempt: a sync can deliver its first committed chunk
  // before the last one returns, and the batch settles the selection itself.
  useEffect(() => {
    if (!selectMode || batchBusy) return;
    const next = selectionWithinVisibleIds(selected, visibleFeedIds);
    const unchanged = next.size === selected.size && [...next].every((id) => selected.has(id));
    if (unchanged) return;
    setSelected(next);
    setConfirmBatchDelete(false);
    const dropped = selected.size - next.size;
    if (selectionNoticeRef.current) dismissToast(selectionNoticeRef.current);
    if (next.size === 0) {
      // A sync can delete or filter away every failed retry target. Do not
      // strand the toolbar in an inert "0 selected" state.
      restoreLocationFocusRef.current = true;
      setSelectMode(false);
      selectionNoticeRef.current = showToast(
        tr("Selection cleared — the selected memos are no longer in view", "所选笔记已不在当前视图，选择已清除")
      );
    } else {
      selectionNoticeRef.current = showToast(
        tr(`${count(dropped, "memo")} left the selection — no longer in view`, `${count(dropped, "memo")}已不在当前视图，已从选择中移除`)
      );
    }
  }, [selectMode, batchBusy, selected, visibleFeedIds, showToast, dismissToast, count, tr]);

  useLayoutEffect(() => {
    if (selectMode || !restoreLocationFocusRef.current) return;
    restoreLocationFocusRef.current = false;
    focusLocation();
  }, [selectMode]);
}
