import { useCallback, useEffect, useRef } from "react";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Lens } from "./useLens";

interface ConfirmArmingDeps {
  lens: Lens;
  dialogs: Dialogs;
  notebook: Notebook;
}

/**
 * Two-step deletes: the first press arms the button, the second one fires.
 */
export function useConfirmArming({ lens, dialogs, notebook }: ConfirmArmingDeps) {
  const { view } = lens;
  const { confirmBatchDelete, confirmEmptyTrash, emptyTrashBusyRef, setConfirmBatchDelete, setConfirmEmptyTrash } = dialogs;
  const { moveFeed } = notebook;

  /**
   * An armed pill fires on its next click — but the arming morph puts the
   * live confirm under the cursor at once, so a double-click (or a twitchy
   * second click) would delete forever. A confirming click counts only as a
   * fresh single click at least 450ms after arming; Enter or Space (detail
   * 0) after that beat still confirms.
   */
  const emptyTrashArmedAtRef = useRef(0);
  const batchDeleteArmedAtRef = useRef(0);
  const confirmTooSoon = (armedAt: number, event?: { detail: number }) => (event?.detail ?? 0) > 1 || performance.now() - armedAt < 450;

  /**
   * Arming/disarming Empty Trash swaps the pill's label (and width) — run it
   * as a change of the chrome so the pill morphs instead of snapping, and
   * stays pressable throughout. Blur and view-switch disarms stay plain
   * setState: they race other changes.
   */
  const setEmptyTrashArm = useCallback((value: boolean) => {
    if (value) emptyTrashArmedAtRef.current = performance.now();
    moveFeed("select", [], () => setConfirmEmptyTrash(value));
  }, [moveFeed]);
  // A primed Empty Trash button disarms on its own if the second click
  // never lands (but not while the delete request is in flight).
  useEffect(() => {
    if (!confirmEmptyTrash) return;
    const timer = window.setTimeout(() => {
      if (!emptyTrashBusyRef.current) setEmptyTrashArm(false);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [confirmEmptyTrash, setEmptyTrashArm]);
  useEffect(() => {
    if (view !== "trash") setConfirmEmptyTrash(false);
  }, [view]);

  /** Batch-delete arming: same pill-morph language as Empty Trash. */
  const setBatchDeleteArm = useCallback((value: boolean) => {
    if (value) batchDeleteArmedAtRef.current = performance.now();
    moveFeed("select", [], () => setConfirmBatchDelete(value));
  }, [moveFeed]);
  useEffect(() => {
    if (!confirmBatchDelete) return;
    const timer = window.setTimeout(() => setBatchDeleteArm(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmBatchDelete, setBatchDeleteArm]);

  return { setEmptyTrashArm, setBatchDeleteArm, confirmTooSoon, batchDeleteArmedAtRef, emptyTrashArmedAtRef };
}

export type ConfirmArming = ReturnType<typeof useConfirmArming>;
