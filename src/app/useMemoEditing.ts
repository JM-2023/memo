import { useEffect, useRef, useState } from "react";
import type { EditDraft, EditHandle, EditorSubmission } from "../components/Editor";
import { useLatest } from "../hooks/useLatest";
import { useStableHandlers } from "../hooks/useStableHandlers";
import { ApiError, updateMemo } from "../lib/api";
import { memoMatchesSubmittedDraft } from "../lib/memoRecovery";
import type { Memo } from "../lib/types";
import type { Notebook } from "./notebook";
import type { Lens } from "./useLens";
import type { Records } from "./useRecords";
import type { SelectionState } from "./useSelectionState";
import { useI18n } from "../lib/i18n";

interface MemoEditingDeps {
  records: Records;
  notebook: Notebook;
  lens: Lens;
  selection: SelectionState;
}

/**
 * Editing a memo in place: one open edit at a time, a discarded draft that Undo
 * brings back, and the conflict when a newer version arrived meanwhile.
 */
export function useMemoEditing({ records, notebook, lens, selection }: MemoEditingDeps) {
  const { tr } = useI18n();
  const { syncState } = records;
  const { applySyncChanges, guard, moveFeed, notifyPeers, runSync, showToast, syncStateRef } = notebook;
  const { view } = lens;
  const { selectMode } = selection;

  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useLatest(editingId);
  const editingBaseSeqRef = useRef<number | null>(null);
  const [editConflictId, setEditConflictId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const editDraftRef = useRef<{ memoId: string; content: string } | null>(null);
  const heldEditRef = useRef<{ memoId: string; content: string; baseSeq: number | null } | null>(null);
  // The held base waits here until the edit-conflict effect sees the resumed
  // editingId: that effect clears editingBaseSeqRef whenever no edit is open,
  // including in the very commit that hands the edit back.
  const resumedBaseRef = useRef<{ memoId: string; baseSeq: number | null } | null>(null);

  const [editSeed, setEditSeed] = useState<{ memoId: string; content: string } | null>(null);
  // The last edit Esc / Cancel discarded, held in memory only (drafts are
  // never persisted) for the Undo on its toast; and the draft that Undo is
  // reopening, handed to the editor as it mounts.
  const discardedEditRef = useRef<{ memoId: string; draft: EditDraft; baseSeq: number | null } | null>(null);
  const [reopenedDraft, setReopenedDraft] = useState<{ memoId: string; draft: EditDraft } | null>(null);
  // The open edit's handle — whether it holds changes, and the levers
  // another memo's Edit pulls on it (handleStartEdit). Keyed by the handle
  // itself: an outgoing editor still finishing its morph lets go of its own,
  // never the next one's.
  const openEditHandleRef = useRef<{ memoId: string; handle: EditHandle } | null>(null);

  // The seed belongs to that one resumed edit; a later edit starts from the memo.
  useEffect(() => {
    if (editSeed && editingId !== editSeed.memoId) setEditSeed(null);
  }, [editingId, editSeed]);

  useEffect(() => {
    if (!editingId) {
      editingBaseSeqRef.current = null;
      setEditConflictId(null);
      setReopenedDraft(null);
      return;
    }
    const resumed = resumedBaseRef.current;
    if (resumed) {
      resumedBaseRef.current = null;
      if (resumed.memoId === editingId) editingBaseSeqRef.current = resumed.baseSeq;
    }
    const current = syncState.memos.get(editingId);
    if (!current || current.deletedAt) {
      setEditingId(null);
      setEditConflictId(null);
      showToast(tr("This memo was deleted elsewhere. Editing was closed.", "这条笔记已在别处删除，编辑已关闭"), "error");
      return;
    }
    const baseSeq = editingBaseSeqRef.current;
    if (baseSeq !== null && current.seq > baseSeq) setEditConflictId(editingId);
  }, [editingId, syncState.memos, showToast, tr]);

  function reconcileVersionConflict(cause: unknown, preserveDraft = false): boolean {
    if (!(cause instanceof ApiError) || cause.code !== "VERSION_CONFLICT") return false;
    if (cause.current) applySyncChanges([cause.current], [], []);
    void runSync();
    if (preserveDraft && editingId) {
      // The open edit's own note says it, once, with the way on (Editor
      // speaks it politely): the draft is safe, so no error toast on top.
      setEditConflictId(editingId);
      return true;
    }
    showToast(
      preserveDraft
        ? tr("A newer version arrived. Your draft is safe — review it before saving again.", "远端已有新版本，草稿已保留，请确认后再次保存")
        : tr("This memo changed elsewhere. The latest version is now shown.", "这条笔记已在别处更新，已显示最新版本"),
      "error"
    );
    return true;
  }

  /** Pending attachments in a stashed draft hold object URLs; free them. */
  function releaseDiscardedEdit() {
    const stash = discardedEditRef.current;
    discardedEditRef.current = null;
    for (const image of stash?.draft.newImages ?? []) URL.revokeObjectURL(image.previewUrl);
  }

  /**
   * Esc / Cancel close the editor at once. A dirty edit leaves a "Discarded"
   * toast whose Undo reopens it exactly as it was — text, attachments,
   * selection and the version it was based on (so a remote change made
   * meanwhile still raises the conflict notice).
   */
  function handleCancelEdit(draft: EditDraft | null) {
    const memoId = editingIdRef.current;
    const baseSeq = editingBaseSeqRef.current;
    editingBaseSeqRef.current = null;
    setEditConflictId(null);
    setEditingId(null);
    if (!draft || !memoId) return;
    releaseDiscardedEdit();
    const entry = { memoId, draft, baseSeq };
    discardedEditRef.current = entry;
    showToast(tr("Discarded your edits", "已放弃这次修改"), "info", {
      action: { label: tr("Undo", "撤销"), run: () => editActions.reopen(entry) }
    });
  }

  /** The handle of the edit open now, if its editor has handed one over. */
  function openEditHandle(): EditHandle | null {
    const held = openEditHandleRef.current;
    return held && held.memoId === editingIdRef.current ? held.handle : null;
  }

  /**
   * Edit another memo while one is open. An open edit holding nothing just
   * closes and the new one opens in its place. One with changes stays: it is
   * brought back into view and flagged, and the toast offers to drop it for
   * this one — that discard leaves its own "Discarded" toast, whose Undo
   * reopens it as Esc's does.
   */
  function handleStartEdit(id: string) {
    if (syncStateRef.current.memos.get(id)?.unreadable) {
      showToast(tr("This memo could not be decrypted, so it can’t be edited.", "这条笔记无法解密，不能编辑"), "error");
      return;
    }
    const open = editingIdRef.current;
    if (open && open !== id) {
      const handle = openEditHandle();
      if (!handle || handle.dirty) {
        handle?.attend();
        showToast(
          tr("Save or cancel the open edit before editing another memo.", "请先保存或取消当前编辑，再编辑其他笔记"),
          "info",
          handle ? { action: { label: tr("Discard & edit this", "放弃并编辑这条"), run: () => editActions.discardAndEdit(open, id) } } : {}
        );
        return;
      }
    }
    openEdit(id);
  }

  function openEdit(id: string) {
    editingBaseSeqRef.current = syncStateRef.current.memos.get(id)?.seq ?? null;
    setEditConflictId(null);
    // A reopened draft belongs to the edit it reopened, not to this one.
    setReopenedDraft((current) => (current?.memoId === id ? current : null));
    setEditingId(id);
  }

  /** The toast's "Discard & edit this": drop the open edit (Esc's way, Undo and all), then open `id`. */
  function discardAndEdit(open: string, id: string) {
    const handle = openEditHandle();
    if (editingIdRef.current !== open || !handle) {
      // Things moved on since the toast went up: ask afresh.
      handleStartEdit(id);
      return;
    }
    // A save under way holds the edit: nothing is dropped, nothing opens.
    if (!handle.discard()) return;
    openEdit(id);
  }

  function reopenDiscardedEdit(entry: { memoId: string; draft: EditDraft; baseSeq: number | null }) {
    // A later discard replaced (and released) this one.
    if (discardedEditRef.current !== entry) return;
    const open = editingIdRef.current;
    if (open) {
      // An untouched edit of another memo gives way, as it does for Edit.
      const handle = openEditHandle();
      if (open === entry.memoId || !handle || handle.dirty) {
        handle?.attend();
        showToast(tr("Save or cancel the open edit before editing another memo.", "请先保存或取消当前编辑，再编辑其他笔记"));
        return;
      }
    }
    const current = syncStateRef.current.memos.get(entry.memoId);
    if (!current || current.deletedAt) {
      releaseDiscardedEdit();
      showToast(tr("Couldn’t reopen the edit: the memo was deleted.", "无法恢复编辑：这条笔记已被删除"), "error");
      return;
    }
    if (view !== "memos" || selectMode) {
      showToast(tr("Go back to your memos to reopen the edit.", "回到笔记列表后再恢复编辑"));
      return;
    }
    // The editor owns the draft (and its preview URLs) from here on.
    discardedEditRef.current = null;
    editingBaseSeqRef.current = entry.baseSeq;
    setEditConflictId(null);
    setReopenedDraft({ memoId: entry.memoId, draft: entry.draft });
    setEditingId(entry.memoId);
  }

  /** The reader takes a conflict's newer version as the base their draft is saved over. */
  function acceptEditConflict(id: string) {
    const current = syncStateRef.current.memos.get(id);
    if (!current || current.deletedAt) return;
    editingBaseSeqRef.current = current.seq;
    setEditConflictId(null);
    showToast(tr("Your draft is still here. Saving now will use the latest version as its base.", "草稿仍在，再次保存将以最新版本为基线"));
  }

  // What a toast raised in an earlier render does when it is pressed now.
  const editActions = useStableHandlers({ reopen: reopenDiscardedEdit, discardAndEdit });

  async function handleSaveEdit(memo: Memo, data: EditorSubmission): Promise<boolean> {
    setSavingEdit(true);
    try {
      const result = await guard(() =>
        updateMemo(
          memo.id,
          {
            expectedSeq: editingBaseSeqRef.current ?? memo.seq,
            content: data.content,
            addImages: data.newImages,
            removeImageIds: data.removeImageIds
          },
          { onUploadProgress: data.onUploadProgress, signal: data.signal }
        )
      ).catch((cause: unknown) => {
        // A save that got through but whose answer never came back (a lost
        // response, or Esc once the request had left) meets its own version
        // on the next try: that is this edit, saved — not a change made
        // elsewhere. The same recovery as a create's (OutboxQueue.deliver).
        const kept = memo.images.filter((image) => !data.removeImageIds.includes(image.id)).map((image) => image.id);
        if (
          cause instanceof ApiError &&
          cause.code === "VERSION_CONFLICT" &&
          cause.current &&
          memoMatchesSubmittedDraft(cause.current, data.content, [...new Set([...kept, ...data.newImages.map((image) => image.id)])])
        ) {
          return { memo: cause.current };
        }
        throw cause;
      });
      if (!result?.memo) return false;
      const saved = result.memo;
      const land = () => {
        applySyncChanges([saved], [], []);
        setEditingId(null);
        setEditConflictId(null);
        editingBaseSeqRef.current = null;
      };
      // A save can move the card. Under an Edited sort it re-sorts (to the
      // top, newest first) and glides there — or, when its new place is far
      // off-screen, lifts out of its old one while the cards below close the
      // gap, so the reader is never left facing a hole. And the lenses may
      // have moved on while the memo was open (they are free to): a memo the
      // view no longer shows recedes in the removal choreography rather than
      // vanishing as the editor closes.
      const slot = Array.from(document.querySelectorAll<HTMLElement>(".memo-feed > .memo-slot")).find((node) => node.dataset.vt === `memo-${memo.id}`);
      const focused = slot?.contains(document.activeElement) === true;
      const sibling = (node: Element | null | undefined, step: "nextElementSibling" | "previousElementSibling") => {
        for (let next = node?.[step]; next; next = next[step]) if (next.classList.contains("memo-slot")) return next;
        return null;
      };
      const successor = sibling(slot, "nextElementSibling") ?? sibling(slot, "previousElementSibling");
      const went = moveFeed("edit-save", [memo.id], land).departed.get(memo.id);
      // Focus that left with the card would be off-screen (Tab would then
      // scroll the reader away to it): it stays at the reader's place, on
      // the card that took the edited one's, as it does when a card is
      // removed. The card returns focus to its own ⋯ a frame after its
      // editor closes; the second pass follows that frame.
      const trigger = focused && went ? successor?.querySelector<HTMLElement>(".memo-menu-trigger:not([tabindex='-1'])") : null;
      if (trigger?.isConnected) {
        trigger.focus({ preventScroll: true });
        window.requestAnimationFrame(() => {
          if (slot?.contains(document.activeElement)) trigger.focus({ preventScroll: true });
        });
      }
      void runSync();
      notifyPeers();
      showToast(
        went === "up"
          ? tr("Saved your edits — the memo moved to the top", "已保存这次修改，这条笔记移到了顶部")
          : went === "down"
            ? tr("Saved your edits — the memo moved further down this list", "已保存这次修改，这条笔记移到了列表靠后")
            : tr("Saved your edits", "已保存这次修改")
      );
      return true;
    } catch (cause) {
      // Esc stopped it (Editor): the edit stays open as it was. A save that
      // reached the server anyway meets its own version on the next try,
      // which lands as saved (above).
      if (data.signal?.aborted) {
        showToast(tr("Stopped saving your edits", "已停止保存这次修改"));
        return false;
      }
      if (reconcileVersionConflict(cause, true)) return false;
      throw cause;
    } finally {
      setSavingEdit(false);
    }
  }

  return {
    editingBaseSeqRef, resumedBaseRef, releaseDiscardedEdit, setEditingId, setEditConflictId, setReopenedDraft, setSavingEdit, heldEditRef,
    setEditSeed, editingIdRef, editDraftRef, editingId, reconcileVersionConflict, handleStartEdit, handleCancelEdit, handleSaveEdit,
    acceptEditConflict, openEditHandleRef, savingEdit, editConflictId, reopenedDraft, editSeed
  };
}

export type MemoEditing = ReturnType<typeof useMemoEditing>;
