import { ListChecks, Loader2, RotateCcw, Tags, Trash2, X } from "lucide-react";
import { BATCH_TRASH_CONFIRM_AT } from "../../app/model";
import type { BulkActions } from "../../app/useBulkActions";
import type { ConfirmArming } from "../../app/useConfirmArming";
import type { Dialogs } from "../../app/useDialogs";
import type { Feed } from "../../app/useFeed";
import type { FilterChips } from "../../app/useFilterChips";
import type { Lens } from "../../app/useLens";
import type { SearchScope } from "../../app/useSearchScope";
import type { Selection } from "../../app/useSelection";
import type { SelectionState } from "../../app/useSelectionState";
import { formatDayLabel } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { RollingText } from "../RollingText";
import { FACET_ROWS } from "../SearchFilter";
import { SwapText } from "../SwapText";
import { useTip } from "../Tip";
import { bindAnchored, isTruncated } from "../truncationTip";

interface SelectToolbarProps {
  selection: SelectionState;
  dialogs: Dialogs;
  lens: Lens;
  scope: SearchScope;
  feed: Feed;
  arming: ConfirmArming;
  selecting: Selection;
  chips: FilterChips;
  bulk: BulkActions;
  visibleSelectedCount: number;
  selectingTrash: boolean;
}

/**
 * What the trail becomes in select mode: how many are picked and out of what, and
 * the verbs for them. Inside Trash those are Restore and Delete forever.
 */
export function SelectToolbar({
  selection, dialogs, lens, scope, feed, arming, selecting, chips, bulk, visibleSelectedCount, selectingTrash
}: SelectToolbarProps) {
  const { count, formatNumber, language, locale, tr } = useI18n();
  const tip = useTip();
  const { batchBusy, batchProgress, pendingBatchTagRef, selectMode, setSelected } = selection;
  const { confirmBatchDelete, setBulkTagOpen, setConfirmBatchDelete } = dialogs;
  const { activeDay, activeTag, filters, query, view } = lens;
  const { trimmedQuery } = scope;
  const { feedMemos, visibleFeedIds } = feed;
  const { batchDeleteArmedAtRef, confirmTooSoon, setBatchDeleteArm } = arming;
  const { exitSelectMode, mutateSelection } = selecting;
  const { rangeChipLabel, statsChipLabel } = chips;
  const { purgeMany, restoreMany, selectedMemos, trashMany } = bulk;

  const allVisibleSelected = visibleFeedIds.length > 0 && visibleSelectedCount === visibleFeedIds.length;

  function toggleSelectAll() {
    mutateSelection(() => {
      if (allVisibleSelected) setSelected(new Set());
      else setSelected(new Set(visibleFeedIds));
    });
  }

  // Permanent deletion inside Trash is two-step: the first click arms the
  // pill (it names the count), the second fires. Moving to Trash is undoable
  // from its toast, so an ordinary selection goes in one click; only a sweep
  // past BATCH_TRASH_CONFIRM_AT (a Select all over a big lens) still shows
  // the count first.
  function handleBatchDeleteClick(event?: { detail: number }) {
    if (batchBusy) return;
    if (!confirmBatchDelete && (selectingTrash || visibleSelectedCount > BATCH_TRASH_CONFIRM_AT)) {
      if (visibleSelectedCount > 0) setBatchDeleteArm(true);
      return;
    }
    if (confirmBatchDelete && confirmTooSoon(batchDeleteArmedAtRef.current, event)) return;
    setConfirmBatchDelete(false);
    if (selectingTrash) void purgeMany(selectedMemos(true));
    else void trashMany(selectedMemos(false), true);
  }

  // What "all" means while selecting: the lenses the toolbar replaced. The
  // count says how many; this says of what.
  const selectLens: string[] = [];
  if (selectMode && view === "memos") {
    if (activeTag) selectLens.push(`#${activeTag}`);
    if (activeDay) selectLens.push(formatDayLabel(activeDay, locale));
    if (statsChipLabel) selectLens.push(statsChipLabel);
    if (rangeChipLabel) selectLens.push(rangeChipLabel);
    for (const row of FACET_ROWS) if (filters[row.key]) selectLens.push(tr(row.en, row.zh));
    if (trimmedQuery) selectLens.push(`“${query.trim()}”`);
  }
  const armedDeleteLabel = selectingTrash
    ? tr(`Delete ${count(visibleSelectedCount, "memo")} forever?`, `彻底删除 ${count(visibleSelectedCount, "memo")}？`)
    : tr(`Move ${count(visibleSelectedCount, "memo")} to Trash?`, `将 ${count(visibleSelectedCount, "memo")}移入回收站？`);
  const batchBusyLabel = batchProgress
    ? tr(`Working… ${formatNumber(batchProgress.done)}/${formatNumber(batchProgress.total)}`, `处理中… ${formatNumber(batchProgress.done)}/${formatNumber(batchProgress.total)}`)
    : tr("Working…", "处理中…");

  return (
    <div className="select-bar">
      <span className="select-count" aria-live="polite" aria-atomic="true">
        {language === "zh-CN" ? (
          <>
            已选 <RollingText value={visibleSelectedCount} className="select-count-num" /> 条
          </>
        ) : (
          <>
            <RollingText value={visibleSelectedCount} className="select-count-num" /> selected
          </>
        )}
      </span>
      {selectLens.length > 0 ? (
        <span
          className="select-lens"
          // The app's bubble, not a native title, and only while
          // the ellipsis is actually hiding part of the scope.
          {...bindAnchored(tip, (anchor) => (isTruncated(anchor) ? { text: selectLens.join(" · ") } : null))}
        >
          {tr("in ", "范围：")}
          {selectLens.join(" · ")}
        </span>
      ) : null}
      <button
        type="button"
        className="select-pill select-all"
        disabled={feedMemos.length === 0}
        aria-label={allVisibleSelected ? tr("Clear selection", "清除选择") : tr("Select all memos", "全选笔记")}
        onClick={toggleSelectAll}
      >
        <ListChecks size={14} className="select-all-icon" aria-hidden="true" />
        <span className="select-all-label">
          <SwapText id={allVisibleSelected ? "clear" : "all"}>
            {allVisibleSelected ? tr("Clear", "清除") : tr("Select all", "全选")}
          </SwapText>
        </span>
      </button>
      {/* A batch in flight locks the verbs with aria-disabled, not
          disabled: the pill just pressed keeps its focus (a
          disabled one drops it to <body>), and the handlers guard
          on batchBusy themselves. */}
      {selectingTrash ? (
        <button
          type="button"
          className="select-pill select-tag select-restore"
          disabled={visibleSelectedCount === 0}
          aria-disabled={batchBusy || undefined}
          aria-label={tr("Restore selected memos", "恢复所选笔记")}
          onClick={() => {
            if (!batchBusy) void restoreMany(selectedMemos(true), true);
          }}
        >
          <RotateCcw size={14} aria-hidden="true" />
          <span>{tr("Restore", "恢复")}</span>
        </button>
      ) : (
        <button
          type="button"
          className="select-pill select-tag"
          disabled={visibleSelectedCount === 0}
          aria-disabled={batchBusy || undefined}
          aria-haspopup="dialog"
          aria-label={tr("Add a tag to selected memos", "为所选笔记添加标签")}
          onClick={() => {
            if (batchBusy) return;
            setConfirmBatchDelete(false);
            pendingBatchTagRef.current = null;
            setBulkTagOpen(true);
          }}
        >
          <Tags size={14} aria-hidden="true" />
          <span>{tr("Add tag", "加标签")}</span>
        </button>
      )}
      <button
        type="button"
        className={`select-delete${confirmBatchDelete ? " is-confirm" : ""}`}
        disabled={visibleSelectedCount === 0}
        aria-disabled={batchBusy || undefined}
        aria-label={
          batchBusy
            ? batchBusyLabel
            : confirmBatchDelete
              ? armedDeleteLabel
              : selectingTrash
                ? tr("Delete selected memos forever", "彻底删除所选笔记")
                : tr("Move selected memos to Trash", "将所选笔记移入回收站")
        }
        onClick={handleBatchDeleteClick}
        onBlur={() => setConfirmBatchDelete(false)}
      >
        {batchBusy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
        <span>
          {batchBusy
            ? batchBusyLabel
            : confirmBatchDelete
              ? armedDeleteLabel
              : selectingTrash
                ? tr("Delete forever", "彻底删除")
                : tr("Trash", "移入回收站")}
        </span>
      </button>
      <button type="button" className="select-pill select-exit" onClick={exitSelectMode} aria-label={tr("Cancel selection", "取消多选")}>
        <X size={14} className="select-exit-icon" aria-hidden="true" />
        <span className="select-exit-label">{tr("Cancel", "取消")}</span>
      </button>
    </div>
  );
}
