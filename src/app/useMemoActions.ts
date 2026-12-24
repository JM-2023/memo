import { useCallback, useRef, useState } from "react";
import { purgeMemo, restoreMemo, trashMemo, updateMemo } from "../lib/api";
import type { Departure } from "../lib/feedMotion";
import { type OptimisticLayer, type OptimisticPatch, withoutPatch, withPatch } from "../lib/optimisticMemos";
import type { PurgedMemo } from "../lib/syncState";
import type { Memo } from "../lib/types";
import { holdFeedFocus } from "./feedFocus";
import type { Notebook } from "./notebook";
import type { MemoEditing } from "./useMemoEditing";
import { useI18n } from "../lib/i18n";

interface MemoActionsDeps {
  notebook: Notebook;
  editing: MemoEditing;
}

/**
 * The verbs on one memo. The card shows the result at once; the server's answer
 * confirms it or puts it back.
 */
export function useMemoActions({ notebook, editing }: MemoActionsDeps) {
  const { errorMessage, tr } = useI18n();
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast } = notebook;
  const { reconcileVersionConflict } = editing;

  // Pin / trash / restore: the same idea as the checkbox layer, one level up.
  // The guessed pinnedAt/deletedAt shows at the click (see optimisticMemos);
  // the per-memo token both marks the request in flight — a second tap on
  // the same memo waits instead of racing into a false "changed elsewhere"
  // conflict.
  const [optimisticMemos, setOptimisticMemos] = useState<OptimisticLayer>(() => new Map());
  const memoActionTokensRef = useRef(new Map<string, object>());

  /**
   * One optimistic pin / trash / restore. The guess lands at the click and
   * the card moves in its verb's language (lifted to the top, sunk out of
   * the feed, lifted out of Trash); the server's answer then replaces it in
   * place — same outcome, nothing moves. A failure peels the guess off with
   * the opposite verb, so the card goes back where it was, and rethrows for
   * the caller's toast. Resolves to null when the memo already has an action
   * in flight (or the session went away) — nothing to report then.
   */
  async function runOptimisticMemoAction(
    memo: Memo,
    patch: OptimisticPatch,
    request: () => Promise<Memo | null>,
    onDeparted?: (departed: Departure | undefined) => void
  ): Promise<Memo | null> {
    const tokens = memoActionTokensRef.current;
    if (tokens.has(memo.id)) return null;
    const token = {};
    tokens.set(memo.id, token);
    const intent = "deletedAt" in patch ? (patch.deletedAt ? "trash" : "restore") : patch.pinnedAt ? "pin" : "unpin";
    const undone = { pin: "unpin", unpin: "pin", trash: "restore", restore: "trash" } as const;
    // A card the guess removes (trash, restore) must not drop keyboard focus
    // to <body>: hand it on to a neighbour, as applyRemoval does. One the
    // guess carries off screen (a pin lifting it to the top, an unpin
    // sinking it) leaves focus at the reader's place the same way.
    const refocus = holdFeedFocus(memo.id);
    const departed = moveFeed(intent, [memo.id], () => setOptimisticMemos((current) => withPatch(current, memo.id, patch))).departed.get(memo.id);
    refocus(departed);
    onDeparted?.(departed);
    let settled: Memo | null = null;
    try {
      settled = await request();
    } finally {
      tokens.delete(memo.id);
      // The answer lands in place; a failure carries the card back, maybe
      // off screen again — focus that went with it stays here too.
      const refocusSettled = holdFeedFocus(memo.id);
      const back = moveFeed(settled ? intent : undone[intent], [memo.id], () => {
        if (settled) applySyncChanges([settled], [], []);
        setOptimisticMemos((current) => withoutPatch(current, memo.id));
      }).departed.get(memo.id);
      refocusSettled(back);
    }
    if (settled) {
      void runSync();
      notifyPeers();
    }
    return settled;
  }

  async function handleTogglePin(memo: Memo) {
    const pinning = !memo.pinnedAt;
    // Where the guess carried the card, if it left the screen.
    let went: Departure | undefined;
    try {
      const nextMemo = await runOptimisticMemoAction(
        memo,
        { pinnedAt: pinning ? new Date().toISOString() : null },
        async () => {
          const result = await guard(() => updateMemo(memo.id, { expectedSeq: memo.seq, pinned: pinning }));
          return result?.memo ?? (result?.memoPatch ? { ...memo, ...result.memoPatch } : null);
        },
        (departed) => {
          went = departed;
        }
      );
      if (!nextMemo) return;
      // Pinning lifts a card from deep in the feed out of view, so the
      // reverse rides on the toast. When the card left the screen, the
      // toast says where it went, as a save that moves one does: a pin can
      // only lift it to the pinned memos at the top, an unpin only sink it.
      const moved = went === "up" || went === "down";
      showToast(
        nextMemo.pinnedAt
          ? moved
            ? tr("Pinned — the memo moved to the top", "已置顶，这条笔记移到了顶部")
            : tr("Pinned", "已置顶")
          : moved
            ? tr("Unpinned — the memo moved further down this list", "已取消置顶，这条笔记移到了列表靠后")
            : tr("Unpinned", "已取消置顶"),
        "info",
        { action: { label: tr("Undo", "撤销"), run: () => void handleTogglePin(nextMemo) } }
      );
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t update the memo.", "更新笔记失败"), "error");
    }
  }

  async function handleCopy(memo: Memo) {
    try {
      await navigator.clipboard.writeText(memo.content);
      // Named like the menu item that did it ("Copy content"), so the toast
      // says what is on the clipboard now.
      showToast(tr("Copied the memo’s content", "已复制这条笔记的内容"));
    } catch {
      showToast(tr("Couldn’t copy the memo’s content.", "复制笔记内容失败"), "error");
    }
  }

  /**
   * A permanent delete from Trash: the card fades where it stood — no
   * recede, nothing is going anywhere — while the cards below glide up into
   * its place on the compositor. No height-collapse hand-off, so there is
   * nothing to snap at the end.
   */
  const applyRemoval = useCallback(
    (changed: Memo[], purged: PurgedMemo[]) => {
      const refocus = holdFeedFocus();
      const ids = [...changed.map((memo) => memo.id), ...purged.map((memo) => memo.id)];
      moveFeed("purge", ids, () => applySyncChanges(changed, purged, []));
      refocus();
      void runSync();
      notifyPeers();
    },
    [applySyncChanges, moveFeed, runSync, notifyPeers]
  );

  /** Resolves true once the memo is in Trash; false when the move was refused or failed. */
  async function handleTrash(memo: Memo): Promise<boolean> {
    try {
      const trashed = await runOptimisticMemoAction(
        memo,
        { deletedAt: new Date().toISOString() },
        async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!trashed) return false;
      // Reversible, so the toast carries the reverse — the trashed memo's
      // own seq, since the trip to Trash bumped it.
      // Named like the batch toast ("Moved 3 memos to Trash") and the
      // restore below ("Restored the memo").
      showToast(tr("Moved the memo to Trash", "已将这条笔记移入回收站"), "info", { action: { label: tr("Undo", "撤销"), run: () => void handleRestore(trashed) } });
      return true;
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return false;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
      return false;
    }
  }

  async function handleRestore(memo: Memo) {
    try {
      const restored = await runOptimisticMemoAction(
        memo,
        { deletedAt: null },
        async () => (await guard(() => restoreMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!restored) return;
      // Reversible like the trip to Trash, so it carries the way back — the
      // restored memo's own seq, as batch restore does.
      showToast(tr("Restored the memo", "已恢复这条笔记"), "info", {
        action: { label: tr("Undo", "撤销"), run: () => void handleTrash(restored) }
      });
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t restore the memo.", "恢复笔记失败"), "error");
    }
  }

  async function handlePurge(memo: Memo) {
    try {
      const result = await guard(() => purgeMemo(memo.id, memo.seq));
      if (!result) return;
      applyRemoval([], result.purged);
      showToast(tr("Permanently deleted the memo", "已彻底删除这条笔记"));
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
    }
  }

  return {
    setOptimisticMemos, memoActionTokensRef, optimisticMemos, runOptimisticMemoAction, handleRestore, handleTrash, handleTogglePin,
    handleCopy, handlePurge
  };
}

export type MemoActions = ReturnType<typeof useMemoActions>;
