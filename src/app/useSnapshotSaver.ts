import { useEffect } from "react";
import { saveSnapshot } from "../lib/cache";
import { pruneImageCache } from "../lib/imageCache";
import { purgedOf, tagsOfState } from "../lib/syncState";
import type { Records } from "./useRecords";
import type { Session } from "./useSession";

interface SnapshotSaverDeps {
  session: Session;
  records: Records;
  snapshotWriter: boolean;
}

/**
 * Seals the working set on this device once changes settle.
 */
export function useSnapshotSaver({ session, records, snapshotWriter }: SnapshotSaverDeps) {
  const { phase } = session;
  const { bootstrapLoad, memos, skipSnapshotSaveForRef, snapshotCursor, snapshotSyncEpoch, syncState } = records;

  // Persist the working set (sealed) once changes settle.
  useEffect(() => {
    if (phase !== "ready" || !snapshotSyncEpoch || bootstrapLoad || !snapshotWriter) return;
    if (skipSnapshotSaveForRef.current === syncState) return;
    skipSnapshotSaveForRef.current = null;
    let idleId = 0;
    let fallbackId = 0;
    const save = () => {
      void saveSnapshot({
        cursor: snapshotCursor,
        syncEpoch: snapshotSyncEpoch,
        memos,
        tags: tagsOfState(syncState),
        purged: purgedOf(syncState)
      });
      // Sealed feed previews follow the snapshot: drop those whose memo is gone.
      void pruneImageCache(memos);
    };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(save, { timeout: 3_000 });
      } else {
        fallbackId = window.setTimeout(save, 0);
      }
    }, 600);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(fallbackId);
      if (idleId) window.cancelIdleCallback(idleId);
    };
  }, [phase, snapshotCursor, snapshotSyncEpoch, syncState, memos, bootstrapLoad, snapshotWriter]);
}
