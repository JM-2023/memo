import { useRef, useState } from "react";
import { useLatestInto } from "../hooks/useLatest";
import { ApiError, exportData, importDataInChunks, isTransientImportFailure, type UnrestorableMemos } from "../lib/api";
import { BackupFormatError, inspectBackup, readBackupItems } from "../lib/backupFile";
import { dateKey, formatTime } from "../lib/dates";
import { downloadBlob } from "../lib/download";
import { MAX_CONTENT_CHARS } from "../lib/memoRules";
import type { Notebook } from "./notebook";
import { STICKY_TOAST_MS } from "./toasts";
import type { Dialogs } from "./useDialogs";
import type { Records } from "./useRecords";
import type { Toasts } from "./useToasts";
import { useI18n } from "../lib/i18n";

interface BackupDeps {
  records: Records;
  dialogs: Dialogs;
  toaster: Toasts;
  notebook: Notebook;
}

/**
 * Exporting the notebook to a file, and importing one.
 */
export function useBackup({ records, dialogs, toaster, notebook }: BackupDeps) {
  const { count, errorMessage, formatNumber, locale, tr } = useI18n();
  const { syncState } = records;
  const { importTarget, setDialogBusy, setImportTarget } = dialogs;
  const { dismissToast, toastsRef, updateToastDetail } = toaster;
  const { guard, notifyPeers, runSync, showToast } = notebook;

  const exportAgainRef = useRef<() => Promise<void>>(async () => undefined);

  const [importProgress, setImportProgress] = useState<{ done: number; stopping: boolean } | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  // A running export: its Stop handle and the toast that shows its progress.
  const exportRef = useRef<{ controller: AbortController; toastId: number; text: string; detail?: string } | null>(null);

  function showExportToast(text: string, detail: string | undefined, controller: AbortController): number {
    return showToast(text, "info", {
      detail,
      duration: STICKY_TOAST_MS,
      action: { label: tr("Stop", "停止"), run: () => controller.abort() }
    });
  }

  async function handleExport() {
    // One export at a time. Asking again only brings a dismissed progress
    // toast back into view.
    const running = exportRef.current;
    if (running) {
      if (!toastsRef.current.some((toast) => toast.id === running.toastId && !toast.leaving)) {
        running.toastId = showExportToast(running.text, running.detail, running.controller);
      }
      return;
    }
    const controller = new AbortController();
    const text = tr("Exporting your backup…", "正在导出备份…");
    const job: { controller: AbortController; toastId: number; text: string; detail?: string } = {
      controller,
      toastId: showExportToast(text, undefined, controller),
      text
    };
    exportRef.current = job;
    const finish = () => {
      if (exportRef.current === job) exportRef.current = null;
      dismissToast(job.toastId);
    };
    let blob: Blob | undefined;
    // Set by the last page when some memos would not import back.
    const report: { unrestorable: UnrestorableMemos | null; unreadable: number } = { unrestorable: null, unreadable: 0 };
    try {
      blob = await guard(() =>
        exportData({
          signal: controller.signal,
          onProgress: ({ done, total }) => {
            job.detail = tr(`${formatNumber(done)} of ${count(total, "memo")}`, `${formatNumber(done)} / ${count(total, "memo")}`);
            updateToastDetail(job.toastId, job.detail);
          },
          onUnrestorable: (memos) => {
            report.unrestorable = memos;
          },
          onUnreadable: (memos) => {
            report.unreadable = memos;
          }
        })
      );
    } catch (cause) {
      finish();
      if (controller.signal.aborted) showToast(tr("Stopped exporting your backup", "已停止导出备份"));
      else if (cause instanceof ApiError && cause.code === "BACKUP_CHANGED") {
        // A write landed between two pages; a fresh run reads one moment.
        showToast(errorMessage(cause, "Couldn’t export the backup.", "导出备份失败"), "error", {
          action: { label: tr("Export again", "重新导出"), run: () => void exportAgainRef.current() }
        });
      } else showToast(errorMessage(cause, "Couldn’t export the backup.", "导出备份失败"), "error");
      return;
    }
    finish();
    if (!blob) return;
    downloadBlob(blob, `memo-backup-${dateKey(new Date())}.json`);
    if (report.unreadable > 0) {
      showToast(
        tr(
          `Exported your backup without ${count(report.unreadable, "memo")} that couldn’t be decrypted.`,
          `已导出备份，但有 ${count(report.unreadable, "memo")}无法解密，未包含在内`
        ),
        "error"
      );
    }
    const broken = report.unrestorable;
    if (!broken) {
      if (report.unreadable === 0) showToast(tr("Exported your backup", "已导出备份"));
      return;
    }
    // Memos from before today's body rule: in the file, but its import
    // would refuse them. Named by stamp so they can be found and fixed.
    const stamps = broken.ids.flatMap((id) => {
      const memo = syncState.memos.get(id);
      return memo ? [formatTime(memo.createdAt, locale)] : [];
    });
    const more = broken.count - stamps.length;
    const listEn = stamps.length > 0 ? ` (${stamps.join("; ")}${more > 0 ? ` and ${formatNumber(more)} more` : ""})` : "";
    const listZh = stamps.length > 0 ? `（${stamps.join("、")}${more > 0 ? " 等" : ""}）` : "";
    const them = broken.count === 1 ? "it" : "them";
    showToast(
      tr(
        `Exported your backup, but ${count(broken.count, "memo")} in it won’t import back: empty, or over ${formatNumber(MAX_CONTENT_CHARS)} characters${listEn}. Edit ${them}, then export again.`,
        `已导出备份，但其中 ${count(broken.count, "memo")}无法导回：内容为空或超过 ${formatNumber(MAX_CONTENT_CHARS)} 字${listZh}。请先编辑，再重新导出`
      ),
      "error"
    );
  }

  // A toast's action outlives the render that created it; run the latest.
  useLatestInto(exportAgainRef, handleExport);

  async function handleImportFile(file: File) {
    try {
      // Validates and counts in one streaming pass; nothing of the file is
      // kept but its handle.
      const { memoCount, imageCount } = await inspectBackup(file);
      setImportTarget({ file, memoCount, imageCount });
    } catch (cause) {
      showToast(
        cause instanceof BackupFormatError
          ? tr("This isn’t a memo backup file.", "这不是有效的备份文件")
          : tr("Couldn’t read the backup file.", "无法读取备份文件"),
        "error"
      );
    }
  }

  function stopImport() {
    importAbortRef.current?.abort();
    setImportProgress((current) => (current ? { ...current, stopping: true } : current));
  }

  /**
   * Resolves true once the import is over (done, or stopped part-way): the
   * dialog exits in its busy look, then onDone closes it.
   */
  async function handleImportConfirmed(): Promise<boolean> {
    if (!importTarget || importAbortRef.current) return false;
    const { file } = importTarget;
    const controller = new AbortController();
    importAbortRef.current = controller;
    let done = 0;
    setDialogBusy(true);
    setImportProgress({ done: 0, stopping: false });
    try {
      const result = await guard(() =>
        importDataInChunks(readBackupItems(file), {
          signal: controller.signal,
          onProgress: (progress) => {
            done = progress.done;
            setImportProgress((current) => ({ done: progress.done, stopping: current?.stopping ?? false }));
          }
        })
      );
      if (!result) return false;
      // The imported rows carry fresh seqs, so one incremental sync pulls
      // them in (and sibling tabs hear about it too) — the dialog leaves
      // once they are in the feed behind it.
      await runSync();
      notifyPeers();
      if (result.imported > 0) {
        const skippedLabel = result.skipped > 0 ? ` — skipped ${result.skipped} that already existed` : "";
        const skippedZh = result.skipped > 0 ? `，跳过 ${result.skipped} 条已存在的笔记` : "";
        showToast(
          tr(
            `Imported ${count(result.imported, "memo")} with ${count(result.images, "image")}${skippedLabel}`,
            `已导入 ${count(result.imported, "memo")}和 ${count(result.images, "image")}${skippedZh}`
          )
        );
      } else if (result.skipped > 0) {
        showToast(
          tr(
            `Nothing new to import — ${count(result.skipped, "memo")} already existed`,
            `没有可导入的新内容，${result.skipped} 条笔记已存在`
          )
        );
      } else {
        showToast(tr("Import complete — no new memos", "导入完成，没有新的笔记"));
      }
      return true;
    } catch (cause) {
      // Earlier chunks are already committed; reconcile them and let a rerun
      // skip their stable ids.
      void runSync();
      notifyPeers();
      if (controller.signal.aborted) {
        showToast(
          tr(
            `Stopped the import after ${count(done, "memo")}. Import the file again to pick up where it left off.`,
            `已停止导入，已处理 ${count(done, "memo")}。再次导入同一文件即可从中断处继续`
          )
        );
        return true;
      }
      const reason = errorMessage(cause, "Couldn’t import the backup.", "导入备份失败");
      // A rerun resumes past the committed chunks, but only a transient
      // failure can get further: a rejected memo fails the same way again.
      // The reason's own closing stop is dropped so the hint always joins it
      // as a second sentence.
      if (done > 0 && isTransientImportFailure(cause)) {
        const base = reason.replace(/[.。]\s*$/u, "");
        showToast(tr(`${base}. Import the file again to pick up where it left off.`, `${base}，再次导入同一文件即可从中断处继续`), "error");
      } else {
        showToast(reason, "error");
      }
      return false;
    } finally {
      if (importAbortRef.current === controller) importAbortRef.current = null;
      setDialogBusy(false);
      setImportProgress(null);
    }
  }

  return { importAbortRef, exportRef, setImportProgress, handleExport, importFileRef, handleImportFile, importProgress, stopImport, handleImportConfirmed };
}

export type Backup = ReturnType<typeof useBackup>;
