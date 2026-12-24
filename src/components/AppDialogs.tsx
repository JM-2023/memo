import type { Auth } from "../app/useAuth";
import type { Backup } from "../app/useBackup";
import type { BulkActions } from "../app/useBulkActions";
import type { DevicePrefs } from "../app/useDevicePrefs";
import type { Dialogs } from "../app/useDialogs";
import type { DialogSubjects } from "../app/useDialogSubjects";
import type { Filtering } from "../app/useFeedFilters";
import type { HistoryPlaces } from "../app/useHistoryPlaces";
import type { Lens } from "../app/useLens";
import type { NotebookViews } from "../app/useNotebookViews";
import type { Records } from "../app/useRecords";
import type { Reviewing } from "../app/useReviewing";
import type { ReviewState } from "../app/useReviewState";
import type { SearchScope } from "../app/useSearchScope";
import type { SelectionState } from "../app/useSelectionState";
import type { SemanticState } from "../app/useSemanticState";
import type { Session } from "../app/useSession";
import type { StorageActions } from "../app/useStorageActions";
import type { TagActions } from "../app/useTagActions";
import type { Toasts } from "../app/useToasts";
import { useI18n } from "../lib/i18n";
import { SAVED_FILTERS_LIMIT } from "../lib/savedFilters";
import { isValidTagPath, tagRenamePathsOverlap, tagsOf } from "../lib/tags";
import { BulkTagDialog } from "./BulkTagDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { LazyDialog, SettingsDialog, ShareDialog, StatsModal } from "./lazyDialogs";
import { Lightbox } from "./Lightbox";
import { PromptDialog } from "./PromptDialog";
import { RelatedMemosDialog } from "./RelatedMemosDialog";
import { ShortcutsSheet } from "./ShortcutsSheet";

interface AppDialogsProps {
  records: Records;
  review: ReviewState;
  selection: SelectionState;
  dialogs: Dialogs;
  lens: Lens;
  session: Session;
  toaster: Toasts;
  prefs: DevicePrefs;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
  subjects: DialogSubjects;
  reviewing: Reviewing;
  filtering: Filtering;
  places: HistoryPlaces;
  bulk: BulkActions;
  storage: StorageActions;
  auth: Auth;
  tagging: TagActions;
  backup: Backup;
  dropToLogin: (revoked?: boolean) => void;
  revealMemo: (id: string, missed?: () => void, deep?: boolean) => void;
  lazyDialogFailed: () => void;
  visibleSelectedCount: number;
}

/**
 * Everything that opens over the page, one at a time.
 */
export function AppDialogs({
  records, review, selection, dialogs, lens, session, toaster, prefs, views, scope, semantics, subjects, reviewing, filtering, places,
  bulk, storage, auth, tagging, backup, dropToLogin, revealMemo, lazyDialogFailed, visibleSelectedCount
}: AppDialogsProps) {
  const { count, formatNumber, tr } = useI18n();
  const { bootstrapLoad, memos, syncState } = records;
  const { reviewHidden, reviewSettings } = review;
  const { batchProgress, pendingBatchTagRef } = selection;
  const {
    bulkTagOpen, dialogBusy, enableSemanticWhenReady, importTarget, layerCloseSignal, lightbox, modelSettingsAttend, renameTagTarget,
    revealTag, setBulkTagOpen, setDialogBusy, setEnableSemanticWhenReady, setImportTarget, setLightbox, setRelatedMemoId,
    setRenameTagTarget, setRevealTag, setSettings, setShareMemo, setShortcutsOpen, setStatsOpen, setTagMemoId, settings, shareMemo,
    shortcutsOpen, statsOpen
  } = dialogs;
  const { savedFilters, savingFilter, semanticOn, setSavingFilter, setSemanticOn, view } = lens;
  const { confirmLogout, loggingOut, setConfirmLogout } = session;
  const { showToast } = toaster;
  const { setTheme, theme } = prefs;
  const { activeMemos, knownTags, uniqueTagCount, unsent } = views;
  const { feedQuery } = scope;
  const { semantic, setModelOnDevice } = semantics;
  const { recommendedTags, relatedMemo, semanticVectors, tagMemo } = subjects;
  const { handleSaveReviewSettings, reviewHiddenCount, unhideFromReview } = reviewing;
  const { handleSaveFilterConfirmed, openStatsDrilldown } = filtering;
  const { closeSettings, dialogCloseSignal, navigateSettings, openTrash } = places;
  const { finishTagApply, prepareBatchTag, prepareMemoTag } = bulk;
  const { loadStorageReport, purgeFromStorage, trashFromStorage } = storage;
  const { finishLogout, handleLogout } = auth;
  const { handleRemoveTag, handleRenameTagConfirmed, renameProgress, tagPathInUse } = tagging;
  const { handleExport, handleImportConfirmed, handleImportFile, importFileRef, importProgress, stopImport } = backup;

  return (
    <>
    {lightbox ? <Lightbox items={lightbox.items} index={lightbox.index} onClose={() => setLightbox(null)} closeSignal={layerCloseSignal} /> : null}
    {shareMemo ? (
      <LazyDialog onFail={lazyDialogFailed}>
        <ShareDialog memo={shareMemo} onToast={showToast} onClose={() => setShareMemo(null)} closeSignal={dialogCloseSignal} />
      </LazyDialog>
    ) : null}
    {statsOpen ? (
      <LazyDialog onFail={lazyDialogFailed}>
        <StatsModal
          memos={activeMemos}
          uniqueTagCount={uniqueTagCount}
          onClose={() => setStatsOpen(false)}
          onDrilldown={openStatsDrilldown}
          closeSignal={layerCloseSignal}
        />
      </LazyDialog>
    ) : null}
    {settings ? (
      <LazyDialog onFail={lazyDialogFailed}>
        <SettingsDialog
          place={settings}
          onNavigate={navigateSettings}
          onClose={closeSettings}
          closeSignal={layerCloseSignal}
          general={{
            theme,
            onSetTheme: setTheme,
            onExportData: () => {
              closeSettings();
              void handleExport();
            },
            onImportData: () => {
              closeSettings();
              importFileRef.current?.click();
            }
          }}
          review={{
            settings: reviewSettings,
            memos: activeMemos,
            knownTags,
            onSave: handleSaveReviewSettings,
            hiddenCount: reviewHiddenCount,
            onRestoreHidden: () => unhideFromReview(reviewHidden)
          }}
          semantic={{
            onModelReady: () => {
              setModelOnDevice(true);
              if (!enableSemanticWhenReady) return;
              setEnableSemanticWhenReady(false);
              setSemanticOn(true);
            },
            onModelCleared: () => {
              setModelOnDevice(false);
              setEnableSemanticWhenReady(false);
              setSemanticOn(false);
            },
            onSemanticRetry: semantic.retry,
            onSemanticReindex: semantic.rebuild,
            semanticStatus: semantic.status,
            semanticLive: semantic.live,
            semanticError: semantic.error,
            semanticIndexedMemos: semantic.indexedMemos,
            semanticRebuilding: semantic.rebuilding,
            semanticQuery: view === "memos" ? feedQuery : "",
            attend: modelSettingsAttend
          }}
          security={{
            onPasscodeChanged: () => {
              closeSettings();
              showToast(tr("Updated your passcode. Other devices will ask for the new one.", "已更新密码，其他设备需要输入新密码"));
            },
            onRecoveryRenewed: () => showToast(tr("The new recovery code is in use. The old one no longer works.", "新的恢复码已启用，旧的已失效")),
            onAuthLost: dropToLogin
          }}
          access={{ memos, knownTags, loadingMemos: bootstrapLoad !== null, onAuthLost: dropToLogin }}
          storage={{
            memos,
            loadReport: loadStorageReport,
            onOpenMemo: (id) => {
              closeSettings();
              revealMemo(id, undefined, true);
            },
            onOpenTrash: () => {
              closeSettings();
              openTrash();
            },
            onPurge: purgeFromStorage,
            vectors: semanticVectors,
            semanticStatus: semanticOn ? semantic.status : "off",
            onTrashMemo: trashFromStorage
          }}
        />
      </LazyDialog>
    ) : null}
    {bulkTagOpen ? (
      <BulkTagDialog
        selectedCount={visibleSelectedCount}
        knownTags={knownTags}
        recommendedTags={recommendedTags}
        progress={batchProgress}
        onApply={prepareBatchTag}
        onDismiss={() => {
          pendingBatchTagRef.current = null;
          setBulkTagOpen(false);
        }}
        onApplied={finishTagApply}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {tagMemo ? (
      <BulkTagDialog
        scope="memo"
        selectedCount={1}
        knownTags={knownTags}
        recommendedTags={recommendedTags}
        ownedTags={tagsOf(tagMemo)}
        onApply={prepareMemoTag}
        onDismiss={() => {
          pendingBatchTagRef.current = null;
          setTagMemoId(null);
        }}
        onApplied={finishTagApply}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    <input
      ref={importFileRef}
      type="file"
      accept="application/json,.json"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void handleImportFile(file);
      }}
    />
    {importTarget ? (
      <ConfirmDialog
        title={tr("Import this backup?", "导入这份备份？")}
        body={tr(
          `It contains ${count(importTarget.memoCount, "memo")} and ${importTarget.imageCount} image${importTarget.imageCount === 1 ? "" : "s"}. Memos that already exist are skipped; nothing is overwritten.`,
          `备份包含 ${count(importTarget.memoCount, "memo")}、${importTarget.imageCount} 张图片。已存在的笔记会自动跳过，不会覆盖任何内容。`
        )}
        confirmLabel={tr("Import", "导入")}
        busyLabel={tr("Importing…", "导入中…")}
        busy={dialogBusy}
        tone="accent"
        progress={
          importProgress
            ? {
                value: importProgress.done,
                max: importTarget.memoCount,
                text: tr(
                  `${formatNumber(importProgress.done)} of ${count(importTarget.memoCount, "memo")}`,
                  `${formatNumber(importProgress.done)} / ${count(importTarget.memoCount, "memo")}`
                )
              }
            : undefined
        }
        onStop={importProgress && !importProgress.stopping ? stopImport : undefined}
        stopping={importProgress?.stopping}
        onCancel={() => {
          if (!dialogBusy) setImportTarget(null);
        }}
        onConfirm={handleImportConfirmed}
        onDone={() => setImportTarget(null)}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {revealTag ? (
      <ConfirmDialog
        title={tr("Show these memos to AI?", "要让 AI 看到这些笔记吗？")}
        body={tr(
          `#${revealTag.path} keeps its memos hidden from ${revealTag.keys}. Without the tag, that AI access can read them if its other rules allow.`,
          `“${revealTag.keys}”现在看不到带 #${revealTag.path} 的笔记。移除标签后，只要符合其他规则，它就能读到这些笔记。`
        )}
        confirmLabel={tr("Remove tag", "移除标签")}
        busyLabel={tr("Removing…", "移除中…")}
        busy={dialogBusy}
        onCancel={() => {
          if (!dialogBusy) setRevealTag(null);
        }}
        onConfirm={async () => {
          setDialogBusy(true);
          try {
            return await handleRemoveTag(revealTag.path, true);
          } finally {
            setDialogBusy(false);
          }
        }}
        onDone={() => setRevealTag(null)}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {renameTagTarget ? (
      <PromptDialog
        title={tr(`Rename tag #${renameTagTarget}`, `重命名标签 #${renameTagTarget}`)}
        body={tr(
          "This tag and all its child tags will be updated in every memo, including memos in Trash.",
          "所有笔记（含回收站）里的这个标签及其子标签都会同步更新。"
        )}
        initialValue={renameTagTarget}
        placeholder={tr("New name; use / for levels", "新名称，可用 / 分层")}
        confirmLabel={tr("Rename", "重命名")}
        busyLabel={
          renameProgress === null
            ? tr("Renaming…", "重命名中…")
            : tr(`Renaming… ${formatNumber(Math.floor(renameProgress * 100))}%`, `重命名中… ${formatNumber(Math.floor(renameProgress * 100))}%`)
        }
        busyReserve={tr(`Renaming… ${formatNumber(100)}%`, `重命名中… ${formatNumber(100)}%`)}
        busy={dialogBusy}
        validate={(value) => {
          if (value === renameTagTarget) return tr("The new name is unchanged", "新旧名称相同");
          if (renameTagTarget && tagRenamePathsOverlap(renameTagTarget, value)) {
            return tr("Choose a path outside this tag’s own parent/child tree", "请选择该标签上下级路径之外的位置");
          }
          if (!isValidTagPath(value)) return tr("Use letters, numbers, -, _, or ·, with / between levels", "可用中英文、数字、-、_、·，用 / 分层");
          return null;
        }}
        hint={(value) =>
          tagPathInUse(value)
            ? {
                text: tr(`#${value} already exists. Merging the two tags can’t be undone.`, `#${value} 已存在，两个标签将合并，且无法撤销。`),
                strong: true,
                confirmLabel: tr("Merge", "合并"),
                busyLabel:
                  renameProgress === null
                    ? tr("Merging…", "合并中…")
                    : tr(`Merging… ${formatNumber(Math.floor(renameProgress * 100))}%`, `合并中… ${formatNumber(Math.floor(renameProgress * 100))}%`),
                busyReserve: tr(`Merging… ${formatNumber(100)}%`, `合并中… ${formatNumber(100)}%`)
              }
            : null
        }
        onCancel={() => {
          if (!dialogBusy) setRenameTagTarget(null);
        }}
        onConfirm={handleRenameTagConfirmed}
        onDone={() => setRenameTagTarget(null)}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {savingFilter ? (
      <PromptDialog
        title={tr("Save current filters", "保存当前筛选")}
        body={tr(
          "Keeps this combination of search, tag, date and filters one tap away.",
          "把当前的搜索词、标签、日期与筛选组合保存下来，之后一键套用。"
        )}
        initialValue=""
        placeholder={tr("Filter name", "筛选名称")}
        confirmLabel={tr("Save", "保存")}
        validate={(value) => {
          if (value.length > 40) return tr("Use a shorter name (40 characters max)", "名称最长 40 个字符");
          if (savedFilters.length >= SAVED_FILTERS_LIMIT && !savedFilters.some((item) => item.name === value)) {
            return tr(`You can keep up to ${SAVED_FILTERS_LIMIT} saved filters`, `最多保存 ${SAVED_FILTERS_LIMIT} 个筛选`);
          }
          return null;
        }}
        hint={(value) =>
          savedFilters.some((item) => item.name === value)
            ? tr("A filter with this name exists and will be replaced.", "同名筛选已存在，保存后将覆盖")
            : null
        }
        onCancel={() => setSavingFilter(false)}
        onConfirm={handleSaveFilterConfirmed}
        onDone={() => setSavingFilter(false)}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {relatedMemo ? (
      <RelatedMemosDialog
        source={relatedMemo}
        vectors={semanticVectors}
        status={semanticOn ? semantic.status : "off"}
        memos={syncState.memos}
        onOpenMemo={(id) => {
          setRelatedMemoId(null);
          revealMemo(id, undefined, true);
        }}
        onOpenSettings={() => {
          setRelatedMemoId(null);
          setSettings({ section: "semantic" });
        }}
        onClose={() => setRelatedMemoId(null)}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    {shortcutsOpen ? <ShortcutsSheet onClose={() => setShortcutsOpen(false)} closeSignal={dialogCloseSignal} /> : null}
    {confirmLogout ? (
      <ConfirmDialog
        title={tr("Log out of this device?", "退出这台设备的登录？")}
        body={tr(
          "Your memos stay on the server. This device forgets its offline copy, search index, recent searches, saved filters, sidebar layout and what Daily review remembers. Theme, language and the downloaded semantic search model stay.",
          "笔记仍保存在服务器上。这台设备会清除离线副本、搜索索引、最近搜索、已保存的筛选、侧栏布局和每日回顾的设置与记录；主题、语言和已下载的语义搜索模型会保留。"
        )}
        // Unsent memos live only in this tab's memory (lib/outbox), and the
        // logout discards them with the drafts: said before, not after.
        note={
          unsent.length > 0
            ? tr(`${count(unsent.length, "memo")} not sent yet will be discarded.`, `还有 ${count(unsent.length, "memo")}没发出去，退出后会丢掉。`)
            : undefined
        }
        confirmLabel={tr("Log out", "退出登录")}
        busyLabel={tr("Logging out…", "正在退出…")}
        busy={loggingOut}
        onCancel={() => {
          if (!loggingOut) setConfirmLogout(false);
        }}
        onConfirm={handleLogout}
        onDone={finishLogout}
        closeSignal={dialogCloseSignal}
      />
    ) : null}
    </>
  );
}
