import { useCallback } from "react";
import { ApiError, getStorageReport } from "../lib/api";
import type { Notebook } from "./notebook";
import type { ToastOptions } from "./toasts";
import type { BulkActions } from "./useBulkActions";
import type { Dialogs } from "./useDialogs";
import type { MemoActions } from "./useMemoActions";
import type { Records } from "./useRecords";
import { useI18n } from "../lib/i18n";

interface StorageActionsDeps {
  notebook: Notebook;
  records: Records;
  dialogs: Dialogs;
  memoActions: MemoActions;
  bulk: BulkActions;
}

/**
 * What the Storage pane reads and deletes.
 */
export function useStorageActions({ notebook, records, dialogs, memoActions, bulk }: StorageActionsDeps) {
  const { tr } = useI18n();
  const { guard, syncStateRef } = notebook;
  const { memos } = records;
  const { setSettings } = dialogs;
  const { handleTrash } = memoActions;
  const { purgeMany } = bulk;

  /**
   * A full database is the one refusal the owner can do something about:
   * its toast leads to the Storage view, where the space can be found.
   */
  function storageFullHelp(cause: unknown): ToastOptions {
    if (!(cause instanceof ApiError) || cause.code !== "STORAGE_FULL") return {};
    return { action: { label: tr("Free up space", "释放空间"), run: () => setSettings({ section: "storage" }), movesFocus: true } };
  }

  /** The Storage view's report, through the session guard like every other call. */
  const loadStorageReport = useCallback(() => guard(() => getStorageReport()), [guard]);

  /** The Storage view's "delete forever" for old Trash: the select-mode purge, on the memos it named. */
  async function purgeFromStorage(ids: string[]) {
    const wanted = new Set(ids);
    await purgeMany(memos.filter((memo) => memo.deletedAt && wanted.has(memo.id)));
  }

  /** A look-alike moved to Trash from the Storage view: the ⋯ menu's own move, Undo toast and all. */
  function trashFromStorage(id: string): Promise<boolean> {
    const memo = syncStateRef.current.memos.get(id);
    return memo && !memo.deletedAt ? handleTrash(memo) : Promise.resolve(false);
  }

  return { storageFullHelp, loadStorageReport, purgeFromStorage, trashFromStorage };
}

export type StorageActions = ReturnType<typeof useStorageActions>;
