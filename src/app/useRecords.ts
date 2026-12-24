import { useCallback, useMemo, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import { createSyncState, memosOf, type SyncState } from "../lib/syncState";
import type { BootstrapJob, BootstrapLoad } from "./model";

/**
 * The notebook as this device holds it: the synced state, the cursor its
 * snapshot was sealed at, and a cold start still loading its older pages.
 */
export function useRecords() {

  const [syncState, setSyncState] = useState(() => createSyncState());
  // Cursor paired with the rendered state for cache persistence. The network
  // cursor may advance just before React commits a delta; stamping that newer
  // cursor onto the previous render could make a warm start skip the delta.
  const [snapshotCursor, setSnapshotCursor] = useState(0);
  const [snapshotSyncEpoch, setSnapshotSyncEpoch] = useState("");
  const syncStateRef = useLatest(syncState);

  // The exact state a warm start opened from the sealed record: saving it
  // again would only re-encrypt what is already stored.
  const skipSnapshotSaveForRef = useRef<SyncState | null>(null);
  // A cold start renders its first page, then loads the rest in the
  // background; the snapshot is saved only once that working set is whole.
  const [bootstrapLoad, setBootstrapLoad] = useState<BootstrapLoad | null>(null);
  const bootstrapJobRef = useRef<BootstrapJob | null>(null);
  const stopBootstrapLoad = useCallback(() => {
    if (bootstrapJobRef.current) window.clearTimeout(bootstrapJobRef.current.timer);
    bootstrapJobRef.current = null;
    setBootstrapLoad(null);
  }, []);
  // Every memo in state came from a page or a newer sync; cap at the frozen
  // total so memos written meanwhile never count past it.
  const loadedMemoCount = bootstrapLoad?.total == null ? syncState.memos.size : Math.min(syncState.memos.size, bootstrapLoad.total);
  const memos = useMemo(() => memosOf(syncState), [syncState.memos]);

  return {
    syncState, bootstrapJobRef, skipSnapshotSaveForRef, stopBootstrapLoad, setSyncState, setSnapshotCursor, setSnapshotSyncEpoch,
    syncStateRef, bootstrapLoad, setBootstrapLoad, snapshotSyncEpoch, snapshotCursor, memos, loadedMemoCount
  };
}

export type Records = ReturnType<typeof useRecords>;
