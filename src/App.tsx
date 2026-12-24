import {
  ArrowDownUp, Brain, Calendar, CalendarRange, ChartNoAxesColumn, Check, ChevronDown, ChevronRight, Home, ListChecks, Loader2,
  Menu as MenuIcon, NotebookPen, RotateCcw, Search, SlidersHorizontal, Tags, Trash2, X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { UpgradeScreen } from "./components/UpgradeScreen";
import { BulkTagDialog } from "./components/BulkTagDialog";
import { ComposeFab } from "./components/ComposeFab";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Crumbs } from "./components/Crumbs";
import { ReviewBanner, ReviewFinish } from "./components/DailyReview";
import { Editor, type ComposerControl } from "./components/Editor";
import { FilterChip } from "./components/FilterChip";
import { Lightbox } from "./components/Lightbox";
import { LiveIcon } from "./components/LiveIcon";
import { LoginScreen } from "./components/LoginScreen";
import { SelectRingStagger } from "./components/MemoCard";
import { Menu } from "./components/Menu";
import { PromptDialog } from "./components/PromptDialog";
import { RelatedMemosDialog } from "./components/RelatedMemosDialog";
import { RollingText } from "./components/RollingText";
import { FeedEnd } from "./components/FeedEnd";
import { FeedFoot } from "./components/FeedFoot";
import { ScrollTopButton } from "./components/ScrollTopButton";
import { FACET_ROWS, SearchFilter, type FilterOpenTarget } from "./components/SearchFilter";
import { ShortcutsSheet } from "./components/ShortcutsSheet";
import { Sidebar } from "./components/Sidebar";
import { SwapText } from "./components/SwapText";
import { SyncNotice } from "./components/SyncNotice";
import { useTip } from "./components/Tip";
import { bindAnchored, isTruncated } from "./components/truncationTip";
import { useLatest } from "./hooks/useLatest";
import { useTopbarVeil } from "./hooks/useTopbarVeil";
import { useOutbox } from "./hooks/useOutbox";
import {
AuthRequiredError,
ApiError,lastAuthLossWasRevocation
} from "./lib/api";
import { forgetCacheKey, invalidateSnapshot } from "./lib/cache";
import { dateFormat, formatDayLabel } from "./lib/dates";
import { forgetFolds } from "./lib/foldMemory";
import { useI18n } from "./lib/i18n";
import { announce, mountLiveRegions } from "./lib/liveAnnouncer";
import { clearLocalDeviceData } from "./lib/logoutCleanup";
import { unsentMemos } from "./lib/outbox";
import {
DEFAULT_REVIEW_SETTINGS
} from "./lib/review";
import { NO_REVIEW_SEEN, reviewBreakdown, reviewPickOf } from "./lib/review";
import {
SAVED_FILTERS_LIMIT
} from "./lib/savedFilters";
import {
EMPTY_FILTERS
} from "./lib/search";
import { revealComposer } from "./lib/shortcuts";
import { useSnapshotWriterLease } from "./lib/snapshotWriter";
import { applySyncDelta, createSyncState, tagsOfState, type PurgedMemo } from "./lib/syncState";
import { isValidTagPath, tagMatches, tagRenamePathsOverlap, tagsOf } from "./lib/tags";
import type { Memo, SortKey, TagMeta } from "./lib/types";
import { useSync } from "./lib/useSync";
import { connectNotebook } from "./lib/notebook";
import { forgetAccessKeys } from "./lib/accessKeys";
import { lockVault } from "./lib/vault";
import { DEMO_MODE } from "./lib/demo";
import { TOAST_LIMIT } from "./app/toasts";
import { ToastStack } from "./components/ToastStack";
import { BATCH_TRASH_CONFIRM_AT, EMPTY_TAGS, SMALL_FEED } from "./app/model";
import { type FeedHandlers, FeedItem, FeedLead } from "./components/FeedItem";
import { LazyDialog, prefetchLazyDialogs, SettingsDialog, ShareDialog, StatsModal } from "./components/lazyDialogs";
import { useStableHandlers } from "./hooks/useStableHandlers";
import type { Notebook } from "./app/notebook";
import { useSession } from "./app/useSession";
import { useRecords } from "./app/useRecords";
import { useLens } from "./app/useLens";
import { useReviewState } from "./app/useReviewState";
import { useDialogs } from "./app/useDialogs";
import { useSelectionState } from "./app/useSelectionState";
import { useToasts } from "./app/useToasts";
import { useDrawer } from "./app/useDrawer";
import { useBootstrapLoad } from "./app/useBootstrapLoad";
import { useBoot } from "./app/useBoot";
import { useMemoEditing } from "./app/useMemoEditing";
import { useMemoActions } from "./app/useMemoActions";
import { useNotebookViews } from "./app/useNotebookViews";
import { useSearchScope } from "./app/useSearchScope";
import { useSemanticState } from "./app/useSemanticState";
import { useFeed } from "./app/useFeed";
import { useTaskFlips } from "./app/useTaskFlips";
import { useSelection } from "./app/useSelection";
import { useConfirmArming } from "./app/useConfirmArming";
import { useReveal } from "./app/useReveal";
import { useFeedFilters } from "./app/useFeedFilters";
import { useAuth } from "./app/useAuth";
import { useCreate } from "./app/useCreate";
import { useBulkActions } from "./app/useBulkActions";
import { useTagActions } from "./app/useTagActions";
import { useBackup } from "./app/useBackup";
import { useJump } from "./app/useJump";
import { useDevicePrefs } from "./app/useDevicePrefs";
import { useFeedMotion } from "./app/useFeedMotion";
import { useSnapshotSaver } from "./app/useSnapshotSaver";
import { useDialogSubjects } from "./app/useDialogSubjects";
import { useReviewing } from "./app/useReviewing";
import { useNavigation } from "./app/useNavigation";
import { useFilterChips } from "./app/useFilterChips";
import { useHistoryPlaces } from "./app/useHistoryPlaces";
import { useSearchText } from "./app/useSearchText";
import { useStorageActions } from "./app/useStorageActions";
import { useSelectionUpkeep } from "./app/useSelectionUpkeep";
import { useFocusFloor } from "./app/useFocusFloor";

export default function App() {
  const { count, errorMessage, formatNumber, language, locale, tr } = useI18n();
  const tip = useTip();
  // Live regions stand in the document before anything is said into them.
  useEffect(() => mountLiveRegions(), []);
  const sortOptions: { key: SortKey; label: string }[] = useMemo(
    () => [
      { key: "created-desc", label: tr("Created · Newest first", "创建时间 · 从新到旧") },
      { key: "created-asc", label: tr("Created · Oldest first", "创建时间 · 从旧到新") },
      { key: "updated-desc", label: tr("Edited · Newest first", "编辑时间 · 从新到旧") },
      { key: "updated-asc", label: tr("Edited · Oldest first", "编辑时间 · 从旧到新") }
    ],
    [tr]
  );
  const records = useRecords();
  const {
    syncState, bootstrapJobRef, skipSnapshotSaveForRef, stopBootstrapLoad, setSyncState, setSnapshotCursor, setSnapshotSyncEpoch,
    syncStateRef, bootstrapLoad, memos, loadedMemoCount
  } = records;
  const pinnedTags = useMemo(
    () => new Map([...syncState.tags.values()].filter((tag) => tag.pinnedAt).map((tag) => [tag.path, tag.pinnedAt as string])),
    [syncState.tags]
  );
  const review = useReviewState({ records });
  const { setReviewSettings, setReviewDay, setReviewSeen, setReviewHidden, reviewDay, reviewSettings, reviewHidden } = review;
  // Unsent text survives a lost session within this page: the live editors
  // report into these refs, a drop to the gate holds a copy, and the next
  // sign-in seeds the remounted editors with it. Memory only, by design —
  // never written to Web Storage, IndexedDB or the server.
  const composerDraftRef = useRef("");
  const [composerSeed, setComposerSeed] = useState("");

  // Sends that landed as cards before the server had them: the queue
  // (lib/outboxQueue) delivers them one at a time in the order they were
  // sent, retries them and lets them be taken back or discarded. Memory
  // only, like the drafts above: a logout discards it, a lost session keeps
  // it for the next sign-in. `outbox` is what renders; App hands the queue
  // its callbacks further down (sendQueue.connect).
  const { outbox, queue: sendQueue } = useOutbox(TOAST_LIMIT);
  const composerControlRef = useRef<ComposerControl | null>(null);
  const [composerOccupied, setComposerOccupied] = useState(false);
  const selection = useSelectionState();
  const { setSelectMode, setSelected, setBatchBusy, pendingBatchTagRef, selected, selectMode, batchBusy, batchProgress } = selection;
  // The unlock reveal while it plays: where it opens from (the passcode
  // pad's centre, in viewport pixels).
  const [reveal, setReveal] = useState<{ x: number; y: number } | null>(null);
  const dialogs = useDialogs();
  const {
    emptyTrashBusyRef, confirmBatchDeleteRef, setConfirmBatchDelete, setBulkTagOpen, setTagMemoId, setRelatedMemoId, setRenameTagTarget,
    setRevealTag, setDialogBusy, setConfirmEmptyTrash, setImportTarget, setLightbox, setShareMemo, setStatsOpen, setSettings,
    setModelSettingsAttend, setEnableSemanticWhenReady, setShortcutsOpen, setJumpOpen, changingPasscode, settings, bulkTagOpen, shareMemo,
    importTarget, renameTagTarget, revealTag, shortcutsOpen, statsOpen, lightbox, confirmEmptyTrash, confirmBatchDelete, layerCloseSignal,
    enableSemanticWhenReady, modelSettingsAttend, dialogBusy
  } = dialogs;
  const lens = useLens();
  const {
    navStoreRef, navBootedRef, currentNavIdRef, pendingPlaceRef, rootPlaceRef, setActiveTag, setActiveDay, setQuery, setSearchComposition,
    searchComposingRef, setTrashQuery, setTrashComposition, trashComposingRef, setSearchOpen, setFilters, setStatsDrilldown,
    setSavingFilter, setView, setSavedFilters, setRecentSearches, sortKey, savedFilters, activeTag, query, statsDrilldown, filters,
    activeDay, semanticOn, view, setSemanticOn, trashQuery, savingFilter, setSortKey, searchOpen
  } = lens;
  // The panel a lens chip reopens; bumping the counter opens it, at the
  // control the chip stands for (the calendar, or its facet's row).
  const [filterOpenRequest, setFilterOpenRequest] = useState(0);
  const [filterOpenTarget, setFilterOpenTarget] = useState<FilterOpenTarget>("range");
  // A layer (drawer, Stats, lightbox) stands on a history entry of its own
  // while it is up — see the layer effect beside the popstate handler.
  const layerEntryRef = useRef(false);
  const layerSkipPopsRef = useRef(0);
  const layerBackTimerRef = useRef(0);
  const session = useSession();
  const {
    phase, authToastRef, setConfirmLogout, sessionEpochRef, setPhase, loggingOut, confirmLogout, gateMode, bootError, needsSetup,
    setupAllowed, upgradePasscode
  } = session;
  const searchRef = useRef<HTMLInputElement>(null);
  const topbarRef = useRef<HTMLDivElement>(null);
  useTopbarVeil(topbarRef, phase === "ready");
  const errorMessageRef = useLatest(errorMessage);
  const toaster = useToasts({ session });
  const { clearToasts, showToast, dismissToast, toasts, holdToasts } = toaster;

  const resetSessionUi = useCallback(() => {
    clearToasts();
    forgetAccessKeys();
    // Lens history is notebook-derived (tag paths, search words): it goes
    // with the session, and the entry on screen forgets its id. Older
    // same-document entries can't be removed; they stay inert (the login
    // screen doesn't listen) and resolve to All memos after the next login.
    navStoreRef.current?.clear();
    navBootedRef.current = false;
    currentNavIdRef.current = null;
    pendingPlaceRef.current = null;
    rootPlaceRef.current = null;
    try {
      window.history.replaceState(null, "");
    } catch {
      // History may be unavailable; the store is already empty.
    }
    window.clearTimeout(drawerCloseTimerRef.current);
    window.cancelAnimationFrame(drawerCallbackFrameRef.current);
    drawerAfterCloseRef.current = [];
    emptyTrashBusyRef.current = false;
    importAbortRef.current?.abort();
    exportRef.current?.controller.abort();
    confirmBatchDeleteRef.current = false;
    editingBaseSeqRef.current = null;
    resumedBaseRef.current = null;
    releaseDiscardedEdit();
    skipSnapshotSaveForRef.current = null;
    stopBootstrapLoad();

    setSyncState(createSyncState());
    setSnapshotCursor(0);
    setSnapshotSyncEpoch("");
    setActiveTag(null);
    setActiveDay(null);
    setQuery("");
    setSearchComposition(null);
    searchComposingRef.current = false;
    setTrashQuery("");
    setTrashComposition(null);
    trashComposingRef.current = false;
    setSearchOpen(false);
    setFilters(EMPTY_FILTERS);
    setStatsDrilldown(null);
    setSavingFilter(false);
    setView("memos");
    setEditingId(null);
    setEditConflictId(null);
    setReopenedDraft(null);
    setSavingEdit(false);
    setPendingTaskFlips(new Map());
    taskFlipQueueRef.current.clear();
    setOptimisticMemos(new Map());
    memoActionTokensRef.current.clear();
    setSelectMode(false);
    setSelected(new Set());
    setConfirmBatchDelete(false);
    setBatchBusy(false);
    setBulkTagOpen(false);
    setTagMemoId(null);
    setRelatedMemoId(null);
    pendingBatchTagRef.current = null;
    setRenameTagTarget(null);
    setRevealTag(null);
    setDialogBusy(false);
    setConfirmEmptyTrash(false);
    setImportTarget(null);
    setImportProgress(null);
    setLightbox(null);
    setShareMemo(null);
    setStatsOpen(false);
    setSettings(null);
    setModelSettingsAttend(0);
    setEnableSemanticWhenReady(false);
    setConfirmLogout(false);
    setDrawerOpen(false);
    setDrawerClosing(false);
    setFilterOpenRequest(0);
    setReveal(null);
    setShortcutsOpen(false);
    setJumpOpen(false);
  }, [clearToasts, stopBootstrapLoad]);

  /** Mirror clearLocalDeviceData in memory: theme, language and sort stay. */
  const resetLocalWorkspaceState = useCallback(() => {
    setSavedFilters([]);
    setReviewSettings(DEFAULT_REVIEW_SETTINGS);
    setReviewDay(null);
    setReviewSeen(NO_REVIEW_SEEN);
    setReviewHidden([]);
    setRecentSearches([]);
  }, []);

  /** Forget held or seeded drafts, and the unsent memos: the owner chose to leave, not lost the session. */
  const discardHeldDrafts = useCallback(() => {
    heldEditRef.current = null;
    setComposerSeed("");
    setEditSeed(null);
    sendQueue.discardAll();
  }, [sendQueue]);
  const drawer = useDrawer({ session });
  const {
    drawerCloseTimerRef, drawerCallbackFrameRef, drawerAfterCloseRef, setDrawerOpen, setDrawerClosing, drawerOpen, closeDrawer,
    drawerClosing, drawerRef, drawerBackdropRef
  } = drawer;
  const prefs = useDevicePrefs({ session, lens, review });
  const { theme, setTheme } = prefs;

  const applySyncChanges = useCallback((changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => {
    setSyncState((current) => applySyncDelta(current, { memos: changed, purged, tags }));
    // A purged memo never comes back, so its unfolded state goes with it.
    if (purged.length > 0) forgetFolds(purged.map((memo) => memo.id));
    if (cursor !== undefined) setSnapshotCursor((current) => Math.max(current, cursor));
  }, []);
  const motion = useFeedMotion({ applySyncChanges });
  const { applyRemoteChanges, moveFeed, attachFeedGhosts } = motion;

  /**
   * The session ended under the owner. Plain expiry behaves like a cold start
   * behind a gate: only the snapshot key is forgotten, so the sealed snapshot,
   * semantic index, model and preferences wait for the next sign-in. Only a
   * revocation (passcode changed elsewhere) clears the device like a logout.
   * Either way the unsent composer text and an open edit are held in memory
   * and come back after sign-in.
   */
  const dropToLogin = useCallback(
    (revoked?: boolean) => {
      const wipe = revoked ?? lastAuthLossWasRevocation();
      sessionEpochRef.current += 1;
      const editing = editingIdRef.current;
      const editDraft = editDraftRef.current;
      heldEditRef.current =
        editing && editDraft?.memoId === editing ? { memoId: editing, content: editDraft.content, baseSeq: editingBaseSeqRef.current } : null;
      setComposerSeed(composerDraftRef.current);
      setEditSeed(null);
      if (wipe) {
        void clearLocalDeviceData();
        sendQueue.rehold();
      } else {
        forgetCacheKey();
        lockVault();
      }
      resetLocalWorkspaceState();
      resetSessionUi();
      setPhase("login");
      authToastRef.current = showToast(
        wipe
          ? tr("Your passcode changed. Enter the new one to continue.", "密码已更改，请输入新密码继续")
          : tr("Your session has expired. Enter your passcode again.", "登录已过期，请重新输入密码"),
        "error"
      );
    },
    [resetLocalWorkspaceState, resetSessionUi, sendQueue, showToast, tr]
  );

  const handlePeerLogout = useCallback(() => {
    sessionEpochRef.current += 1;
    void clearLocalDeviceData();
    discardHeldDrafts();
    resetSessionUi();
    resetLocalWorkspaceState();
    setPhase("login");
    authToastRef.current = showToast(tr("Another tab logged out. Enter your passcode again.", "另一个标签页已退出，请重新输入密码"), "error");
  }, [discardHeldDrafts, resetLocalWorkspaceState, resetSessionUi, showToast, tr]);

  // Hand held drafts back once the notebook is on screen again: the composer
  // already mounted with its seed; an open edit resumes on its memo with its
  // original base, so a change made elsewhere meanwhile still shows the
  // conflict notice instead of being overwritten silently.
  useEffect(() => {
    if (phase !== "ready") return;
    setComposerSeed("");
    const held = heldEditRef.current;
    heldEditRef.current = null;
    if (!held) return;
    resumedBaseRef.current = { memoId: held.memoId, baseSeq: held.baseSeq };
    setEditSeed({ memoId: held.memoId, content: held.content });
    setEditingId(held.memoId);
  }, [phase]);

  const handleServerReset = useCallback(() => {
    sessionEpochRef.current += 1;
    void invalidateSnapshot().finally(() => window.location.reload());
  }, []);

  const { setCursor, setSyncEpoch, runSync, refreshForWrite, notifyPeers, notifyLogout, status: syncStatus, retryNow: retrySync } = useSync({
    // Changing the passcode rotates session_generation and the cookie. Abort
    // old-cookie heartbeats during that window so a legitimate success cannot
    // be followed by a stale 401 that drops every tab back to the gate.
    // Logout aborts them too: a sync answered after the logout response could
    // otherwise carry a renewed session cookie back into this browser.
    enabled: phase === "ready" && !changingPasscode && !loggingOut,
    applyChanges: applyRemoteChanges,
    onAuthLost: dropToLogin,
    onPeerLogout: handlePeerLogout,
    onServerReset: handleServerReset
  });

  // The server can't read a memo, so what needs the text (a tag rename) is
  // done by the API layer on the notebook as it stands here.
  useEffect(() => {
    connectNotebook({
      memo: (id) => syncStateRef.current.memos.get(id),
      memos: () => syncStateRef.current.memos.values(),
      tags: () => tagsOfState(syncStateRef.current),
      complete: () => bootstrapJobRef.current === null,
      pending: () => unsentMemos(sendQueue.entries, syncStateRef.current.memos),
      refresh: async () => {
        const epoch = sessionEpochRef.current;
        const snapshot = await refreshForWrite();
        if (!snapshot || epoch !== sessionEpochRef.current) throw new ApiError("TAG_SYNC_FAILED", 409, "Could not refresh the notebook.");
        return snapshot;
      }
    });
    return () => connectNotebook(null);
  }, [refreshForWrite, sendQueue]);

  // The link to the server, said in words when it matters (rendered above
  // the composer) and spoken once each time it changes.
  const syncNotice =
    phase !== "ready" || (syncStatus.online && !syncStatus.degraded)
      ? null
      : syncStatus.online
        ? tr("Can’t reach the server · showing your last synced memos", "无法连接服务器 · 显示上次同步的笔记")
        : tr("Offline · showing your last synced memos", "离线 · 显示上次同步的笔记");
  useEffect(() => {
    if (syncNotice) announce(syncNotice);
  }, [syncNotice]);
  const coldLoad = useBootstrapLoad({ session, records, dialogs, dropToLogin, handleServerReset });
  const { retryBootstrap } = coldLoad;

  // One tab persists the snapshot (see useSnapshotWriterLease); a cold start
  // joins only once its working set is whole.
  const snapshotWriter = useSnapshotWriterLease(phase === "ready" && !bootstrapLoad);
  useSnapshotSaver({ session, records, snapshotWriter });
  const boot = useBoot({
    session, records, lens, review, coldLoad, setReveal, errorMessageRef, resetLocalWorkspaceState, setCursor, setSyncEpoch, syncStatus,
    snapshotWriter
  });
  const { bootStill, bootRetrying, bootFailures, bootRetryButtonRef, bootRefocusRef, retryBoot, markCarried } = boot;

  /** Session-expiry aware wrapper: any 401 mid-use drops back to the gate. */
  const guard = useCallback(
    async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
      const epoch = sessionEpochRef.current;
      try {
        const result = await action();
        return epoch === sessionEpochRef.current ? result : undefined;
      } catch (cause) {
        if (epoch !== sessionEpochRef.current) return undefined;
        if (cause instanceof AuthRequiredError) {
          dropToLogin();
          return undefined;
        }
        throw cause;
      }
    },
    [dropToLogin]
  );
  // What every action on memos goes through.
  const notebook: Notebook = { syncStateRef, applySyncChanges, runSync, notifyPeers, guard, moveFeed, showToast };
  const editing = useMemoEditing({ records, notebook, lens, selection });
  const {
    editingBaseSeqRef, resumedBaseRef, releaseDiscardedEdit, setEditingId, setEditConflictId, setReopenedDraft, setSavingEdit, heldEditRef,
    setEditSeed, editingIdRef, editDraftRef, editingId, handleStartEdit, handleCancelEdit, handleSaveEdit, acceptEditConflict,
    openEditHandleRef, savingEdit, editConflictId, reopenedDraft, editSeed
  } = editing;
  const memoActions = useMemoActions({ notebook, editing });
  const { setOptimisticMemos, memoActionTokensRef, optimisticMemos, handleRestore, handleTrash, handleTogglePin, handleCopy, handlePurge } = memoActions;
  const views = useNotebookViews({ records, memoActions, pinnedTags, outbox, syncStatus });
  const {
    confirmedActiveMemos, unsent, activeMemos, trashedMemos, sendStates, knownTags, tagTree, tagTipRef, tagCounts, minDay, uniqueTagCount,
    byDay, suggestTags
  } = views;

  useEffect(() => {
    // A tag's memos may simply not have loaded yet during a cold start.
    if (!activeTag || bootstrapLoad) return;
    const holds = (memo: Memo) => tagsOf(memo).some((tag) => tagMatches(tag, activeTag));
    // (A tag only an unsent memo carries yet still exists.)
    const stillExists = confirmedActiveMemos.some(holds) || unsent.some(holds);
    if (!stillExists) setActiveTag(null);
  }, [activeTag, confirmedActiveMemos, unsent, bootstrapLoad]);
  const scope = useSearchScope({ lens, editing, views });
  const { feedQuery, structuredFiltersOn, trimmedQuery, filtersActive } = scope;
  const semantics = useSemanticState({ session, records, lens, dialogs, toaster, views, scope });
  const {
    semantic, semanticStale, semanticPending, modelBusy, checkModelOnDevice, semanticMonitor, semanticState, modelPhase, semanticBusy,
    setModelOnDevice
  } = semantics;
  const feed = useFeed({ records, lens, review, editing, memoActions, selection, views, scope, semantics });
  const {
    reviewIds, visibleSelected, feedRef, searching, feedMemos, keywordHitIds, hasMoreFeed, renderedFeedMemos, visibleFeedIds, pinnedRun,
    semanticOnlyIds, firstRelatedId, feedSentinelRef
  } = feed;
  const tasks = useTaskFlips({ records, notebook, editing, feed, sendQueue });
  const { setPendingTaskFlips, taskFlipQueueRef, handleToggleTask, pendingTaskFlips } = tasks;
  const subjects = useDialogSubjects({ records, notebook, dialogs, semantics, feed });
  const { tagMemo, relatedMemo, semanticVectors, recommendedTags } = subjects;
  const reviewing = useReviewing({ session, records, lens, review, dialogs, notebook, views, feed });
  const {
    hideFromReview, reviewNavMark, reviewSeenCount, reviewDealtToday, reviewSeenIds, handleSaveReviewSettings, reviewHiddenCount,
    unhideFromReview
  } = reviewing;
  const nav = useNavigation({ lens, editing, selection, dialogs, drawer, notebook, motion, scope, semantics, feed });
  const { showAll, changeFeed, navLensRef, pickTag, pickDay, typeQuery } = nav;
  const arming = useConfirmArming({ lens, dialogs, notebook });
  const { setEmptyTrashArm, setBatchDeleteArm, confirmTooSoon, batchDeleteArmedAtRef, emptyTrashArmedAtRef } = arming;
  const selecting = useSelection({ notebook, selection, dialogs, feed, nav, sendQueue });
  const { toggleSelect, enterSelectMode, mutateSelection, exitSelectMode } = selecting;
  const { revealMemo } = useReveal({ notebook, lens, selection, dialogs, feed, nav, sendQueue });

  // A just-created memo the lenses keep can still land past the render
  // window (oldest first, a long feed): no card appears as the editor clears,
  // which reads as a failed send just like a lens hiding it. Checked once the
  // feed has taken the memo in; rendering up to it would mean rendering the
  // whole list, so the toast only says where it went.
  const createdPlacementRef = useRef<string | null>(null);
  useEffect(() => {
    const id = createdPlacementRef.current;
    if (!id) return;
    const index = feedMemos.findIndex((memo) => memo.id === id);
    if (index < 0) return;
    createdPlacementRef.current = null;
    if (!renderedFeedMemos.some((memo) => memo.id === id)) {
      showToast(tr("Sent — it’s further down this list", "已发送，它在列表靠后的位置"));
    }
  }, [feedMemos, renderedFeedMemos, showToast, tr]);
  const filtering = useFeedFilters({ lens, selection, dialogs, notebook, views, scope, nav });
  const {
    clearRefinements, applySavedFilter, clearStatsDrilldown, clearDateRange, toggleFacet, clearSearch, activeSavedId, patchDateRange,
    applyPresetRange, deleteSavedFilter, searchAllMemos, openStatsDrilldown, handleSaveFilterConfirmed
  } = filtering;
  const chips = useFilterChips({ lens, selection });
  const { statsChipLabel, rangeChipLabel, chipDelay, chipKeys } = chips;
  const places = useHistoryPlaces({
    session, notebook, records, lens, review, dialogs, selection, drawer, coldLoad, views, scope, subjects, nav, chips, layerEntryRef,
    layerSkipPopsRef, layerBackTimerRef
  });
  const { openTrash, openReview, dialogCloseSignal, navigateSettings, closeSettings } = places;
  const bulk = useBulkActions({ notebook, records, selection, dialogs, feed, arming });
  const { purgeMany, openMemoTagDialog, selectedMemos, trashMany, restoreMany, handleEmptyTrash, prepareBatchTag, finishTagApply, prepareMemoTag } = bulk;
  const storage = useStorageActions({ notebook, records, dialogs, memoActions, bulk });
  const { loadStorageReport, purgeFromStorage, trashFromStorage } = storage;
  const words = useSearchText({ records, lens, views, scope, semantics, feed, nav, filtering });
  const {
    searchText, searchPlaceholder, searchSyntaxHint, searchAnnouncement, trashText, summaryShown, searchSummary, searchPendingNote,
    trashSummary, summaryLineRef, coldLoadEmpty, searchScopeText, outsideHitCount, searchEmptyTitle, lensEmpty
  } = words;
  const auth = useAuth({ session, toaster, notebook, boot, sendQueue, resetSessionUi, resetLocalWorkspaceState, discardHeldDrafts, dropToLogin, notifyLogout });
  const { handleLogin, handleSetup, handleRecover, handleUpgraded, leaveUpgrade, handleLogout, finishLogout } = auth;
  const { handleCreate } = useCreate({ session, records, notebook, lens, memoActions, dialogs, toaster, motion, coldLoad, feed, editing, storage, sendQueue, composerControlRef, dropToLogin, syncStatus, revealMemo, createdPlacementRef });

  // One stable identity over the latest closures: FeedItem's memoization
  // survives every App re-render.
  const feedHandlers = useStableHandlers<FeedHandlers>({
    startEdit: handleStartEdit,
    cancelEdit: handleCancelEdit,
    saveEdit: handleSaveEdit,
    acceptEditConflict,
    togglePin: (memo) => void handleTogglePin(memo),
    addTag: openMemoTagDialog,
    copy: (memo) => void handleCopy(memo),
    share: setShareMemo,
    trash: (memo) => void handleTrash(memo),
    restore: (memo) => void handleRestore(memo),
    purge: (memo) => void handlePurge(memo),
    pickTag,
    openImage: (items, index) => setLightbox({ items, index }),
    toggleSelect,
    selectFrom: (memo) => enterSelectMode(memo.id),
    toggleTask: handleToggleTask,
    hideFromReview,
    related: (memo) => setRelatedMemoId(memo.id),
    editDraftChange: (memoId, content) => {
      editDraftRef.current = { memoId, content };
    },
    editHandle: (memoId, handle, open) => {
      if (open) openEditHandleRef.current = { memoId, handle };
      else if (openEditHandleRef.current?.handle === handle) openEditHandleRef.current = null;
    },
    notice: (text, action) => showToast(text, "info", action ? { action } : {}),
    takeBack: (memo) => void sendQueue.takeBack(memo.id),
    retrySend: (memo) => sendQueue.resume("reader", memo.id),
    discardUnsent: (memo) => sendQueue.discard(memo.id)
  });

  // The sidebar is memoized too: App re-renders (every keystroke in search)
  // never reach it.
  const sidebarHandlers = useStableHandlers({
    onCloseDrawer: () => closeDrawer(),
    onPinTag: (path: string, pinned: boolean) => void handlePinTag(path, pinned),
    onRenameTag: (path: string) => closeDrawer(() => setRenameTagTarget(path)),
    onRemoveTag: (path: string) => void handleRemoveTag(path),
    // Close the drawer before changeFeed flushes so its layer is already
    // marked leaving: the pick takes over the drawer's history entry instead
    // of pushing a fresh layer entry on top of it.
    onPickTag: (path: string | null) => {
      closeDrawer();
      pickTag(path);
    },
    onPickDay: (key: string | null) => {
      closeDrawer();
      pickDay(key);
    },
    onShowAll: () => {
      closeDrawer();
      showAll();
    },
    onOpenTrash: () => {
      closeDrawer();
      openTrash();
    },
    onOpenReview: () => {
      closeDrawer();
      openReview();
    },
    onOpenSettings: () => closeDrawer(() => setSettings({ section: null })),
    onOpenStats: () => closeDrawer(() => setStatsOpen(true)),
    onLogout: () => closeDrawer(() => setConfirmLogout(true))
  });

  const lazyDialogFailed = useCallback(() => {
    setShareMemo(null);
    setStatsOpen(false);
    setSettings(null);
    showToast(tr("Couldn’t open this panel. Reload the page and try again.", "无法打开此面板，请刷新页面后重试"), "error");
  }, [showToast, tr]);
  useEffect(() => prefetchLazyDialogs(), []);
  useSelectionUpkeep({ lens, selection, dialogs, toaster, notebook, feed, selecting, arming });
  const { armFocusFloor } = useFocusFloor({ nav });
  const tagging = useTagActions({ records, lens, review, dialogs, notebook, views, reviewing, sendQueue });
  const { handlePinTag, handleRemoveTag, renameProgress, tagPathInUse, handleRenameTagConfirmed } = tagging;
  const backup = useBackup({ records, dialogs, toaster, notebook });
  const {
    importAbortRef, exportRef, setImportProgress, handleExport, importFileRef, handleImportFile, importProgress, stopImport,
    handleImportConfirmed
  } = backup;
  const { searchJump, rememberRecent } = useJump({ lens, dialogs, semantics, views, scope, feed, words, nav, filtering, pinnedTags, searchRef });

  // One stack for every phase, at one place in the tree: a toast raised at
  // the gate ("session expired") survives the unlock without remounting and
  // replaying its entrance (it is dismissed once the passcode is in).
  const withToasts = (page: ReactNode) => (
    <>
      {page}
      <ToastStack toasts={toasts} sendStates={sendStates} dismissLabel={tr("Dismiss", "关闭")} regionLabel={tr("Notifications", "通知")} onDismiss={dismissToast} onHold={holdToasts} />
    </>
  );

  if (phase === "checking" || phase === "error") {
    const failed = phase === "error";
    const bootLine = bootStill
      ? tr("Still can’t reach the server. Check your connection and try again.", "仍然无法连接服务器，请检查网络后重试")
      : (bootError ?? tr("Couldn’t load your memos", "加载失败"));
    // One element for the whole start, failed or not: the mark holds still at
    // the centre and a retry runs in place, where a remount used to replay
    // the mark's entrance and blank the line and button for the attempt.
    return withToasts(
      <div className="splash" role={failed ? undefined : "status"} aria-busy={bootRetrying || undefined}>
        <div className="splash-logo">
          <NotebookPen size={26} aria-hidden="true" />
        </div>
        {failed ? (
          <div className="splash-status">
            {/* Keyed by the failure, so one said again arrives again. */}
            <p className="splash-line" role="alert">
              <span key={bootFailures}>{bootLine}</span>
            </p>
            <button
              ref={bootRetryButtonRef}
              type="button"
              className={`ghost-button splash-retry${bootRetrying ? " is-busy" : ""}`}
              onClick={() => {
                bootRefocusRef.current = document.activeElement === bootRetryButtonRef.current;
                retryBoot();
              }}
              disabled={bootRetrying}
            >
              {/* Both labels share one cell, so going busy never resizes it;
                  the busy one shows after the hold (app.css, "busy-swap"). */}
              <span className="busy-swap">
                <span aria-hidden={bootRetrying || undefined}>{tr("Retry", "重试")}</span>
                <span aria-hidden={!bootRetrying || undefined}>
                  <Loader2 size={14} className="spin busy-spinner" aria-hidden="true" />
                  {tr("Retrying…", "正在重试…")}
                </span>
              </span>
            </button>
          </div>
        ) : (
          <div className="splash-status">
            <span className="sr-only">{tr("Opening your notebook…", "正在打开笔记本…")}</span>
            <Loader2 size={20} className="spin splash-spinner" aria-hidden="true" />
          </div>
        )}
      </div>
    );
  }

  if (phase === "login") {
    return withToasts(
      <LoginScreen
        needsSetup={needsSetup}
        setupAllowed={setupAllowed}
        markCarried={markCarried}
        upgrading={gateMode === "migrating"}
        onLogin={handleLogin}
        onSetup={handleSetup}
        onRecover={gateMode === "active" ? handleRecover : undefined}
      />
    );
  }

  if (phase === "upgrade") {
    return withToasts(<UpgradeScreen signedInWith={upgradePasscode} onDone={handleUpgraded} onAuthLost={leaveUpgrade} />);
  }

  const visibleSelectedCount = visibleSelected.size;
  const allVisibleSelected = visibleFeedIds.length > 0 && visibleSelectedCount === visibleFeedIds.length;
  // Select mode is a view's own: memos or Trash, each with its own verbs.
  const selectingTrash = selectMode && view === "trash";
  const selectingFeed = selectMode && (view === "memos" || view === "trash");

  function toggleSelectAll() {
    mutateSelection(() => {
      if (allVisibleSelected) setSelected(new Set());
      else setSelected(new Set(visibleFeedIds));
    });
  }

  // Permanent deletion inside Trash is two-step: the first click arms the
  // pill (it names the count), the second fires. Moving to Trash is undoable
  // from its toast, so an ordinary selection goes in one click; only a sweep
  // past BATCH_TRASH_CONFIRM_AT (a Select all over a big lens) still shows
  // the count first.
  function handleBatchDeleteClick(event?: { detail: number }) {
    if (batchBusy) return;
    if (!confirmBatchDelete && (selectingTrash || visibleSelectedCount > BATCH_TRASH_CONFIRM_AT)) {
      if (visibleSelectedCount > 0) setBatchDeleteArm(true);
      return;
    }
    if (confirmBatchDelete && confirmTooSoon(batchDeleteArmedAtRef.current, event)) return;
    setConfirmBatchDelete(false);
    if (selectingTrash) void purgeMany(selectedMemos(true));
    else void trashMany(selectedMemos(false), true);
  }

  // What "all" means while selecting: the lenses the toolbar replaced. The
  // count says how many; this says of what.
  const selectLens: string[] = [];
  if (selectMode && view === "memos") {
    if (activeTag) selectLens.push(`#${activeTag}`);
    if (activeDay) selectLens.push(formatDayLabel(activeDay, locale));
    if (statsChipLabel) selectLens.push(statsChipLabel);
    if (rangeChipLabel) selectLens.push(rangeChipLabel);
    for (const row of FACET_ROWS) if (filters[row.key]) selectLens.push(tr(row.en, row.zh));
    if (trimmedQuery) selectLens.push(`“${query.trim()}”`);
  }
  const armedDeleteLabel = selectingTrash
    ? tr(`Delete ${count(visibleSelectedCount, "memo")} forever?`, `彻底删除 ${count(visibleSelectedCount, "memo")}？`)
    : tr(`Move ${count(visibleSelectedCount, "memo")} to Trash?`, `将 ${count(visibleSelectedCount, "memo")}移入回收站？`);
  const batchBusyLabel = batchProgress
    ? tr(`Working… ${formatNumber(batchProgress.done)}/${formatNumber(batchProgress.total)}`, `处理中… ${formatNumber(batchProgress.done)}/${formatNumber(batchProgress.total)}`)
    : tr("Working…", "处理中…");

  // A tag chip's count, on hover (a touch has no hover: its tap is the pick).
  // One pair of listeners on the feed rather than one per chip: the rows are
  // memoized and their chips carry nothing but their path (data-tag).
  function showTagTip(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType === "touch") return;
    const chip = event.target instanceof Element ? event.target.closest<HTMLElement>("button.memo-tag[data-tag]") : null;
    if (!chip || chip === tagTipRef.current) return;
    const total = tagCounts.get(chip.dataset.tag ?? "");
    if (total === undefined) return;
    tagTipRef.current = chip;
    tip.show(chip, { text: count(total, "memo") });
  }
  function hideTagTip(event: ReactPointerEvent<HTMLElement>) {
    const chip = tagTipRef.current;
    if (!chip || (event.relatedTarget instanceof Node && chip.contains(event.relatedTarget))) return;
    tagTipRef.current = null;
    tip.hide();
  }

  // The foot of a list that has all arrived, where it can say something a
  // reader can't see from the cards: how much there is, and since when. A
  // search says its count above the results already, and the Daily review's
  // foot is its own view's to set (it renders <FeedFoot> with its line).
  const listWhole = !bootstrapLoad && !hasMoreFeed && feedMemos.length > 0 && view === "memos";
  const onlyTagLens = activeTag !== null && activeDay === null && statsDrilldown === null && !structuredFiltersOn && trimmedQuery === "";
  let feedFoot: ReactNode = null;
  if (listWhole && !filtersActive && minDay) {
    const [year, month, day] = minDay.split("-").map(Number);
    const since = dateFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(new Date(year, month - 1, day));
    const firstDay = minDay;
    feedFoot = (
      <FeedFoot key="all">
        {tr(`${count(feedMemos.length, "memo")} · since `, `${count(feedMemos.length, "memo")} · 始于 `)}
        <button
          type="button"
          className="feed-foot-date"
          aria-label={tr(`${since}, show that day’s memos`, `${since}，查看当天的笔记`)}
          onClick={() => pickDay(firstDay)}
        >
          {since}
        </button>
      </FeedFoot>
    );
  } else if (listWhole && onlyTagLens) {
    feedFoot = (
      <FeedFoot key={`tag:${activeTag}`}>
        {feedMemos.length === 1
          ? tr(`The only memo in #${activeTag}`, `#${activeTag} 下只有这 1 条`)
          : tr(`All ${formatNumber(feedMemos.length)} in #${activeTag}`, `#${activeTag} 下的 ${formatNumber(feedMemos.length)} 条都在这里`)}
      </FeedFoot>
    );
  }

  return withToasts(
    <div className="app-shell">
      {/* Keyboard users skip the sidebar (stats, heatmap, the whole tag
          tree) and land at the top of the feed column: location, search,
          composer. Focus is lent to <main> only for the jump. */}
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          const main = document.getElementById("main-content");
          if (!main) return;
          main.setAttribute("tabindex", "-1");
          main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
          main.focus();
        }}
      >
        {tr("Skip to main content", "跳到主要内容")}
      </a>
      <aside
        ref={drawerRef}
        id="app-sidebar"
        className={`sidebar${drawerOpen ? " is-open" : ""}${drawerClosing ? " is-closing" : ""}`}
        tabIndex={-1}
      >
        <Sidebar
          memos={activeMemos}
          tagTree={tagTree}
          uniqueTagCount={uniqueTagCount}
          countsByDay={byDay}
          activeTag={activeTag}
          activeDay={activeDay}
          filtersActive={filtersActive}
          view={view}
          drawerOpen={drawerOpen}
          trashCount={trashedMemos.length}
          theme={theme}
          pinnedTags={pinnedTags}
          onSetTheme={setTheme}
          reviewMark={reviewNavMark}
          {...sidebarHandlers}
        />
      </aside>
      {drawerOpen ? <div ref={drawerBackdropRef} className={`drawer-backdrop${drawerClosing ? " is-closing" : ""}`} onClick={() => closeDrawer()} /> : null}

      <main id="main-content" className="main-column">
        <div ref={topbarRef} className="topbar">
          <button
            type="button"
            className="icon-button drawer-toggle"
            onClick={() => (drawerOpen ? closeDrawer() : setDrawerOpen(true))}
            aria-label={drawerOpen ? tr("Close sidebar", "关闭侧栏") : tr("Open sidebar", "打开侧栏")}
            aria-controls="app-sidebar"
            aria-expanded={drawerOpen}
          >
            <MenuIcon size={18} aria-hidden="true" />
          </button>
          <div className="breadcrumb">
            {selectMode && (view === "memos" || view === "trash") ? (
              // Multi-select toolbar. The count pill shares the fused
              // pill's motion key, so entering the mode morphs the
              // location label into the live counter; the sibling pills
              // cascade in with the breadcrumb language. Inside Trash the
              // verbs are Restore and Delete forever.
              <div className="select-bar">
                <span className="select-count" aria-live="polite" aria-atomic="true">
                  {language === "zh-CN" ? (
                    <>
                      已选 <RollingText value={visibleSelectedCount} className="select-count-num" /> 条
                    </>
                  ) : (
                    <>
                      <RollingText value={visibleSelectedCount} className="select-count-num" /> selected
                    </>
                  )}
                </span>
                {selectLens.length > 0 ? (
                  <span
                    className="select-lens"
                    // The app's bubble, not a native title, and only while
                    // the ellipsis is actually hiding part of the scope.
                    {...bindAnchored(tip, (anchor) => (isTruncated(anchor) ? { text: selectLens.join(" · ") } : null))}
                  >
                    {tr("in ", "范围：")}
                    {selectLens.join(" · ")}
                  </span>
                ) : null}
                <button
                  type="button"
                  className="select-pill select-all"
                  disabled={feedMemos.length === 0}
                  aria-label={allVisibleSelected ? tr("Clear selection", "清除选择") : tr("Select all memos", "全选笔记")}
                  onClick={toggleSelectAll}
                >
                  <ListChecks size={14} className="select-all-icon" aria-hidden="true" />
                  <span className="select-all-label">
                    <SwapText id={allVisibleSelected ? "clear" : "all"}>
                      {allVisibleSelected ? tr("Clear", "清除") : tr("Select all", "全选")}
                    </SwapText>
                  </span>
                </button>
                {/* A batch in flight locks the verbs with aria-disabled, not
                    disabled: the pill just pressed keeps its focus (a
                    disabled one drops it to <body>), and the handlers guard
                    on batchBusy themselves. */}
                {selectingTrash ? (
                  <button
                    type="button"
                    className="select-pill select-tag select-restore"
                    disabled={visibleSelectedCount === 0}
                    aria-disabled={batchBusy || undefined}
                    aria-label={tr("Restore selected memos", "恢复所选笔记")}
                    onClick={() => {
                      if (!batchBusy) void restoreMany(selectedMemos(true), true);
                    }}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>{tr("Restore", "恢复")}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="select-pill select-tag"
                    disabled={visibleSelectedCount === 0}
                    aria-disabled={batchBusy || undefined}
                    aria-haspopup="dialog"
                    aria-label={tr("Add a tag to selected memos", "为所选笔记添加标签")}
                    onClick={() => {
                      if (batchBusy) return;
                      setConfirmBatchDelete(false);
                      pendingBatchTagRef.current = null;
                      setBulkTagOpen(true);
                    }}
                  >
                    <Tags size={14} aria-hidden="true" />
                    <span>{tr("Add tag", "加标签")}</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`select-delete${confirmBatchDelete ? " is-confirm" : ""}`}
                  disabled={visibleSelectedCount === 0}
                  aria-disabled={batchBusy || undefined}
                  aria-label={
                    batchBusy
                      ? batchBusyLabel
                      : confirmBatchDelete
                        ? armedDeleteLabel
                        : selectingTrash
                          ? tr("Delete selected memos forever", "彻底删除所选笔记")
                          : tr("Move selected memos to Trash", "将所选笔记移入回收站")
                  }
                  onClick={handleBatchDeleteClick}
                  onBlur={() => setConfirmBatchDelete(false)}
                >
                  {batchBusy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                  <span>
                    {batchBusy
                      ? batchBusyLabel
                      : confirmBatchDelete
                        ? armedDeleteLabel
                        : selectingTrash
                          ? tr("Delete forever", "彻底删除")
                          : tr("Trash", "移入回收站")}
                  </span>
                </button>
                <button type="button" className="select-pill select-exit" onClick={exitSelectMode} aria-label={tr("Cancel selection", "取消多选")}>
                  <X size={14} className="select-exit-icon" aria-hidden="true" />
                  <span className="select-exit-label">{tr("Cancel", "取消")}</span>
                </button>
              </div>
            ) : view === "trash" ? (
              // Trash reuses the tag-drilldown breadcrumb language: ⌂ / 回收站,
              // same cascade-in, ⌂ steps back out to All memos (the trail
              // folds back as one piece — view-trail, lib/chromeMotion.ts).
              <nav className="crumbs view-trail" aria-label={tr("Location", "当前位置")}>
                <button
                  type="button"
                  className="crumb crumb-home"
                  onClick={() => {
                    armFocusFloor();
                    showAll();
                  }}
                  aria-label={tr("All memos", "全部笔记")}
                  style={{ animationDelay: "0s" }}
                >
                  <Home size={15} aria-hidden="true" />
                </button>
                <ChevronRight size={13} className="crumb-sep" aria-hidden="true" style={{ animationDelay: "0.015s" }} />
                <span className="crumb crumb-trash is-current" data-hue="violet" aria-current="page" style={{ animationDelay: "0.035s" }}>
                  <LiveIcon name="trash" on size={16} />
                  {tr("Trash", "回收站")}
                </span>
              </nav>
            ) : view === "review" ? (
              // Daily review borrows the Trash breadcrumb language: ⌂ / ✦
              // 每日回顾, same cascade-in, ⌂ steps back out to All memos.
              <nav className="crumbs view-trail" aria-label={tr("Location", "当前位置")}>
                <button
                  type="button"
                  className="crumb crumb-home"
                  onClick={() => {
                    armFocusFloor();
                    showAll();
                  }}
                  aria-label={tr("All memos", "全部笔记")}
                  style={{ animationDelay: "0s" }}
                >
                  <Home size={15} aria-hidden="true" />
                </button>
                <ChevronRight size={13} className="crumb-sep" aria-hidden="true" style={{ animationDelay: "0.015s" }} />
                <span className="crumb crumb-review is-current" data-hue="amber" aria-current="page" style={{ animationDelay: "0.035s" }}>
                  <LiveIcon name="sparkle" on size={16} />
                  {tr("Daily review", "每日回顾")}
                </span>
              </nav>
            ) : (
              // The location trail. Its last stop — "全部笔记" at the root, the
              // current tag inside one — IS the dropdown trigger: label and
              // caret fused into one pill that the topbar-action transition
              // glides between breadcrumb layouts.
              <Crumbs
                path={activeTag}
                onHome={() => {
                  armFocusFloor();
                  showAll();
                }}
                onPick={(path) => {
                  armFocusFloor();
                  pickTag(path);
                }}
              >
                <Menu
                  align="left"
                  portal
                  className="loc-menu"
                  panelClassName="loc-panel"
                  trigger={(open, triggerProps) => (
                    // Named by its visible text (where you are: All memos or
                    // the tag), so voice control can say what it sees; what
                    // the button does, and the sort in force, is the
                    // description.
                    <button
                      type="button"
                      {...triggerProps}
                      className={`loc-trigger${open ? " is-open" : ""}${activeTag ? "" : " is-root"}`}
                      aria-describedby={`${triggerProps.id}-desc`}
                      {...bindAnchored(tip, (anchor) => {
                        const sortLabel = sortOptions.find((option) => option.key === sortKey)?.label ?? "";
                        // A name cut short by its ellipsis leads the bubble
                        // in full; the sort follows it.
                        return isTruncated(anchor.querySelector(".loc-label"))
                          ? { strong: activeTag ? `#${activeTag}` : tr("All memos", "全部笔记"), text: `${tr("Sort & select", "排序与多选")} · ${sortLabel}` }
                          : { strong: tr("Sort & select", "排序与多选"), text: sortLabel };
                      })}
                      onPointerDown={tip.hide}
                    >
                      <span className="loc-label">{activeTag ? activeTag.split("/").at(-1) : tr("All memos", "全部笔记")}</span>
                      {/* A sort other than newest-first is a lens too: it
                          shows on the pill, not only inside the menu. */}
                      {sortKey !== "created-desc" ? <ArrowDownUp size={13} className="loc-sort-mark" aria-hidden="true" /> : null}
                      <ChevronDown size={14} className="loc-caret" aria-hidden="true" />
                      <span id={`${triggerProps.id}-desc`} hidden>
                        {tr("Sort and select", "排序与多选")}: {sortOptions.find((option) => option.key === sortKey)?.label ?? ""}
                      </span>
                    </button>
                  )}
                >
                  {(close) => (
                    <>
                      <span className="action-menu__title" role="presentation">
                        {tr("Sort by", "排序方式")}
                      </span>
                      {sortOptions.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={option.key === sortKey}
                          className={option.key === sortKey ? "is-selected" : ""}
                          onClick={() => {
                            close();
                            if (option.key !== sortKey) changeFeed(() => setSortKey(option.key));
                          }}
                        >
                          {option.label}
                          {option.key === sortKey ? <Check size={15} className="menu-check" aria-hidden="true" /> : null}
                        </button>
                      ))}
                      <span className="action-menu__sep" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          close();
                          enterSelectMode();
                        }}
                      >
                        <ListChecks size={16} aria-hidden="true" />
                        {tr("Select memos", "多选笔记")}
                      </button>
                    </>
                  )}
                </Menu>
              </Crumbs>
            )}
            {view === "trash" && trashedMemos.length > 0 && !selectMode ? (
              // Select is Trash's way into multi-select (the feed's sits in
              // its location menu): pick several, restore or purge at once.
              <button type="button" className="trash-select-button" aria-label={tr("Select memos", "多选笔记")} onClick={() => enterSelectMode()}>
                <ListChecks size={14} aria-hidden="true" />
                <span>{tr("Select", "多选")}</span>
              </button>
            ) : null}
            {view === "trash" && trashedMemos.length > 0 && !selectMode ? (
              // Empty Trash lives in the same slot as Sort (and shares its
              // motion key), so swapping views morphs one pill into
              // the other.
              <button
                type="button"
                className={`trash-empty-button${confirmEmptyTrash ? " is-confirm" : ""}`}
                // Older pages may still hold trashed memos this count misses,
                // and emptying purges them all; wait for the whole notebook.
                disabled={bootstrapLoad !== null}
                aria-label={
                  confirmEmptyTrash
                    ? tr(`Delete ${count(trashedMemos.length, "memo")} forever?`, `彻底删除 ${count(trashedMemos.length, "memo")}？`)
                    : tr("Empty Trash", "清空回收站")
                }
                onClick={(event) => {
                  if (!confirmEmptyTrash) {
                    setEmptyTrashArm(true);
                    return;
                  }
                  if (confirmTooSoon(emptyTrashArmedAtRef.current, event)) return;
                  void handleEmptyTrash();
                }}
                onBlur={() => {
                  if (!emptyTrashBusyRef.current) setConfirmEmptyTrash(false);
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>
                  {confirmEmptyTrash
                    ? tr(`Delete ${count(trashedMemos.length, "memo")} forever?`, `彻底删除 ${count(trashedMemos.length, "memo")}？`)
                    : tr("Empty Trash", "清空回收站")}
                </span>
              </button>
            ) : null}
            {view === "review" ? (
              // The review view's counterpart of Empty Trash: same slot, same
              // topbar-action morph, neutral tint (it opens a dialog).
              <button
                type="button"
                className="review-config-button"
                aria-haspopup="dialog"
                // Named outright, like Empty Trash: on phones the text goes
                // and only the icon is left.
                aria-label={tr("Daily review settings", "每日回顾设置")}
                onClick={() => setSettings({ section: "review" })}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                <span>{tr("Daily review settings", "每日回顾设置")}</span>
              </button>
            ) : null}
            {view === "memos" && !selectMode ? (
              // Active-lens chips — the trail's refinement clause: the
              // breadcrumb says WHERE, the chips say THROUGH WHAT. Each is
              // the compact echo of its source control (heatmap day, panel
              // facet row: same icon, same label) and a single remove
              // button. Unique motion keys (data-motion) give each one a glide
              // when the breadcrumb resizes, an in-place morph when its
              // label changes, and a crumb-style fold-back on removal.
              <>
                {activeDay ? (
                  <FilterChip
                    icon={Calendar}
                    label={formatDayLabel(activeDay, locale)}
                    clearLabel={tr(`Clear date filter: ${formatDayLabel(activeDay, locale)}`, `清除日期筛选：${formatDayLabel(activeDay, locale)}`)}
                    transitionName="day-filter-chip"
                    delay={chipDelay("day")}
                    onClear={() => {
                      armFocusFloor();
                      pickDay(null);
                    }}
                  />
                ) : null}
                {statsChipLabel ? (
                  // Its label is the way back into Statistics, opening on the
                  // year and place the drill left it at; its × lifts the lens.
                  <FilterChip
                    icon={ChartNoAxesColumn}
                    label={statsChipLabel}
                    clearLabel={tr(`Clear statistics filter: ${statsChipLabel}`, `清除统计筛选：${statsChipLabel}`)}
                    editLabel={tr(`Back to Statistics: ${statsChipLabel}`, `回到统计：${statsChipLabel}`)}
                    transitionName="stats-filter-chip"
                    delay={chipDelay("stats")}
                    onClear={() => {
                      armFocusFloor();
                      clearStatsDrilldown();
                    }}
                    onEdit={() => setStatsOpen(true)}
                  />
                ) : null}
                {rangeChipLabel ? (
                  <FilterChip
                    icon={CalendarRange}
                    label={rangeChipLabel}
                    clearLabel={tr(`Clear date range: ${rangeChipLabel}`, `清除日期范围：${rangeChipLabel}`)}
                    editLabel={tr(`Edit date range: ${rangeChipLabel}`, `编辑日期范围：${rangeChipLabel}`)}
                    transitionName="range-filter-chip"
                    delay={chipDelay("range")}
                    onClear={() => {
                      armFocusFloor();
                      clearDateRange();
                    }}
                    onEdit={() => {
                      setFilterOpenTarget("range");
                      setFilterOpenRequest((n) => n + 1);
                    }}
                  />
                ) : null}
                {FACET_ROWS.filter((row) => filters[row.key]).map((row) => (
                  <FilterChip
                    key={row.key}
                    icon={row}
                    label={tr(row.en, row.zh)}
                    clearLabel={tr(`Clear “${row.en}” filter`, `清除「${row.zh}」筛选`)}
                    editLabel={tr(`Edit filters: “${row.en}”`, `编辑筛选：「${row.zh}」`)}
                    transitionName={`facet-chip-${row.key}`}
                    delay={chipDelay(row.key)}
                    onClear={() => {
                      armFocusFloor();
                      toggleFacet(row.key);
                    }}
                    onEdit={() => {
                      setFilterOpenTarget(row.key);
                      setFilterOpenRequest((n) => n + 1);
                    }}
                  />
                ))}
                {/* Two or more lenses: one press lifts them all, keeping the
                    tag (where the reader is) and the search text. */}
                {chipKeys.length >= 2 ? (
                  <button
                    type="button"
                    className="filter-clear"
                    data-motion="filter-clear"
                    aria-label={tr("Clear all filters", "清除全部筛选")}
                    onClick={() => {
                      armFocusFloor();
                      clearRefinements();
                    }}
                  >
                    {tr("Clear", "清除")}
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
          {view === "memos" ? (
            <div className="search-tools" role="search">
              {/* The box and its list (SearchJump). The list hangs outside
                  .searchbox, whose look the chrome motion compares across a
                  change: rows changing under it are not the box changing. */}
              <div className="search-jump">
                <div className={`searchbox${searchOpen || searchText ? " is-open" : ""}${searchOpen ? " is-focused" : ""}`}>
                  <Search size={15} className="searchbox-icon" aria-hidden="true" />
                  <input
                    ref={searchRef}
                    type="search"
                    role="combobox"
                    aria-expanded={searchJump.expanded}
                    aria-controls={searchJump.listId}
                    aria-autocomplete="list"
                    aria-activedescendant={searchJump.activeDescendant}
                    aria-keyshortcuts="/ Control+K Meta+K"
                    value={searchText}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    aria-describedby="search-syntax-hint"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(event) => {
                      setJumpOpen(true);
                      // Mid-composition the box shows the IME's text but the
                      // feed waits; compositionend (or WebKit's trailing
                      // non-composing input event) hands over the result.
                      if (searchComposingRef.current || (event.nativeEvent as InputEvent).isComposing) {
                        setSearchComposition(event.target.value);
                        return;
                      }
                      typeQuery(event.target.value);
                    }}
                    onCompositionStart={(event) => {
                      searchComposingRef.current = true;
                      setSearchComposition(event.currentTarget.value);
                    }}
                    onCompositionEnd={(event) => {
                      searchComposingRef.current = false;
                      typeQuery(event.currentTarget.value);
                    }}
                    onKeyDown={(event) => {
                      // Keys that confirm or cancel an IME candidate belong to it.
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                      // ↑ ↓ ↩ ⇧↩ Tab are the list's while it shows.
                      if (searchJump.onKeyDown(event)) return;
                      if (event.key === "Escape") {
                        if (query) {
                          // Consumed: select mode's window listener must not
                          // also back out on the same press.
                          event.preventDefault();
                          event.stopPropagation();
                          clearSearch();
                        } else event.currentTarget.blur();
                      } else if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
                        // The feed already follows each keystroke; on a phone
                        // the Search key just puts the keyboard away.
                        event.currentTarget.blur();
                      }
                    }}
                    onMouseEnter={(event) => {
                      if (document.activeElement !== event.currentTarget) tip.show(event.currentTarget, { text: searchSyntaxHint });
                    }}
                    onMouseLeave={tip.hide}
                    onMouseDown={() => setJumpOpen(true)}
                    onFocus={() => {
                      tip.hide();
                      setSearchOpen(true);
                      setJumpOpen(true);
                      if (!semanticOn) checkModelOnDevice();
                    }}
                    onBlur={() => {
                      setSearchOpen(false);
                      setJumpOpen(false);
                      // Read back after the commit that may have just cleared
                      // it (a tag picked from the list): what is left was searched.
                      const searched = navLensRef.current.query;
                      if (searched.trim()) rememberRecent(searched);
                    }}
                  />
                  <span id="search-syntax-hint" className="search-sr">
                    {searchSyntaxHint}
                  </span>
                  {/* The / that reaches the box, while it sits empty and idle. */}
                  <kbd className="keycap searchbox-key" aria-hidden="true">
                    /
                  </kbd>
                  {/* Always mounted, so it can scale in as the first letter
                      lands and out as the last goes (the input's right padding
                      eases with it); while empty it is out of reach. */}
                  <button
                    type="button"
                    className={`searchbox-clear${searchText ? " is-shown" : ""}`}
                    aria-label={tr("Clear search", "清空搜索")}
                    aria-hidden={searchText ? undefined : true}
                    tabIndex={searchText ? undefined : -1}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (!searchText) return;
                      // The same restoration the home pill performs, so it
                      // reads the same: one click, the full list glides back
                      // (to the reading place, when it was there before).
                      clearSearch();
                      searchRef.current?.focus();
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
                {searchJump.popup}
              </div>
              <button
                type="button"
                className={`icon-button semantic-toggle${semanticOn ? " is-active" : ""}`}
                // A switch only while idle: busy or stopped, a press opens the
                // details panel instead, and the name carries the state the
                // bubble shows (the bubble itself is aria-hidden).
                aria-pressed={semanticMonitor ? undefined : semanticOn}
                aria-haspopup={semanticMonitor ? "dialog" : undefined}
                aria-label={semanticState ? tr(`Semantic search: ${semanticState}`, `语义搜索：${semanticState}`) : tr("Semantic search", "语义搜索")}
                // The in-app bubble rather than a native title: it shows at
                // once, matches the funnel beside it, and names the state
                // (on / off / working) before the explanation.
                {...tip.bind(() => {
                  const indexProgress = semantic.live.getSnapshot().progress;
                  const text =
                    semantic.status === "error"
                      ? tr("Semantic search stopped — open details", "语义搜索已停止——打开详情")
                      : modelBusy
                        ? tr(
                            modelPhase === "downloading" ? "Downloading the semantic model — open progress" : "Starting the semantic model — open progress",
                            modelPhase === "downloading" ? "语义模型下载中——打开进度" : "语义模型启动中——打开进度"
                          )
                      : semantic.status === "indexing"
                        ? tr(
                            `Semantic search — indexing${indexProgress ? ` ${indexProgress.done}/${indexProgress.total}` : "…"}; keyword search remains available`,
                            `语义搜索——索引中${indexProgress ? ` ${indexProgress.done}/${indexProgress.total}` : "…"}；关键词搜索仍可用`
                          )
                        : semantic.queryBusy
                          ? tr("Semantic search is working — open progress", "语义搜索正在工作——打开进度")
                          : semantic.status === "preparing"
                            ? tr("Semantic model is loading — open progress", "语义模型正在加载——打开进度")
                            : semanticOn
                              ? tr(
                                  "Keyword matches stay first; related memos are added",
                                  "关键词命中优先，并补充意思相关的笔记"
                                )
                              : tr("Semantic search finds memos by meaning", "语义搜索：按意思找笔记");
                  return {
                    strong: semanticBusy || semantic.status === "error" ? undefined : semanticOn ? tr("Semantic search on", "语义搜索已开启") : undefined,
                    text
                  };
                })}
                onClick={() => {
                  if (semantic.status === "error") {
                    setSettings({ section: "semantic" });
                    return;
                  }
                  // While work is unfinished the Brain is a monitor, not a
                  // switch: it opens the panel and marks the progress block.
                  if (semanticBusy) {
                    setModelSettingsAttend((count) => count + 1);
                    setSettings({ section: "semantic" });
                    return;
                  }
                  // Switching the lens off drops every semantic-only row and
                  // re-sorts what stays, all in this commit, so it moves like
                  // a filter change. Switching it on changes nothing yet —
                  // the ranking lands later and animates its own arrival.
                  if (semanticOn) changeFeed(() => setSemanticOn(false));
                  else setSemanticOn(true);
                }}
              >
                <Brain size={17} aria-hidden="true" />
                {/* Kept mounted so the badge pops in when work starts and
                    shrinks away when it ends instead of blinking. */}
                <span className={`semantic-toggle-progress${semanticBusy ? " is-shown" : ""}`} aria-hidden="true">
                  <Loader2 size={9} className="spin" />
                </span>
              </button>
              <SearchFilter
                filters={filters}
                saved={savedFilters}
                activeSavedId={activeSavedId}
                canSave={filtersActive && statsDrilldown === null}
                disabled={false}
                activeTag={activeTag}
                minDay={minDay}
                openRequest={filterOpenRequest}
                openTarget={filterOpenTarget}
                onToggleFacet={toggleFacet}
                onDateChange={patchDateRange}
                onPresetRange={applyPresetRange}
                onClearDates={clearDateRange}
                onApplySaved={applySavedFilter}
                onDeleteSaved={deleteSavedFilter}
                onSaveCurrent={() => setSavingFilter(true)}
              />
              {/* The result line, read out once typing settles. */}
              <p className="search-sr" role="status">
                {searchAnnouncement}
              </p>
            </div>
          ) : view === "trash" && trashedMemos.length > 0 ? (
            // Trash's search: the same box, keywords only — no Brain, no
            // funnel. Its text never follows the reader out of Trash.
            <div className="search-tools" role="search">
              <div className={`searchbox${searchOpen || trashText ? " is-open" : ""}${searchOpen ? " is-focused" : ""}`}>
                <Search size={15} className="searchbox-icon" aria-hidden="true" />
                <input
                  type="search"
                  value={trashText}
                  placeholder={tr("Search Trash", "搜索回收站")}
                  aria-label={tr("Search Trash", "搜索回收站")}
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(event) => {
                    // As in the memo search: mid-composition the box shows
                    // the IME's text, and the list (and its scroll) waits
                    // for the composed word.
                    if (trashComposingRef.current || (event.nativeEvent as InputEvent).isComposing) {
                      setTrashComposition(event.target.value);
                      return;
                    }
                    setTrashComposition(null);
                    setTrashQuery(event.target.value);
                  }}
                  onCompositionStart={(event) => {
                    trashComposingRef.current = true;
                    setTrashComposition(event.currentTarget.value);
                  }}
                  onCompositionEnd={(event) => {
                    trashComposingRef.current = false;
                    setTrashComposition(null);
                    setTrashQuery(event.currentTarget.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                    if (event.key === "Escape") {
                      // Clears first, then lets go — as the memo search does.
                      if (trashQuery) {
                        event.preventDefault();
                        event.stopPropagation();
                        changeFeed(() => setTrashQuery(""));
                      } else event.currentTarget.blur();
                    } else if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
                      event.currentTarget.blur();
                    }
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setSearchOpen(false)}
                />
                <button
                  type="button"
                  className={`searchbox-clear${trashText ? " is-shown" : ""}`}
                  aria-label={tr("Clear search", "清空搜索")}
                  aria-hidden={trashText ? undefined : true}
                  tabIndex={trashText ? undefined : -1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    if (!trashText) return;
                    const input = event.currentTarget.parentElement?.querySelector("input");
                    changeFeed(() => {
                      setTrashComposition(null);
                      setTrashQuery("");
                    });
                    input?.focus();
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <p className="search-sr" role="status">
                {searchAnnouncement}
              </p>
            </div>
          ) : null}
        </div>

        <SyncNotice
          notice={
            bootstrapLoad
              ? // A cold start shows its first page at once; this line counts
                // the rest in, and says so plainly if a page keeps failing
                // (the next attempt resumes where loading stopped). Not a
                // live region: the count ticks per page, so only a failure
                // is spoken (see above).
                bootstrapLoad.failed
                ? {
                    kind: "load-failed",
                    text:
                      bootstrapLoad.total === null
                        ? tr(`Couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} loaded`, `其余笔记载入失败 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                        : tr(
                            `Couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)} loaded`,
                            `其余笔记载入失败 · 已载入 ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                          ),
                    failedText:
                      bootstrapLoad.total === null
                        ? tr(`Still couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} loaded`, `其余笔记仍未载入 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                        : tr(
                            `Still couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)} loaded`,
                            `其余笔记仍未载入 · 已载入 ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                          ),
                    onRetry: retryBootstrap
                  }
                : {
                    kind: "loading",
                    text:
                      bootstrapLoad.total === null
                        ? tr(`Loading memos · ${formatNumber(loadedMemoCount)} loaded`, `正在载入笔记 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                        : tr(
                            `Loading memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)}`,
                            `正在载入笔记 · ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                          ),
                    // The same words with the count on the odometer, so each
                    // page rolls its figures on instead of re-printing them.
                    line:
                      bootstrapLoad.total === null ? (
                        <>
                          {tr("Loading memos · ", "正在载入笔记 · 已载入 ")}
                          <RollingText value={loadedMemoCount} />
                          {tr(" loaded", " 条")}
                        </>
                      ) : (
                        <>
                          {tr("Loading memos · ", "正在载入笔记 · ")}
                          <RollingText value={loadedMemoCount} />
                          {tr(` of ${formatNumber(bootstrapLoad.total)}`, ` / ${formatNumber(bootstrapLoad.total)}`)}
                        </>
                      )
                  }
              : syncNotice
                ? // Offline, or pulls failing while online. Until it clears,
                  // the feed is the last good sync — which is still the
                  // whole notebook (see syncNotice).
                  syncStatus.online
                  ? {
                      kind: "unreachable",
                      text: syncNotice,
                      failedText: tr("Still can’t reach the server · showing your last synced memos", "仍无法连接服务器 · 显示上次同步的笔记"),
                      onRetry: retrySync
                    }
                  : { kind: "offline", text: syncNotice }
                : null
          }
        />

        {/* The public demo says once, above the composer, where its
            notebook lives (src/lib/demo.ts). */}
        {DEMO_MODE && view === "memos" ? (
          <p className="demo-note">
            <strong>{tr("Guest demo", "免登录试用")}</strong> {tr("Changes stay in this browser only.", "修改仅保存在当前浏览器中。")}
          </p>
        ) : null}

        {/* data-searching: on phones an empty composer folds away (height
            and fade) while a search is up, so results start under the
            search box (app.css). */}
        <div className="composer" hidden={view !== "memos"} data-searching={view === "memos" && trimmedQuery ? "" : undefined}>
          <Editor
            mode="create"
            initialContent={composerSeed}
            onDraftChange={(content) => {
              composerDraftRef.current = content;
            }}
            knownTags={suggestTags}
            contextTag={activeTag}
            busy={false}
            onSubmit={handleCreate}
            onNotice={feedHandlers.notice}
            onOpenImage={feedHandlers.openImage}
            controlRef={composerControlRef}
            onOccupiedChange={setComposerOccupied}
            onUndoSend={() => sendQueue.undoLast()}
          />
        </div>

        {view !== "review" ? (
          // Announced through the live region in the search tools, once
          // typing settles; this line is the one sighted readers scan. Its
          // figures roll, so the sentence is read from a plain copy. Kept
          // mounted between searches, and in the column rather than the
          // feed's grid (whose row gap a folded line would still cost): it
          // folds open over the results and closes again instead of
          // shoving them by a line.
          <p className={`search-summary${summaryShown ? " is-shown" : ""}`} aria-hidden={summaryShown ? undefined : true}>
            {summaryShown ? <span className="sr-only">{searching ? `${searchSummary}${searchPendingNote}` : trashSummary}</span> : null}
            <span aria-hidden="true">{summaryLineRef.current}</span>
          </p>
        ) : null}

        <section
          ref={feedRef}
          className={`memo-feed${selectingFeed ? " is-select" : ""}${renderedFeedMemos.length <= SMALL_FEED ? " is-small" : ""}`}
          aria-label={view === "trash" ? tr("Trash", "回收站") : view === "review" ? tr("Daily review", "每日回顾") : tr("Memo list", "笔记列表")}
          // Older pages of a cold start are still arriving into this list.
          aria-busy={bootstrapLoad ? true : undefined}
          onPointerOver={showTagTip}
          onPointerOut={hideTagTip}
        >
          {view === "review" && reviewDay && feedMemos.length > 0 ? (
            // The day's masthead: the date, how much of today's set has been
            // revisited and why it came back. Not a slot, so it stays steady
            // while a settings change moves the cards beneath it.
            <ReviewBanner day={reviewDay.day} seen={reviewSeenCount} total={feedMemos.length} breakdown={reviewBreakdown(reviewDay, reviewIds)} />
          ) : null}
          {feedMemos.length === 0 ? (
            <div className="feed-empty">
              {coldLoadEmpty ? (
                <>
                  <p className="feed-empty-title">{coldLoadEmpty.title}</p>
                  <p>{coldLoadEmpty.body}</p>
                </>
              ) : view === "trash" && trashedMemos.length > 0 ? (
                <>
                  <p className="feed-empty-title">{tr("No matching memos in Trash", "回收站里没有相关笔记")}</p>
                  <p>{tr("Try a different search.", "换个关键词试试")}</p>
                </>
              ) : view === "trash" ? (
                <>
                  <p className="feed-empty-title">{tr("Trash is empty", "回收站是空的")}</p>
                  <p>{tr("Deleted memos appear here before you restore or permanently delete them.", "删除的笔记会先到这里，可以恢复或彻底删除")}</p>
                </>
              ) : view === "review" && activeMemos.length === 0 ? (
                // No memos at all: no scope or range would draw more.
                <>
                  <p className="feed-empty-title">{tr("Nothing to review yet", "还没有可回顾的笔记")}</p>
                  <p>{tr("Write a few memos and some will come back here each day.", "写下几条笔记后，每天都会有几条回到这里")}</p>
                </>
              ) : view === "review" && reviewDealtToday && reviewDay && reviewDay.ids.length > 0 ? (
                // Today was dealt, and every card has since left the list —
                // set aside with "Not again", or deleted. The settings are not
                // at fault, so there is no range to widen: today is simply
                // done, and tomorrow deals again.
                <>
                  <p className="feed-empty-title">{tr("Nothing left from today’s set", "今天的这一组已经清空")}</p>
                  <p>{tr("A new set tomorrow", "明天再抽新的一组")}</p>
                </>
              ) : view === "review" ? (
                <>
                  <p className="feed-empty-title">{tr("Nothing to review today", "今天没有可回顾的笔记")}</p>
                  <p>{tr("Widen the scope or time range to draw more memos.", "试试放宽回顾范围或时间范围")}</p>
                  <button type="button" className="ghost-button feed-empty-action" onClick={() => setSettings({ section: "review" })}>
                    <SlidersHorizontal size={15} aria-hidden="true" />
                    {tr("Daily review settings", "每日回顾设置")}
                  </button>
                </>
              ) : semanticPending ? (
                <>
                  <p className="feed-empty-title">{tr("Searching by meaning…", "正在按意思搜索…")}</p>
                  <p>{tr("No memo uses those words. Looking for ones that mean the same thing.", "没有笔记用到这些词，正在找意思相近的")}</p>
                </>
              ) : activeMemos.length === 0 ? (
                <>
                  <p className="feed-empty-title">{tr("👋 Capture your first thought", "👋 记下第一条想法吧")}</p>
                  <p>{tr("Write something above and organize it with #tags.", "在上面的输入框写点什么，用 #标签 整理它们")}</p>
                </>
              ) : searching && searchScopeText && (outsideHitCount > 0 || semanticOn) ? (
                <>
                  <p className="feed-empty-title">{searchEmptyTitle}</p>
                  <p>
                    {outsideHitCount > 0
                      ? tr(
                          `${count(outsideHitCount, "memo")} outside this view ${outsideHitCount === 1 ? "matches" : "match"}.`,
                          `范围外有 ${count(outsideHitCount, "memo")}匹配`
                        )
                      : tr("Memos outside this view may still match by meaning.", "范围外的笔记可能有意思相近的")}
                  </p>
                  <button
                    type="button"
                    className="ghost-button feed-empty-action"
                    onClick={() => {
                      armFocusFloor();
                      searchAllMemos();
                    }}
                  >
                    <Search size={15} aria-hidden="true" />
                    {tr("Search all memos", "在全部笔记中搜索")}
                  </button>
                </>
              ) : lensEmpty ? (
                <>
                  <p className="feed-empty-title">{lensEmpty.title}</p>
                  <p>{lensEmpty.body}</p>
                  <button
                    type="button"
                    className="ghost-button feed-empty-action"
                    onClick={() => {
                      armFocusFloor();
                      lensEmpty.onAction();
                    }}
                  >
                    {lensEmpty.home ? <Home size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
                    {lensEmpty.action}
                  </button>
                </>
              ) : (
                <>
                  <p className="feed-empty-title">{searching ? searchEmptyTitle : tr("No matching memos", "没有找到相关笔记")}</p>
                  <p>{tr("Try a different search or filter.", "换个筛选条件试试")}</p>
                  {/* The way out every other empty list has: the search box's
                      own ×, which brings back the list the search was typed
                      over, at its reading place. */}
                  {searching ? (
                    <button
                      type="button"
                      className="ghost-button feed-empty-action"
                      onClick={() => {
                        armFocusFloor();
                        clearSearch();
                      }}
                    >
                      <X size={15} aria-hidden="true" />
                      {tr("Clear search", "清空搜索")}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <>
              {pinnedRun > 0 ? <FeedLead kind="pinned" count={pinnedRun} query="" /> : null}
              {renderedFeedMemos.flatMap((memo, index) => {
                const item = (
                  <FeedItem
                    key={memo.id}
                    memo={memo}
                    variant={view === "trash" ? "trash" : "normal"}
                    knownTags={editingId === memo.id ? suggestTags : EMPTY_TAGS}
                    editing={editingId === memo.id}
                    savingEdit={editingId === memo.id && savingEdit}
                    editConflict={editingId === memo.id && editConflictId === memo.id}
                    editDraft={editingId === memo.id && reopenedDraft?.memoId === memo.id ? reopenedDraft.draft : null}
                    // An unsent card keeps its own actions through select mode.
                    selecting={selectingFeed && !sendStates.has(memo.id)}
                    selected={selectingFeed && selected.has(memo.id)}
                    canSelect={view === "memos" || view === "trash"}
                    taskFlips={pendingTaskFlips.get(memo.id)}
                    resumeContent={editSeed?.memoId === memo.id ? editSeed.content : undefined}
                    busy={optimisticMemos.has(memo.id)}
                    stale={semanticStale && keywordHitIds !== null && !keywordHitIds.has(memo.id) && memo.id !== editingId}
                    related={semanticOnlyIds?.has(memo.id) ?? false}
                    relatable={semanticOn}
                    pinEnd={pinnedRun > 0 && index === pinnedRun - 1}
                    vtName={`memo-${memo.id}`}
                    handlers={feedHandlers}
                    reviewPick={view === "review" && reviewDay ? reviewPickOf(reviewDay, memo.id) : undefined}
                    reviewSeen={view === "review" && reviewSeenIds.has(memo.id)}
                    sendState={sendStates.get(memo.id)}
                    recallBlocked={composerOccupied && sendStates.has(memo.id)}
                  />
                );
                if (pinnedRun > 0 && index === pinnedRun) {
                  return [<FeedLead key="lead-rest" kind="rest" count={feedMemos.length - pinnedRun} query="" />, item];
                }
                return memo.id === firstRelatedId
                  ? [<FeedLead key="lead-related" kind="related" count={0} query={query.trim()} />, item]
                  : [item];
              })}
            </>
          )}
          {hasMoreFeed ? <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" /> : null}
          {/* Today's set, all seen: a quiet word after the last card. */}
          {view === "review" && feedMemos.length > 0 && !hasMoreFeed && reviewSeenCount >= feedMemos.length ? <ReviewFinish count={feedMemos.length} /> : null}
          {/* The list ran out, but a cold start is still loading older
              pages: its last card is not the notebook's oldest. Kept mounted
              with null once done so its fold exit plays out. */}
          <FeedEnd
            state={
              bootstrapLoad && !hasMoreFeed && feedMemos.length > 0 && view !== "review"
                ? { loaded: loadedMemoCount, total: bootstrapLoad.total, failed: bootstrapLoad.failed }
                : null
            }
          />
          <SelectRingStagger active={selectingFeed} feedRef={feedRef} />
          {/* Exit ghosts (lib/feedMotion.ts): cards that just left the list
              play their exit here, outside React's tree. Always empty to React. */}
          <div ref={attachFeedGhosts} className="feed-ghosts" aria-hidden="true" />
        </section>

        {feedFoot}

        <ScrollTopButton />
        <ComposeFab
          available={view === "memos"}
          onActivate={() => revealComposer(window.matchMedia("(prefers-reduced-motion: reduce)").matches)}
        />
      </main>
      {/* The unlock: one veil in the gate's colour over the whole app,
          opening from where the passcode went in (app.css). */}
      {reveal ? (
        <div className="unlock-reveal" aria-hidden="true" style={{ "--reveal-x": `${reveal.x}px`, "--reveal-y": `${reveal.y}px` } as CSSProperties} />
      ) : null}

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
    </div>
  );
}
