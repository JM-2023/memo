import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Notebook } from "./app/notebook";
import { TOAST_LIMIT } from "./app/toasts";
import { useAuth } from "./app/useAuth";
import { useBackup } from "./app/useBackup";
import { useBoot } from "./app/useBoot";
import { useBootstrapLoad } from "./app/useBootstrapLoad";
import { useBulkActions } from "./app/useBulkActions";
import { useConfirmArming } from "./app/useConfirmArming";
import { useCreate } from "./app/useCreate";
import { useDevicePrefs } from "./app/useDevicePrefs";
import { useDialogs } from "./app/useDialogs";
import { useDialogSubjects } from "./app/useDialogSubjects";
import { useDrawer } from "./app/useDrawer";
import { useFeed } from "./app/useFeed";
import { useFeedFilters } from "./app/useFeedFilters";
import { useFeedMotion } from "./app/useFeedMotion";
import { useFilterChips } from "./app/useFilterChips";
import { useFocusFloor } from "./app/useFocusFloor";
import { useHistoryPlaces } from "./app/useHistoryPlaces";
import { useJump } from "./app/useJump";
import { useLens } from "./app/useLens";
import { useMemoActions } from "./app/useMemoActions";
import { useMemoEditing } from "./app/useMemoEditing";
import { useNavigation } from "./app/useNavigation";
import { useNotebookViews } from "./app/useNotebookViews";
import { useRecords } from "./app/useRecords";
import { useReveal } from "./app/useReveal";
import { useReviewing } from "./app/useReviewing";
import { useReviewState } from "./app/useReviewState";
import { useSearchScope } from "./app/useSearchScope";
import { useSearchText } from "./app/useSearchText";
import { useSelection } from "./app/useSelection";
import { useSelectionState } from "./app/useSelectionState";
import { useSelectionUpkeep } from "./app/useSelectionUpkeep";
import { useSemanticState } from "./app/useSemanticState";
import { useSession } from "./app/useSession";
import { useSnapshotSaver } from "./app/useSnapshotSaver";
import { useStorageActions } from "./app/useStorageActions";
import { useTagActions } from "./app/useTagActions";
import { useTaskFlips } from "./app/useTaskFlips";
import { useToasts } from "./app/useToasts";
import { AppDialogs } from "./components/AppDialogs";
import { ComposeFab } from "./components/ComposeFab";
import { ConnectionNotice } from "./components/ConnectionNotice";
import { Editor, type ComposerControl } from "./components/Editor";
import { type FeedHandlers } from "./components/FeedItem";
import { FeedSection } from "./components/FeedSection";
import { prefetchLazyDialogs } from "./components/lazyDialogs";
import { LoginScreen } from "./components/LoginScreen";
import { ScrollTopButton } from "./components/ScrollTopButton";
import { type FilterOpenTarget } from "./components/SearchFilter";
import { Sidebar } from "./components/Sidebar";
import { SplashScreen } from "./components/SplashScreen";
import { ToastStack } from "./components/ToastStack";
import { Topbar } from "./components/topbar/Topbar";
import { UpgradeScreen } from "./components/UpgradeScreen";
import { useLatest } from "./hooks/useLatest";
import { useOutbox } from "./hooks/useOutbox";
import { useStableHandlers } from "./hooks/useStableHandlers";
import { useTopbarVeil } from "./hooks/useTopbarVeil";
import { forgetAccessKeys } from "./lib/accessKeys";
import {
AuthRequiredError,
ApiError,lastAuthLossWasRevocation
} from "./lib/api";
import { forgetCacheKey, invalidateSnapshot } from "./lib/cache";
import { DEMO_MODE } from "./lib/demo";
import { forgetFolds } from "./lib/foldMemory";
import { useI18n } from "./lib/i18n";
import { announce, mountLiveRegions } from "./lib/liveAnnouncer";
import { clearLocalDeviceData } from "./lib/logoutCleanup";
import { connectNotebook } from "./lib/notebook";
import { unsentMemos } from "./lib/outbox";
import { NO_REVIEW_SEEN } from "./lib/review";
import {
DEFAULT_REVIEW_SETTINGS
} from "./lib/review";
import {
EMPTY_FILTERS
} from "./lib/search";
import { revealComposer } from "./lib/shortcuts";
import { useSnapshotWriterLease } from "./lib/snapshotWriter";
import { applySyncDelta, createSyncState, tagsOfState, type PurgedMemo } from "./lib/syncState";
import { tagMatches, tagsOf } from "./lib/tags";
import type { Memo, TagMeta } from "./lib/types";
import { useSync } from "./lib/useSync";
import { lockVault } from "./lib/vault";

export default function App() {
  const { errorMessage, tr } = useI18n();
  // Live regions stand in the document before anything is said into them.
  useEffect(() => mountLiveRegions(), []);
  const records = useRecords();
  const {
    syncState, bootstrapJobRef, skipSnapshotSaveForRef, stopBootstrapLoad, setSyncState, setSnapshotCursor, setSnapshotSyncEpoch,
    syncStateRef, bootstrapLoad
  } = records;
  const pinnedTags = useMemo(
    () => new Map([...syncState.tags.values()].filter((tag) => tag.pinnedAt).map((tag) => [tag.path, tag.pinnedAt as string])),
    [syncState.tags]
  );
  const review = useReviewState({ records });
  const { setReviewSettings, setReviewDay, setReviewSeen, setReviewHidden } = review;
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
  const { setSelectMode, setSelected, setBatchBusy, pendingBatchTagRef, selectMode } = selection;
  // The unlock reveal while it plays: where it opens from (the passcode
  // pad's centre, in viewport pixels).
  const [reveal, setReveal] = useState<{ x: number; y: number } | null>(null);
  const dialogs = useDialogs();
  const {
    emptyTrashBusyRef, confirmBatchDeleteRef, setConfirmBatchDelete, setBulkTagOpen, setTagMemoId, setRelatedMemoId, setRenameTagTarget,
    setRevealTag, setDialogBusy, setConfirmEmptyTrash, setImportTarget, setLightbox, setShareMemo, setStatsOpen, setSettings,
    setModelSettingsAttend, setEnableSemanticWhenReady, setShortcutsOpen, setJumpOpen, changingPasscode
  } = dialogs;
  const lens = useLens();
  const {
    navStoreRef, navBootedRef, currentNavIdRef, pendingPlaceRef, rootPlaceRef, setActiveTag, setActiveDay, setQuery, setSearchComposition,
    searchComposingRef, setTrashQuery, setTrashComposition, trashComposingRef, setSearchOpen, setFilters, setStatsDrilldown,
    setSavingFilter, setView, setSavedFilters, setRecentSearches, activeTag,
    activeDay, view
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
    phase, authToastRef, setConfirmLogout, sessionEpochRef, setPhase, loggingOut, gateMode, bootError, needsSetup,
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
  const { applyRemoteChanges, moveFeed } = motion;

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

  // One tab persists the snapshot (see useSnapshotWriterLease); a cold start
  // joins only once its working set is whole.
  const snapshotWriter = useSnapshotWriterLease(phase === "ready" && !bootstrapLoad);
  useSnapshotSaver({ session, records, snapshotWriter });
  const boot = useBoot({
    session, records, lens, review, coldLoad, setReveal, errorMessageRef, resetLocalWorkspaceState, setCursor, setSyncEpoch, syncStatus,
    snapshotWriter
  });
  const { markCarried, offlineGate, reconnect } = boot;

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
    setEditSeed, editingIdRef, editDraftRef, handleStartEdit, handleCancelEdit, handleSaveEdit, acceptEditConflict,
    openEditHandleRef
  } = editing;
  const memoActions = useMemoActions({ notebook, editing });
  const { setOptimisticMemos, memoActionTokensRef, handleRestore, handleTrash, handleTogglePin, handleCopy, handlePurge } = memoActions;
  const views = useNotebookViews({ records, memoActions, pinnedTags, outbox, syncStatus });
  const {
    confirmedActiveMemos, unsent, activeMemos, trashedMemos, sendStates, tagTree, uniqueTagCount,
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
  const { trimmedQuery, filtersActive } = scope;
  const semantics = useSemanticState({ session, records, lens, dialogs, toaster, views, scope });
  const feed = useFeed({ records, lens, review, editing, memoActions, selection, views, scope, semantics });
  const {
    visibleSelected, searching, feedMemos, renderedFeedMemos
  } = feed;
  const tasks = useTaskFlips({ records, notebook, editing, feed, sendQueue });
  const { setPendingTaskFlips, taskFlipQueueRef, handleToggleTask } = tasks;
  const subjects = useDialogSubjects({ records, notebook, dialogs, semantics, feed });
  const reviewing = useReviewing({ session, records, lens, review, dialogs, notebook, views, feed });
  const {
    hideFromReview, reviewNavMark
  } = reviewing;
  const nav = useNavigation({ lens, editing, selection, dialogs, drawer, notebook, motion, scope, semantics, feed });
  const { showAll, pickTag, pickDay } = nav;
  const arming = useConfirmArming({ lens, dialogs, notebook });
  const selecting = useSelection({ notebook, selection, dialogs, feed, nav, sendQueue });
  const { toggleSelect, enterSelectMode } = selecting;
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
  const chips = useFilterChips({ lens, selection });
  const places = useHistoryPlaces({
    session, notebook, records, lens, review, dialogs, selection, drawer, coldLoad, views, scope, subjects, nav, chips, layerEntryRef,
    layerSkipPopsRef, layerBackTimerRef
  });
  const { openTrash, openReview } = places;
  const bulk = useBulkActions({ notebook, records, selection, dialogs, feed, arming });
  const { openMemoTagDialog } = bulk;
  const storage = useStorageActions({ notebook, records, dialogs, memoActions, bulk });
  const words = useSearchText({ records, lens, views, scope, semantics, feed, nav, filtering });
  const {
    summaryShown, searchSummary, searchPendingNote,
    trashSummary, summaryLineRef
  } = words;
  const auth = useAuth({ session, toaster, notebook, boot, sendQueue, resetSessionUi, resetLocalWorkspaceState, discardHeldDrafts, dropToLogin, notifyLogout });
  const { handleLogin, handleSetup, handleRecover, handleUpgraded, leaveUpgrade } = auth;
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
  const { handlePinTag, handleRemoveTag } = tagging;
  const backup = useBackup({ records, dialogs, toaster, notebook });
  const {
    importAbortRef, exportRef, setImportProgress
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
    return withToasts(<SplashScreen boot={boot} failed={phase === "error"} error={bootError} />);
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
        // Resetting a passcode takes the server.
        onRecover={gateMode === "active" && !offlineGate ? handleRecover : undefined}
        onReconnect={offlineGate ? reconnect : undefined}
      />
    );
  }

  if (phase === "upgrade") {
    return withToasts(<UpgradeScreen signedInWith={upgradePasscode} onDone={handleUpgraded} onAuthLost={leaveUpgrade} />);
  }

  const visibleSelectedCount = visibleSelected.size;
  // Select mode is a view's own: memos or Trash, each with its own verbs.
  const selectingTrash = selectMode && view === "trash";
  const selectingFeed = selectMode && (view === "memos" || view === "trash");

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
        <Topbar
          records={records}
          selection={selection}
          dialogs={dialogs}
          lens={lens}
          drawer={drawer}
          views={views}
          scope={scope}
          semantics={semantics}
          feed={feed}
          nav={nav}
          arming={arming}
          selecting={selecting}
          filtering={filtering}
          chips={chips}
          bulk={bulk}
          words={words}
          filterOpenRequest={filterOpenRequest}
          setFilterOpenRequest={setFilterOpenRequest}
          filterOpenTarget={filterOpenTarget}
          setFilterOpenTarget={setFilterOpenTarget}
          searchRef={searchRef}
          topbarRef={topbarRef}
          armFocusFloor={armFocusFloor}
          rememberRecent={rememberRecent}
          searchJump={searchJump}
          visibleSelectedCount={visibleSelectedCount}
          selectingTrash={selectingTrash}
        />

        <ConnectionNotice
          records={records}
          coldLoad={coldLoad}
          retrySync={retrySync}
          syncStatus={syncStatus}
          syncNotice={syncNotice}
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

        <FeedSection
          records={records}
          review={review}
          selection={selection}
          dialogs={dialogs}
          lens={lens}
          motion={motion}
          editing={editing}
          memoActions={memoActions}
          views={views}
          scope={scope}
          semantics={semantics}
          feed={feed}
          tasks={tasks}
          reviewing={reviewing}
          nav={nav}
          filtering={filtering}
          words={words}
          composerOccupied={composerOccupied}
          feedHandlers={feedHandlers}
          armFocusFloor={armFocusFloor}
          selectingFeed={selectingFeed}
        />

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

      <AppDialogs
        records={records}
        review={review}
        selection={selection}
        dialogs={dialogs}
        lens={lens}
        session={session}
        toaster={toaster}
        prefs={prefs}
        views={views}
        scope={scope}
        semantics={semantics}
        subjects={subjects}
        reviewing={reviewing}
        filtering={filtering}
        places={places}
        bulk={bulk}
        storage={storage}
        auth={auth}
        tagging={tagging}
        backup={backup}
        dropToLogin={dropToLogin}
        revealMemo={revealMemo}
        lazyDialogFailed={lazyDialogFailed}
        visibleSelectedCount={visibleSelectedCount}
      />
    </div>
  );
}
