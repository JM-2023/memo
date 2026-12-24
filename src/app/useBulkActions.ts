import { batchMemos, emptyTrash, type MemoBatchFailure } from "../lib/api";
import { tagsOf } from "../lib/tags";
import type { Memo } from "../lib/types";
import type { PendingBatchTag } from "./model";
import type { Notebook } from "./notebook";
import type { ConfirmArming } from "./useConfirmArming";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Records } from "./useRecords";
import type { SelectionState } from "./useSelectionState";
import { useI18n } from "../lib/i18n";

interface BulkActionsDeps {
  notebook: Notebook;
  records: Records;
  selection: SelectionState;
  dialogs: Dialogs;
  feed: Feed;
  arming: ConfirmArming;
}

/**
 * The verbs on many memos at once, in batches the server takes whole or not at
 * all.
 */
export function useBulkActions({ notebook, records, selection, dialogs, feed, arming }: BulkActionsDeps) {
  const { count, errorMessage, tr } = useI18n();
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast, syncStateRef } = notebook;
  const { bootstrapJobRef } = records;
  const { batchBusy, pendingBatchTagRef, restoreLocationFocusRef, setBatchBusy, setBatchProgress, setSelectMode, setSelected } = selection;
  const { emptyTrashBusyRef, setBulkTagOpen, setConfirmBatchDelete, setConfirmEmptyTrash, setTagMemoId, tagMemoId } = dialogs;
  const { visibleSelected } = feed;
  const { setEmptyTrashArm } = arming;

  async function handleEmptyTrash() {
    // The server purges every trashed memo, so the count it confirms must be
    // the whole set: never while a cold start is still loading older pages.
    if (emptyTrashBusyRef.current || bootstrapJobRef.current) return;
    emptyTrashBusyRef.current = true;
    try {
      const result = await guard(() => emptyTrash());
      if (!result) {
        setConfirmEmptyTrash(false);
        return;
      }
      // Disarm in the same change that clears the cards: the red confirm
      // pill holds through the request and hands over as they fade, never
      // snapping back to a bare "Empty Trash" first.
      moveFeed(
        "purge",
        result.purged.map((memo) => memo.id),
        () => {
          setConfirmEmptyTrash(false);
          applySyncChanges([], result.purged, []);
        }
      );
      void runSync();
      notifyPeers();
      showToast(tr("Emptied Trash", "已清空回收站"));
    } catch (cause) {
      setEmptyTrashArm(false);
      showToast(errorMessage(cause, "Couldn’t empty Trash.", "清空回收站失败"), "error");
    } finally {
      emptyTrashBusyRef.current = false;
    }
  }

  /** The selected memos as live objects — the batch actions' targets. */
  function selectedMemos(inTrash: boolean): Memo[] {
    return [...visibleSelected]
      .map((id) => syncStateRef.current.memos.get(id))
      .filter((memo): memo is Memo => Boolean(memo && Boolean(memo.deletedAt) === inTrash));
  }

  /**
   * One batch of memo mutations, settled together: the survivors' cards and
   * the selection toolbar move in one change of the feed's motion layer, the
   * failures stay
   * selected so a retry is one tap away, and the toast reports the outcome.
   * Trash ↔ restore share this shape; each hands the other over as Undo.
   */
  async function settleBatch(
    targets: Memo[],
    op: "trash" | "restore",
    { fromSelection, done, failed }: { fromSelection: boolean; done: (changed: Memo[]) => void; failed: (failedCount: number) => string }
  ) {
    if (targets.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const result = await guard(() => runMemoBatch(op, targets));
      if (!result) return;
      // The server confirmed each change at the version we sent, so the
      // patch over our copy is exactly the server row.
      const byId = new Map(targets.map((memo) => [memo.id, memo]));
      const changed = result.patches.flatMap((patch) => {
        const memo = byId.get(patch.id);
        return memo ? [{ ...memo, ...patch }] : [];
      });
      const failedIds = result.failed.map((failure) => failure.id);
      if (changed.length > 0) {
        const apply = () => {
          applySyncChanges(changed, [], []);
          if (!fromSelection) return;
          if (failedIds.length === 0) {
            // Job done — leave select mode in the same breath.
            restoreLocationFocusRef.current = true;
            setSelectMode(false);
            setSelected(new Set());
          } else {
            // Keep only the failures selected so a retry is one tap away.
            setSelected(new Set(failedIds));
          }
        };
        // Departing cards take the verb's exit (a restore lifts out of
        // Trash). From select mode the toolbar folds back into the
        // breadcrumb in the same change.
        moveFeed(op, changed.map((memo) => memo.id), apply);
        notifyPeers();
      }
      // Refusals (a version changed elsewhere) pull the server truth too.
      if (changed.length > 0 || failedIds.length > 0) void runSync();
      if (failedIds.length > 0) showToast(failed(failedIds.length) + batchFailureDetail(result.failed), "error");
      else done(changed);
    } catch (cause) {
      showToast(failed(targets.length) + tr(" ", "，") + errorMessage(cause), "error");
    } finally {
      setBatchBusy(false);
      setBatchProgress(null);
    }
  }

  /**
   * One select-mode action through the batch endpoint, a chunk per request.
   * Large selections report settled/total for the busy pill; a single-chunk
   * job finishes before a count would mean anything.
   */
  function runMemoBatch(op: "trash" | "restore" | "purge" | "tag", targets: Memo[], tag?: string) {
    return batchMemos(op, targets, {
      tag,
      onProgress: (settled) => setBatchProgress(settled < targets.length ? { done: settled, total: targets.length } : null)
    });
  }

  /** The first refusal's reason, appended to a batch failure toast. */
  function batchFailureDetail(failures: MemoBatchFailure[]): string {
    if (failures.length === 0) return "";
    return tr(" ", "，") + errorMessage(failures[0]);
  }

  /**
   * Batch trash rides the same removal choreography as a single delete: one
   * change of the feed's motion layer in which every selected card recedes
   * while the survivors
   * (and the selection toolbar collapsing back into the breadcrumb) glide.
   * Reversible, so its toast carries the reverse.
   */
  function trashMany(targets: Memo[], fromSelection: boolean) {
    return settleBatch(targets, "trash", {
      fromSelection,
      failed: (n) => tr(`Couldn’t move ${count(n, "memo")} to Trash.`, `有 ${count(n, "memo")}未能移入回收站`),
      done: (changed) =>
        showToast(tr(`Moved ${count(changed.length, "memo")} to Trash`, `已将 ${count(changed.length, "memo")}移入回收站`), "info", {
          action: { label: tr("Undo", "撤销"), run: () => void restoreMany(changed, false) }
        })
    });
  }

  function restoreMany(targets: Memo[], fromSelection: boolean) {
    return settleBatch(targets, "restore", {
      fromSelection,
      failed: (n) => tr(`Couldn’t restore ${count(n, "memo")}.`, `有 ${count(n, "memo")}恢复失败`),
      done: (changed) =>
        showToast(tr(`Restored ${count(changed.length, "memo")}`, `已恢复 ${count(changed.length, "memo")}`), "info", {
          action: { label: tr("Undo", "撤销"), run: () => void trashMany(changed, false) }
        })
    });
  }

  /** Permanent, so no Undo — the armed pill asked twice. */
  async function purgeMany(targets: Memo[]) {
    if (targets.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const result = await guard(() => runMemoBatch("purge", targets));
      if (!result) return;
      const purged = result.purged;
      const failedIds = result.failed.map((failure) => failure.id);
      if (purged.length > 0) {
        // The cards fade where they stood — gone for good — and select
        // mode ends in the same change.
        moveFeed(
          "purge",
          purged.map((memo) => memo.id),
          () => {
            applySyncChanges([], purged, []);
            if (failedIds.length === 0) {
              setSelectMode(false);
              setSelected(new Set());
            } else {
              setSelected(new Set(failedIds));
            }
          }
        );
        notifyPeers();
      }
      // Refusals (a version changed elsewhere) pull the server truth too.
      if (purged.length > 0 || failedIds.length > 0) void runSync();
      if (failedIds.length > 0) {
        showToast(
          tr(`Couldn’t delete ${count(failedIds.length, "memo")}.`, `有 ${count(failedIds.length, "memo")}删除失败`) + batchFailureDetail(result.failed),
          "error"
        );
      } else showToast(tr(`Permanently deleted ${count(purged.length, "memo")}`, `已彻底删除 ${count(purged.length, "memo")}`));
    } catch (cause) {
      showToast(
        tr(`Couldn’t delete ${count(targets.length, "memo")}.`, `有 ${count(targets.length, "memo")}删除失败`) + tr(" ", "，") + errorMessage(cause),
        "error"
      );
    } finally {
      setBatchBusy(false);
      setBatchProgress(null);
    }
  }

  /** One card's ⋯ menu aims the tag sheet at that memo alone. */
  function openMemoTagDialog(memo: Memo) {
    if (memo.deletedAt) return;
    pendingBatchTagRef.current = null;
    setBulkTagOpen(false);
    setTagMemoId(memo.id);
  }

  function selectionTagTargets(): Memo[] {
    return [...visibleSelected]
      .map((id) => syncStateRef.current.memos.get(id))
      .filter((memo): memo is Memo => Boolean(memo && !memo.deletedAt));
  }

  function memoTagTargets(): Memo[] {
    const memo = tagMemoId ? syncStateRef.current.memos.get(tagMemoId) : null;
    return memo && !memo.deletedAt ? [memo] : [];
  }

  const prepareBatchTag = (tag: string) => prepareTagApply(selectionTagTargets(), tag, "selection");
  const prepareMemoTag = (tag: string) => prepareTagApply(memoTagTargets(), tag, "memo");

  /**
   * Resolve the server work while the tag sheet stays present. The visual
   * commit is deliberately deferred: BulkTagDialog exits first, then
   * finishTagApply lets changed cards and the selection toolbar morph together.
   */
  async function prepareTagApply(targets: Memo[], tag: string, scope: PendingBatchTag["scope"]): Promise<boolean> {
    if (targets.length === 0 || pendingBatchTagRef.current) return false;

    const pendingTargets = targets.filter((memo) => !tagsOf(memo).includes(tag));
    try {
      // The server appends to its own current text, so no memo body is
      // uploaded, and a memo another tab already tagged comes back as is.
      const result = await guard(() => runMemoBatch("tag", pendingTargets, tag));
      if (!result) return false;

      // Gone or in Trash elsewhere (sync brings that news) or too long to
      // take the tag: a retry would fail the same way, so those leave the selection.
      const final = new Set(["MEMO_NOT_FOUND", "MEMO_TRASHED", "MEMO_CONTENT_TOO_LONG"]);
      // Even an all-failed batch has a settled result: close the sheet and
      // retain precisely those failures so retrying is one action away.
      pendingBatchTagRef.current = {
        scope,
        tag,
        changed: result.memos,
        retryIds: result.failed.filter((failure) => !final.has(failure.code)).map((failure) => failure.id),
        failedCount: result.failed.length,
        firstFailure: result.failed.length > 0 ? errorMessage(result.failed[0]) : null,
        alreadyTagged: targets.length - pendingTargets.length + result.unchanged.length,
        targetCount: targets.length
      };
      return true;
    } catch (cause) {
      showToast(errorMessage(cause, "Couldn’t add the tag.", "添加标签失败"), "error");
      return false;
    } finally {
      setBatchProgress(null);
    }
  }

  function closeTagDialogs() {
    setBulkTagOpen(false);
    setTagMemoId(null);
  }

  function finishTagApply() {
    const result = pendingBatchTagRef.current;
    pendingBatchTagRef.current = null;
    if (!result) {
      closeTagDialogs();
      return;
    }

    const fromSelection = result.scope === "selection";
    if (fromSelection && result.retryIds.length === 0) restoreLocationFocusRef.current = true;
    // The tagged cards cross-fade to their new text as the dialog closes.
    moveFeed(
      "retag",
      result.changed.map((memo) => memo.id),
      () => {
        closeTagDialogs();
        if (result.changed.length > 0) applySyncChanges(result.changed, [], []);
        if (!fromSelection) return;
        if (result.retryIds.length === 0) {
          setSelectMode(false);
          setSelected(new Set());
        } else {
          setSelected(new Set(result.retryIds));
        }
        setConfirmBatchDelete(false);
      }
    );

    if (result.changed.length > 0 || result.failedCount > 0) {
      void runSync();
    }
    if (result.changed.length > 0) {
      notifyPeers();
    }
    if (!fromSelection) {
      // One memo, so the batch counters collapse to a single outcome.
      if (result.failedCount > 0) {
        showToast(result.firstFailure ?? tr("Couldn’t add the tag.", "添加标签失败"), "error");
      } else if (result.alreadyTagged === result.targetCount) {
        showToast(tr(`This memo already has #${result.tag}`, `这条笔记已有 #${result.tag}`));
      } else {
        showToast(tr(`Added #${result.tag}`, `已添加 #${result.tag}`));
      }
      return;
    }

    if (result.failedCount > 0) {
      const successful = result.targetCount - result.failedCount;
      const detail = result.firstFailure ? ` ${result.firstFailure}` : "";
      const detailZh = result.firstFailure ? `，${result.firstFailure}` : "";
      showToast(
        tr(
          `Added #${result.tag} to ${successful} of ${count(result.targetCount, "memo")}.${detail}`,
          `已为 ${result.targetCount} 条笔记中的 ${successful} 条添加 #${result.tag}${detailZh}`
        ),
        "error"
      );
    } else if (result.alreadyTagged === result.targetCount) {
      showToast(tr(`All selected memos already have #${result.tag}`, `所选笔记都已有 #${result.tag}`));
    } else {
      showToast(tr(`Added #${result.tag} to ${count(result.changed.length, "memo")}`, `已为 ${count(result.changed.length, "memo")}添加 #${result.tag}`));
    }
  }

  return { purgeMany, openMemoTagDialog, selectedMemos, trashMany, restoreMany, handleEmptyTrash, prepareBatchTag, finishTagApply, prepareMemoTag };
}

export type BulkActions = ReturnType<typeof useBulkActions>;
