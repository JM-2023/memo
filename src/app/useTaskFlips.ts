import { useCallback, useEffect, useRef, useState } from "react";
import { updateMemo } from "../lib/api";
import { splitTaskLine } from "../lib/markdown";
import type { OutboxQueue } from "../lib/outboxQueue";
import { facetsOf } from "../lib/search";
import { applyTaskFlips, freshestTaskMemo, type TaskFlipQueue } from "../lib/taskFlips";
import type { Memo } from "../lib/types";
import type { Notebook } from "./notebook";
import type { Feed } from "./useFeed";
import type { MemoEditing } from "./useMemoEditing";
import type { Records } from "./useRecords";
import { useI18n } from "../lib/i18n";

interface TaskFlipsDeps {
  records: Records;
  notebook: Notebook;
  editing: MemoEditing;
  feed: Feed;
  sendQueue: OutboxQueue;
}

/**
 * Checkboxes ticked in place: shown at once, sent one after another per memo.
 */
export function useTaskFlips({ records, notebook, editing, feed, sendQueue }: TaskFlipsDeps) {
  const { errorMessage, tr } = useI18n();
  const { syncState } = records;
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast, syncStateRef } = notebook;
  const { editingIdRef, reconcileVersionConflict } = editing;
  const { feedContextRef } = feed;

  // Feed checkbox toggles: an ephemeral optimistic layer (memoId → lineKey →
  // desired checked state) that only skins the rendered box. syncState stays
  // the server truth throughout, so snapshots and sync never persist a guess;
  // a failed request clears the layer and the box snaps back.
  const [pendingTaskFlips, setPendingTaskFlips] = useState<ReadonlyMap<string, ReadonlyMap<number, boolean>>>(() => new Map());
  // Per-memo serial queue: flips arriving while a request is in flight are
  // batched into the next one, computed against the then-latest seq/content —
  // rapid ticking never races itself into a version conflict.
  const taskFlipQueueRef = useRef(new Map<string, TaskFlipQueue>());

  const stampTaskFlip = useCallback((memoId: string, lineKey: number, checked: boolean) => {
    setPendingTaskFlips((current) => {
      const memoFlips = new Map(current.get(memoId));
      memoFlips.set(lineKey, checked);
      // Untouched memos keep their inner-map identity — FeedItem memoization
      // re-renders only the card whose pending layer actually changed.
      const next = new Map(current);
      next.set(memoId, memoFlips);
      return next;
    });
  }, []);

  /**
   * Drop the pending flips `content` now satisfies — or that lost their task
   * line to a concurrent edit. null content (memo gone/trashed/failed
   * request) clears the memo's whole layer, snapping boxes back to truth.
   */
  const settleTaskFlips = useCallback((memoId: string, content: string | null) => {
    setPendingTaskFlips((current) => {
      const memoFlips = current.get(memoId);
      if (!memoFlips) return current;
      let survivors: Map<number, boolean> | null = null;
      if (content !== null) {
        const lines = content.split("\n");
        for (const [lineKey, checked] of memoFlips) {
          const parts = lineKey < lines.length ? splitTaskLine(lines[lineKey]) : null;
          if (parts && parts.checked !== checked) (survivors ??= new Map()).set(lineKey, checked);
        }
      }
      if (survivors && survivors.size === memoFlips.size) return current;
      const next = new Map(current);
      if (survivors) next.set(memoId, survivors);
      else next.delete(memoId);
      return next;
    });
  }, []);

  // A sync delta can satisfy (or orphan) a pending checkbox flip — the same
  // box ticked from another tab, or its task line edited away. Re-settle the
  // optimistic layer against the fresh truth; settle is an idempotent prune,
  // so keying on the memos map alone is enough.
  useEffect(() => {
    if (pendingTaskFlips.size === 0) return;
    for (const memoId of pendingTaskFlips.keys()) {
      const current = syncState.memos.get(memoId);
      settleTaskFlips(memoId, current && !current.deletedAt ? current.content : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-settle only when truth moves
  }, [syncState.memos, settleTaskFlips]);

  /**
   * Feed checkbox click. The box flips optimistically (pending layer) while
   * the flip queues behind the memo's in-flight batch, if any; each batch is
   * one content edit through the normal updateMemo path, so it bumps
   * updatedAt/seq — the toggle counts as an Edit everywhere an edit does
   * (menu meta, Edited sorts, sync, version checks).
   */
  function handleToggleTask(memo: Memo, lineKey: number, checked: boolean) {
    // The open editor owns that memo's content; its draft would just
    // conflict with the flip. (The card shows the editor then anyway.)
    if (editingIdRef.current === memo.id) return;
    // Nor is there a stored memo to tick before an unsent one arrives.
    if (sendQueue.has(memo.id) && !syncStateRef.current.memos.has(memo.id)) return;
    stampTaskFlip(memo.id, lineKey, checked);
    let queue = taskFlipQueueRef.current.get(memo.id);
    if (!queue) {
      queue = { running: false, flips: [], base: memo };
      taskFlipQueueRef.current.set(memo.id, queue);
    } else {
      queue.base = freshestTaskMemo(queue.base, memo);
    }
    queue.flips.push({ lineKey, checked });
    if (!queue.running) void drainTaskFlips(memo.id, queue);
  }

  async function drainTaskFlips(memoId: string, queue: TaskFlipQueue) {
    queue.running = true;
    try {
      while (queue.flips.length > 0) {
        const batch = queue.flips.splice(0);
        const synced = syncStateRef.current.memos.get(memoId);
        if (!synced) {
          settleTaskFlips(memoId, null);
          return;
        }
        const current = freshestTaskMemo(queue.base, synced);
        queue.base = current;
        if (current.deletedAt) {
          settleTaskFlips(memoId, null);
          return;
        }
        // Stale flips (the line stopped being a task) drop silently; the
        // settle below clears their pending marks.
        const nextContent = applyTaskFlips(current.content, batch);
        if (nextContent === current.content) {
          // Net-zero batch (e.g. tick + untick before the drain ran), or a
          // concurrent edit already landed the requested state.
          settleTaskFlips(memoId, current.content);
          continue;
        }
        const result = await guard(() => updateMemo(memoId, { expectedSeq: current.seq, content: nextContent }));
        if (!result?.memo) {
          settleTaskFlips(memoId, null);
          return;
        }
        // Set this before touching React state: another queued batch can now
        // continue from the response's seq/content in this microtask.
        queue.base = freshestTaskMemo(queue.base, result.memo);
        commitTaskBatch(result.memo);
      }
    } catch (cause) {
      queue.flips.length = 0;
      settleTaskFlips(memoId, null);
      if (!reconcileVersionConflict(cause)) {
        showToast(errorMessage(cause, "Couldn’t update the task.", "任务状态更新失败"), "error");
      }
    } finally {
      queue.running = false;
    }
  }

  /**
   * Land one toggle batch. The card moves when the edit moves it — Edited
   * sorts reorder on the updatedAt bump, and ticking a memo's last open
   * task drops it out of the open-task filter — and otherwise nothing does,
   * leaving the motion to the checkbox's own transition.
   */
  function commitTaskBatch(nextMemo: Memo) {
    const { view: liveView, filters: liveFilters } = feedContextRef.current;
    const leavesTaskFilter = liveFilters.hasOpenTask && !facetsOf(nextMemo).hasOpenTask;
    moveFeed("task", [nextMemo.id], () => {
      applySyncChanges([nextMemo], [], []);
      settleTaskFlips(nextMemo.id, nextMemo.content);
    });
    void runSync();
    notifyPeers();
    if (liveView === "memos" && leavesTaskFilter) {
      showToast(tr("All tasks done — this memo left the “With open tasks” filter", "任务已全部完成，已移出「含未完成任务」筛选"));
    }
  }

  return { setPendingTaskFlips, taskFlipQueueRef, handleToggleTask, pendingTaskFlips };
}

export type TaskFlips = ReturnType<typeof useTaskFlips>;
