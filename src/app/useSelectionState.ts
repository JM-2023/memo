import { useRef, useState } from "react";
import type { PendingBatchTag } from "./model";

/**
 * Select mode: the picked memos and the batch under way on them.
 */
export function useSelectionState() {

  // Multi-select mode: entered from the location dropdown, exits via 取消 /
  // Escape / view switches / a fully successful batch delete.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const restoreLocationFocusRef = useRef(false);

  const [batchBusy, setBatchBusy] = useState(false);
  // Settled/total while a select-mode action spans several requests.
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  const pendingBatchTagRef = useRef<PendingBatchTag | null>(null);

  return {
    setSelectMode, setSelected, setBatchBusy, pendingBatchTagRef, selected, selectMode, batchBusy, restoreLocationFocusRef,
    setBatchProgress, batchProgress
  };
}

export type SelectionState = ReturnType<typeof useSelectionState>;
