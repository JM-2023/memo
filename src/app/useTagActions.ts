import { useRef, useState } from "react";
import { useLatestInto } from "../hooks/useLatest";
import { ApiError, pinTag, removeTag, renameTag } from "../lib/api";
import { formatTime } from "../lib/dates";
import { MAX_CONTENT_CHARS } from "../lib/memoRules";
import type { OutboxQueue } from "../lib/outboxQueue";
import { removeReviewSettingsTag, renameReviewSettingsTag } from "../lib/review";
import { removeSavedFiltersForTag, renameSavedFilterTags } from "../lib/savedFilters";
import type { RenameUndo } from "../lib/tagOps";
import { refusalOf, tagRewriteBlockers } from "../lib/tagRewriteBlockers";
import { tagMatches, tagRenamePathsOverlap, tagsOf } from "../lib/tags";
import type { Memo } from "../lib/types";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Lens } from "./useLens";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { Reviewing } from "./useReviewing";
import type { ReviewState } from "./useReviewState";
import { useI18n } from "../lib/i18n";

interface TagActionsDeps {
  records: Records;
  lens: Lens;
  review: ReviewState;
  dialogs: Dialogs;
  notebook: Notebook;
  views: NotebookViews;
  reviewing: Reviewing;
  sendQueue: OutboxQueue;
}

/**
 * Pinning, renaming and removing tags, across every memo that has them.
 */
export function useTagActions({ records, lens, review, dialogs, notebook, views, reviewing, sendQueue }: TagActionsDeps) {
  const { count, errorMessage, formatNumber, locale, tr } = useI18n();
  const { memos, syncState } = records;
  const { activeTag, setActiveTag, setSavedFilters, setStatsDrilldown } = lens;
  const { reviewSettings } = review;
  const { renameTagTarget, setDialogBusy, setRevealTag } = dialogs;
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast } = notebook;
  const { unsent } = views;
  const { followTagChangeInReview } = reviewing;

  // Share of the server's scan finished while a rename runs (0–1).
  const [renameProgress, setRenameProgress] = useState<number | null>(null);
  const tagRenameUndoRef = useRef<(from: string, to: string, undo: RenameUndo) => Promise<void>>(async () => undefined);

  async function handlePinTag(path: string, pinned: boolean) {
    try {
      const result = await guard(() => pinTag(path, pinned));
      if (!result) return;
      applySyncChanges([], [], [result.tag]);
      void runSync();
      notifyPeers();
      showToast(pinned ? tr(`Pinned #${path}`, `已置顶 #${path}`) : tr(`Unpinned #${path}`, `已取消置顶 #${path}`));
    } catch (cause) {
      showToast(errorMessage(cause, "Couldn’t complete the action.", "操作失败"), "error");
    }
  }

  /** Resolves true once renamed: the dialog exits in its busy look, then onDone closes it. */
  async function handleRenameTagConfirmed(to: string): Promise<boolean> {
    if (!renameTagTarget) return false;
    const from = renameTagTarget;
    if (tagRenamePathsOverlap(from, to)) {
      showToast(tr("A tag cannot be renamed to its own parent or child path.", "标签不能重命名到自身的上级或下级路径"), "error");
      return false;
    }
    if (refuseTagRewrite(from, to)) return false;
    // Onto a path already in use the two tags merge, and their memos can no
    // longer be told apart — no Undo for that. A plain rename reverses exactly.
    const merges = tagPathInUse(to);
    setDialogBusy(true);
    try {
      const result = await performTagRename(from, to, setRenameProgress);
      if (!result) return false;
      const undo = result.undo;
      if (merges || result.merged) {
        showToast(tr(`Merged #${from} into #${to} in ${count(result.updated, "memo")}`, `已将 #${from} 合并到 #${to}，更新了 ${count(result.updated, "memo")}`));
      } else {
        showToast(tr(`Renamed #${from} to #${to} in ${count(result.updated, "memo")}`, `已将 #${from} 重命名为 #${to}，更新了 ${count(result.updated, "memo")}`), "info", {
          action: undo ? { label: tr("Undo", "撤销"), run: () => void tagRenameUndoRef.current(from, to, undo) } : undefined
        });
      }
      return true;
    } catch (cause) {
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, from, to)) showToast(errorMessage(cause, "Couldn’t rename the tag.", "重命名标签失败"), "error");
      return false;
    } finally {
      setDialogBusy(false);
      setRenameProgress(null);
    }
  }

  /**
   * Say which memos a tag rename (or removal: `to` null) would leave empty
   * or over-long, before anything is sent; true when it refused. The API layer
   * checks again after the last sync page, including any newly arrived memos.
   */
  function refuseTagRewrite(from: string, to: string | null): boolean {
    const blockers = tagRewriteBlockers([...memos, ...unsent], from, to);
    const empty = blockers.empty.length;
    const tooLong = blockers.tooLong.length;
    if (empty + tooLong === 0) return false;
    showTagRewriteBlocked(from, to, empty, tooLong, [...blockers.empty, ...blockers.tooLong]);
    return true;
  }

  /**
   * TAG_REWRITE_BLOCKED from the rename itself (another device wrote a memo
   * in the way meanwhile), told as refuseTagRewrite tells it; false for any
   * other failure.
   */
  function showTagRewriteRefusal(cause: unknown, from: string, to: string | null): boolean {
    if (!(cause instanceof ApiError)) return false;
    const refusal = refusalOf(cause.params);
    if (cause.code !== "TAG_REWRITE_BLOCKED" || refusal.empty + refusal.tooLong === 0) return false;
    const named = refusal.ids.flatMap((id) => syncState.memos.get(id) ?? []);
    showTagRewriteBlocked(from, to, refusal.empty, refusal.tooLong, named);
    return true;
  }

  /** Names the memos in the way by their stamps (the first three), and what to do about them. */
  function showTagRewriteBlocked(from: string, to: string | null, empty: number, tooLong: number, named: readonly Memo[]) {
    const total = empty + tooLong;
    const stamps = named.slice(0, 3).map((memo) => formatTime(memo.createdAt, locale));
    const more = total - stamps.length;
    const listEn = stamps.length > 0 ? ` (${stamps.join("; ")}${more > 0 ? ` and ${formatNumber(more)} more` : ""})` : "";
    const listZh = stamps.length > 0 ? `（${stamps.join("、")}${more > 0 ? ` 等` : ""}）` : "";
    const them = total === 1 ? "it" : "them";
    const [reasonEn, reasonZh, fixEn, fixZh] =
      tooLong === 0
        ? [`would be left empty`, `会变成空白`, `Add some text to ${them} first.`, `请先补充内容`]
        : empty === 0
          ? [
              `would pass ${formatNumber(MAX_CONTENT_CHARS)} characters`,
              `会超过 ${formatNumber(MAX_CONTENT_CHARS)} 字`,
              `Shorten ${them} first.`,
              `请先缩短内容`
            ]
          : [`would be left empty or too long`, `会变成空白或超出长度上限`, `Edit ${them} first.`, `请先编辑这些笔记`];
    const [leadEn, leadZh] = to === null ? [`Couldn’t remove #${from}`, `无法移除 #${from}`] : [`Couldn’t rename #${from}`, `无法重命名 #${from}`];
    showToast(tr(`${leadEn}: ${count(total, "memo")} ${reasonEn}${listEn}. ${fixEn}`, `${leadZh}：${count(total, "memo")}${reasonZh}${listZh}，${fixZh}`), "error");
  }

  /** True when `path` or a tag under it is on any memo, Trash and the sends on their way included — renaming onto it merges. */
  function tagPathInUse(path: string): boolean {
    const carries = (memo: Memo) => tagsOf(memo).some((tag) => tagMatches(tag, path));
    return memos.some(carries) || unsent.some(carries);
  }

  /**
   * Rename on the server, then carry every per-device reference along: the
   * open tag lens, saved presets, a stats drill-down, the review scope and
   * the sends still on their way.
   */
  async function performTagRename(from: string, to: string, onProgress?: (fraction: number) => void, undo?: RenameUndo) {
    const release = sendQueue.hold();
    const scope = sendQueue.retagScope();
    try {
      const result = await guard(() => renameTag(from, to, onProgress, undo));
      if (!result) return undefined;
      applySyncChanges(result.memos, [], result.tags);
      sendQueue.retag(from, to, scope);
      setActiveTag((current) => (current && tagMatches(current, from) ? to + current.slice(from.length) : current));
      setSavedFilters((current) => renameSavedFilterTags(current, from, to));
      setStatsDrilldown((current) =>
        current?.kind === "tag" && tagMatches(current.tag, from) ? { ...current, tag: to + current.tag.slice(from.length) } : current
      );
      followTagChangeInReview(renameReviewSettingsTag(reviewSettings, from, to), true);
      void runSync();
      notifyPeers();
      return result;
    } finally {
      release();
    }
  }

  /** The rename toast's Undo: the same rename in reverse, unless that would now merge. */
  async function undoTagRename(from: string, to: string, undo: RenameUndo) {
    if (tagPathInUse(from)) {
      showToast(tr(`Couldn’t undo: #${from} is in use again`, `无法撤销：#${from} 已重新使用`), "error");
      return;
    }
    if (refuseTagRewrite(to, from)) return;
    try {
      const result = await performTagRename(to, from, undefined, undo);
      if (result) showToast(tr(`Renamed #${to} back to #${from}`, `已将 #${to} 改回 #${from}`));
    } catch (cause) {
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, to, from)) showToast(errorMessage(cause, "Couldn’t undo the rename.", "撤销重命名失败"), "error");
    }
  }
  // A toast's Undo outlives the render that created it; read the latest state.
  useLatestInto(tagRenameUndoRef, undoTagRename);

  /** Resolves true once removed, for the dialog that asks when an AI would come to see the memos. */
  async function handleRemoveTag(path: string, revealing = false): Promise<boolean> {
    if (refuseTagRewrite(path, null)) return false;
    const release = sendQueue.hold();
    const scope = sendQueue.retagScope();
    try {
      const result = await guard(() => removeTag(path, undefined, revealing));
      if (!result) return false;
      // One change covers the whole blast radius: the tag row leaves the
      // sidebar (its siblings FLIP up), memo bodies cross-fade to their
      // tagless text — or, when the feed was filtered by that tag, the
      // filter resets and the whole list changes with it.
      const resets = activeTag !== null && tagMatches(activeTag, path);
      moveFeed(
        resets ? "lens" : "retag",
        result.memos.map((memo) => memo.id),
        () => {
          applySyncChanges(result.memos, [], result.tags);
          sendQueue.retag(path, null, scope);
          if (resets) setActiveTag(null);
          setSavedFilters((current) => removeSavedFiltersForTag(current, path));
          setStatsDrilldown((current) => (current?.kind === "tag" && tagMatches(current.tag, path) ? null : current));
        }
      );
      followTagChangeInReview(removeReviewSettingsTag(reviewSettings, path), false);
      void runSync();
      notifyPeers();
      showToast(tr(`Removed #${path} from ${count(result.updated, "memo")}`, `已从 ${count(result.updated, "memo")}中移除 #${path}`));
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "TAG_HIDDEN_FROM_AI") {
        setRevealTag({ path, keys: String(cause.params?.keys ?? "") });
        return false;
      }
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, path, null)) showToast(errorMessage(cause, "Couldn’t remove the tag.", "移除标签失败"), "error");
      return false;
    } finally {
      release();
    }
  }

  return { handlePinTag, handleRemoveTag, renameProgress, tagPathInUse, handleRenameTagConfirmed };
}

export type TagActions = ReturnType<typeof useTagActions>;
