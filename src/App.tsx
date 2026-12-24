import {
  ArrowDownUp,
  Brain,
  Calendar,
  CalendarRange,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Home,
  ListChecks,
  Loader2,
  Menu as MenuIcon,
  NotebookPen,
  Pin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tags,
  Trash2,
  X
} from "lucide-react";
import { Component, lazy, memo as reactMemo, startTransition, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChangePasscode } from "./components/ChangePasscode";
import { RecoveryCodeDialog } from "./components/RecoveryCodeDialog";
import { UpgradeScreen } from "./components/UpgradeScreen";
import { BulkTagDialog } from "./components/BulkTagDialog";
import { ComposeFab } from "./components/ComposeFab";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Crumbs } from "./components/Crumbs";
import { ReviewActions, ReviewBanner, ReviewContext, ReviewFinish, ReviewSeenMark, reviewFinishTitle } from "./components/DailyReview";
import { Editor, type ComposerControl, type EditDraft, type EditHandle, type EditorSubmission } from "./components/Editor";
import { FilterChip } from "./components/FilterChip";
import { Lightbox } from "./components/Lightbox";
import { LiveIcon } from "./components/LiveIcon";
import { LoginScreen } from "./components/LoginScreen";
import { MemoCard, rippleSelectRange, SelectRingStagger } from "./components/MemoCard";
import { Menu } from "./components/Menu";
import { PromptDialog } from "./components/PromptDialog";
import { RelatedMemosDialog } from "./components/RelatedMemosDialog";
import { RollingCount, RollingText } from "./components/RollingText";
import { FeedEnd } from "./components/FeedEnd";
import { FeedFoot } from "./components/FeedFoot";
import { ScrollTopButton } from "./components/ScrollTopButton";
import { FACET_ROWS, SearchFilter, type FilterOpenTarget } from "./components/SearchFilter";
import { useSearchJump, type JumpRow } from "./components/SearchJump";
import { SendStatus, sendStatusLabel, sendStatusTone, type SendStatusKind } from "./components/SendStatus";
import { ShortcutsSheet } from "./components/ShortcutsSheet";
import { Sidebar } from "./components/Sidebar";
import { SwapText } from "./components/SwapText";
import { SyncNotice } from "./components/SyncNotice";
import { useTip } from "./components/Tip";
import { bindAnchored, isTruncated } from "./components/truncationTip";
import { MODAL_EXEMPT_ATTR, useModalA11y } from "./hooks/useModalA11y";
import { useDrawerEdgeSwipe } from "./hooks/useDrawerEdgeSwipe";
import { useDrawerSwipe } from "./hooks/useDrawerSwipe";
import { useKeyboardInset } from "./hooks/useKeyboardInset";
import { useBottomSheetUp, useLayer, useLayersUp } from "./hooks/useLayer";
import { useReducedMotion } from "./hooks/useReducedMotion";
import { useReviewSeen } from "./hooks/useReviewSeen";
import { useSearchHighlight } from "./hooks/useSearchHighlight";
import { useTopbarTuck } from "./hooks/useTopbarTuck";
import { useOutbox } from "./hooks/useOutbox";
import { useSemanticSearch } from "./hooks/useSemanticSearch";
import {
  AuthRequiredError,
  ApiError,
  batchMemos,
  bootstrap,
  createMemo,
  emptyTrash,
  exportData,
  getAuthStatus,
  getStorageReport,
  importDataInChunks,
  isSessionRevoked,
  isTransientImportFailure,
  lastAuthLossWasRevocation,
  login,
  logout,
  pinTag,
  purgeMemo,
  recoverNotebook,
  removeTag,
  renameTag,
  restoreMemo,
  setupPassword,
  trashMemo,
  updateMemo,
  type BootstrapResponse,
  type MemoBatchFailure,
  type UnrestorableMemos,
  type NotebookMode,
  type PasscodeKind
} from "./lib/api";
import { BackupFormatError, inspectBackup, readBackupItems } from "./lib/backupFile";
import { startBoot, type BootStart } from "./lib/boot";
import { adoptCacheKey, forgetCacheKey, invalidateSnapshot, openSnapshot, saveSnapshot } from "./lib/cache";
import { dateFormat, dateKey, formatDayLabel, formatTime } from "./lib/dates";
import { layoutRect } from "./lib/feedBoxes";
import { forgetFolds } from "./lib/foldMemory";
import { advanceFeedWindow, feedWindowCap, filterPreservingId, type FeedWindow } from "./lib/feedSafety";
import { EASE, EASE_OUT, EXIT_MS, T_ENTER, T_FAST } from "./lib/motion";
import { useI18n } from "./lib/i18n";
import { peekImage, pruneImageCache } from "./lib/imageCache";
import { announce, mountLiveRegions } from "./lib/liveAnnouncer";
import { clearLocalDeviceData } from "./lib/logoutCleanup";
import { splitTaskLine } from "./lib/markdown";
import { useModelDownloadPhase } from "./lib/modelDownload";
import { storedModelState } from "./lib/modelLoader";
import { memoMatchesSubmittedDraft } from "./lib/memoRecovery";
import { MAX_CONTENT_CHARS } from "./lib/memoRules";
import { captureFeedPlace, createNavStore, isLayerState, isRootLens, lensesEqual, navIdOf, restoreFeedPlace, ROOT_LENS, SCROLL_JUMP_EVENT, type NavLens, type NavPlace, type NavStore } from "./lib/navHistory";
import { layerCount, standingLayers, topLayer } from "./lib/layerStack";
import { applyOptimisticLayer, withOptimistic, withoutPatch, withPatch, type OptimisticLayer, type OptimisticPatch } from "./lib/optimisticMemos";
import { RECENT_SEARCHES_KEY, forgetSearch, loadRecentSearches, persistRecentSearches, rememberSearch } from "./lib/recentSearches";
import { freshImages, optimisticMemo, sendStatesOf, unsentMemos, type OutboxEntry, type SendState } from "./lib/outbox";
import type { OutboxDeps, OutboxVoice } from "./lib/outboxQueue";
import {
  buildReviewDay,
  clearReviewDay,
  DEFAULT_REVIEW_SETTINGS,
  loadReviewDay,
  loadReviewSettings,
  persistReviewDay,
  persistReviewSettings,
  removeReviewSettingsTag,
  renameReviewSettingsTag,
  reviewDayStarved,
  reviewDayValid,
  reviewFingerprint,
  SETTINGS_KEY as REVIEW_SETTINGS_KEY,
  type ReviewDay,
  type ReviewSettings
} from "./lib/review";
import {
  eligibleReviewMemos,
  HIDDEN_KEY as REVIEW_HIDDEN_KEY,
  loadReviewHidden,
  loadReviewSeen,
  NO_REVIEW_SEEN,
  persistReviewHidden,
  persistReviewSeen,
  reviewBreakdown,
  reviewPickOf,
  SEEN_KEY as REVIEW_SEEN_KEY,
  withReviewSeen,
  type ReviewPick,
  type ReviewSeen
} from "./lib/review";
import {
  SAVED_FILTERS_LIMIT,
  STORAGE_KEY as SAVED_FILTERS_KEY,
  loadSavedFilters,
  persistSavedFilters,
  removeSavedFiltersForTag,
  renameSavedFilterTags,
  type SavedFilter
} from "./lib/savedFilters";
import {
  EMPTY_FILTERS,
  facetsOf,
  filtersEqual,
  hasActiveFilters,
  hybridSearchScore,
  memoMatchesFilters,
  memoMatchesQuery,
  memoMatchesSearchScope,
  parseSearchQuery,
  queryIsEmpty,
  type FacetKey,
  type FeedFilters
} from "./lib/search";
import { searchNeedles } from "./lib/searchHighlight";
import { selectionRange, selectionWithinVisibleIds, withSelectionRange } from "./lib/selection";
import { memoVectorsOf, recommendTags } from "./lib/semanticNeighbors";
import { globalShortcutOf, isTextEntry, isUndoLabel, revealComposer } from "./lib/shortcuts";
import { countsByDay, dayKeyOf } from "./lib/stats";
import { feedQueryForStatsDrilldown, memoMatchesStatsDrilldown, statsDrilldownLabel, type StatsDrilldown } from "./lib/statsDrilldown";
import { useSnapshotWriterLease } from "./lib/snapshotWriter";
import { applySyncDelta, createSyncState, memosOf, purgedOf, tagsOfState, type PurgedMemo, type SyncState } from "./lib/syncState";
import { flattenTags } from "./lib/tagJump";
import { refusalOf, tagRewriteBlockers } from "./lib/tagRewriteBlockers";
import { buildTagTree, inheritTagContext, isValidTagPath, tagMatches, tagRenamePathsOverlap, tagsByRecentUse, tagsOf, type TagNode } from "./lib/tags";
import { applyTaskFlips, freshestTaskMemo, type TaskFlipQueue } from "./lib/taskFlips";
import { startToastSwipe, toastSwipeDirection } from "./lib/toastSwipe";
import { applyTheme, loadTheme, type ThemeChoice } from "./lib/theme";
import type { LightboxItem, Memo, SortKey, TagMeta } from "./lib/types";
import { useSync } from "./lib/useSync";
import { createFeedMotion, type Departure, type FeedIntent } from "./lib/feedMotion";
import { downloadBlob } from "./lib/download";
import type { RenameUndo } from "./lib/tagOps";
import { connectNotebook } from "./lib/notebook";
import { forgetAccessKeys, syncAccessShares } from "./lib/accessKeys";
import { lockVault, openedVault } from "./lib/vault";
import { refreshWorkspace, unlockWorkspace } from "./lib/workspaceStorage";
import { withViewTransition } from "./lib/viewTransition";
import { DEMO_MODE } from "./lib/demo";

/** `upgrade`: signed in to a notebook the server can still read, which this app encrypts before it opens. */
type Phase = "checking" | "error" | "login" | "upgrade" | "ready";

/** The session is good, but the server holds this notebook in a form it can read: encrypt it first. */
const needsUpgrade = (cause: unknown) => cause instanceof ApiError && cause.code === "E2EE_SETUP_REQUIRED";

/** Cold-start pages still arriving after the first one rendered. */
interface BootstrapLoad {
  /** Memos at the frozen cursor, from the first page; null if unknown. */
  total: number | null;
  /** Pages keep failing; the next attempt resumes from the same cursor. */
  failed: boolean;
}

interface BootstrapJob {
  after: string;
  snapshot: number;
  syncEpoch: string;
  failures: number;
  timer: number;
  running: boolean;
}

/** Retries of a failed background page; the notice says so from the second miss. */
const BOOTSTRAP_RETRY_MAX_MS = 30_000;
const BOOTSTRAP_FAILED_AFTER = 2;

type View = "memos" | "trash" | "review";

interface ToastAction {
  label: string;
  /**
   * `missed`, for an action that moves focus: call it if focus went nowhere
   * after all (Show found no card to reveal), and the stack hands focus back
   * as it does for any other action.
   */
  run: (missed?: () => void) => void;
  /** The action moves focus itself (e.g. Show revealing a hidden card): don't hand focus back to the previous element. */
  movesFocus?: boolean;
}

interface ToastState {
  id: number;
  text: string;
  /**
   * A count that keeps changing (a running export's progress). It is shown
   * after the text in tabular figures and kept out of the live region, so
   * the status is announced once instead of on every update.
   */
  detail?: string;
  tone: "info" | "error";
  /** One verb the toast offers — Undo, mostly. Runs once, then dismisses. */
  action?: ToastAction;
  /** Plays the exit animation before the node unmounts. */
  leaving?: boolean;
  /** Outbox memo id for a hidden-view send toast, so live outbox state drives <SendStatus>. */
  sendId?: string;
  /** Send lifecycle state rendered by <SendStatus> (kept once settled to "sent"). */
  sendStatus?: SendStatusKind;
  /** True once this toast has spoken through <SendStatus>, so revisions keep crossfading smoothly. */
  sendToast?: boolean;
}

interface ToastOptions {
  action?: ToastAction;
  detail?: string;
  /** Overrides the length-derived stay, in ms. */
  duration?: number;
  sendId?: string;
  sendStatus?: SendStatusKind;
}

/** Toasts up at once; past this the oldest steps off. */
const TOAST_LIMIT = 3;
/** A progress toast stays until its work ends (the longest setTimeout delay). */
const STICKY_TOAST_MS = 2_147_483_647;
const TOAST_LEAVE_MS = EXIT_MS;

/**
 * How long a toast stays: a reading pace for its length, with floors for an
 * error (it has to be read, not glimpsed) and for anything offering an
 * action (the hand needs time to reach it). Hovering or focusing the stack
 * holds every toast where it is.
 */
function toastDuration(text: string, tone: "info" | "error", hasAction: boolean): number {
  const reading = 2_600 + Math.max(0, text.length - 32) * 40;
  const floor = hasAction ? 6_000 : tone === "error" ? 5_000 : 0;
  return Math.min(10_000, Math.max(floor, reading));
}

interface ToastStackProps {
  toasts: ToastState[];
  /** Live send states from the outbox, so hidden-view send toasts track state changes through <SendStatus>. */
  sendStates?: ReadonlyMap<string, SendState>;
  dismissLabel: string;
  /** Names the stack's landmark ("Notifications"). */
  regionLabel: string;
  onDismiss: (id: number) => void;
  /**
   * Hold or release the clocks: the pointer resting on the stack and focus
   * inside it are separate holds, so the pointer leaving never restarts the
   * clock while the keyboard still sits on an Undo.
   */
  onHold: (reason: "pointer" | "focus", held: boolean) => void;
}

/**
 * The toasts, newest at the bottom so a toast already up never moves when
 * another lands. An error carries a mark; text and weight say what happened
 * — the tone is carried by the mark and the hairline, not by recolouring the
 * sentence. Screen readers hear each toast through the app's standing live
 * regions (showToast announces it), so the visible stack is a labelled
 * landmark rather than a live region inserted along with its text.
 *
 * The stack sits at the end of the page, a whole feed of Tab stops away from
 * where an Undo is wanted. F6 jumps to the newest action while one is up;
 * F6 or Escape inside the stack hands focus back to where it came from, as
 * does using one of its buttons.
 */
function ToastStack({ toasts, sendStates, dismissLabel, regionLabel, onDismiss, onHold }: ToastStackProps) {
  const stackRef = useRef<HTMLDivElement>(null);
  // Where focus stood before it entered the stack.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // Toasts flicked away: they leave from where the finger let go, unclipped.
  const swipedRef = useRef(new Set<number>());
  const moveAnimRef = useRef<Animation | null>(null);
  const sheetUp = useBottomSheetUp();
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    for (const id of swipedRef.current) if (!toasts.some((toast) => toast.id === id)) swipedRef.current.delete(id);
  }, [toasts]);
  const hasAction = toasts.some((toast) => toast.action && !toast.leaving);

  function handBackFocus() {
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected && !target.inert) target.focus({ preventScroll: true });
    else if (stackRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  // A toast dismissed from elsewhere (the cap, a notice replacing itself, a
  // finished export) can be the one holding focus: hand it back as it starts
  // to leave, before its buttons go and drop focus to <body> — and with it a
  // focus hold no blur would ever release.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof Element && active.closest(".toast.is-leaving") && stackRef.current?.contains(active)) handBackFocus();
  }, [toasts]);
  // The stack unmounts with its last toast, under a resting pointer that
  // never sees a pointerleave: its holds go with it.
  const empty = toasts.length === 0;
  useEffect(() => {
    if (!empty) return;
    onHold("pointer", false);
    onHold("focus", false);
  }, [empty, onHold]);
  // A phone's bottom stack rides above the on-screen keyboard (app.css).
  useKeyboardInset(stackRef, !empty);
  // On phones, opening or closing a bottom sheet flips the stack between the
  // bottom and top edges (data-edge, app.css). Measuring before flipping and
  // gliding on `translate` (or dissolving under reduced motion) moves existing
  // toasts smoothly without changing their `animation-name` or replaying toast-in.
  useLayoutEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    const nextEdge = sheetUp ? "top" : "bottom";
    const prevEdge = stack.dataset.edge;
    if (prevEdge === nextEdge) return;
    const before = prevEdge ? stack.getBoundingClientRect() : null;
    moveAnimRef.current?.cancel();
    moveAnimRef.current = null;
    stack.dataset.edge = nextEdge;
    if (!before || before.height === 0) return;
    const after = stack.getBoundingClientRect();
    const dy = before.top - after.top;
    if (Math.abs(dy) < 2 || typeof stack.animate !== "function") return;
    moveAnimRef.current = reducedMotion
      ? stack.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T_FAST, easing: EASE })
      : stack.animate([{ translate: `0 ${dy}px` }, { translate: "0 0px" }], { duration: T_ENTER, easing: EASE_OUT });
  }, [sheetUp, empty, reducedMotion]);
  useEffect(() => () => moveAnimRef.current?.cancel(), []);
  // At a phone's bottom edge the stack shares the corner with the new-memo
  // button, which rides above it: the stack's height (plus a gap) goes on
  // its parent as --toast-lift, inherited down to the button, and follows a
  // leaving toast's slot as it closes. While a bottom sheet sends the stack
  // to the top edge, the bottom corner is clear again.
  useLayoutEffect(() => {
    const stack = stackRef.current;
    const host = stack?.parentElement;
    if (!stack || !host) return;
    const publish = () => {
      const height = sheetUp ? 0 : stack.getBoundingClientRect().height;
      if (height > 0) host.style.setProperty("--toast-lift", `${Math.ceil(height) + 8}px`);
      else host.style.removeProperty("--toast-lift");
    };
    publish();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(publish) : null;
    observer?.observe(stack);
    return () => {
      observer?.disconnect();
      host.style.removeProperty("--toast-lift");
    };
  }, [empty, sheetUp]);

  useEffect(() => {
    if (!hasAction) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "F6" || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      const stack = stackRef.current;
      // The stack stays live over an open dialog (MODAL_EXEMPT_ATTR), so F6
      // reaches a toast's Undo from inside one; only a stack made inert by
      // something else leaves F6 to the browser.
      if (!stack || stack.inert || stack.closest("[inert]")) return;
      event.preventDefault();
      if (stack.contains(document.activeElement)) {
        handBackFocus();
        return;
      }
      const target = [...stack.querySelectorAll<HTMLElement>(".toast:not(.is-leaving) .toast-action")].at(-1);
      if (!target) return;
      const active = document.activeElement;
      returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
      target.focus({ preventScroll: true });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasAction]);

  if (toasts.length === 0) return null;
  // A used button leaves with its toast; focus goes back before it does
  // unless the action moves focus itself (Show revealing a hidden card).
  const settle = (id: number, skipReturnFocus = false) => {
    if (skipReturnFocus) returnFocusRef.current = null;
    onDismiss(id);
    if (!skipReturnFocus && stackRef.current?.contains(document.activeElement)) handBackFocus();
  };
  return (
    <div
      ref={stackRef}
      className="toast-stack"
      // Not isolated by an open dialog: its Undo, its dismiss button and the
      // hover that holds its clock work over the dialog, and a click on a
      // toast never falls through to the scrim.
      {...{ [MODAL_EXEMPT_ATTR]: "" }}
      role="region"
      aria-label={regionLabel}
      onPointerEnter={() => onHold("pointer", true)}
      onPointerLeave={() => onHold("pointer", false)}
      onFocus={(event) => {
        const from = event.relatedTarget;
        if (from instanceof HTMLElement && !event.currentTarget.contains(from)) returnFocusRef.current = from;
        onHold("focus", true);
      }}
      onBlur={(event) => {
        // Undo → × is still inside: the hold stays.
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        onHold("focus", false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        handBackFocus();
      }}
    >
      {toasts.map((toast) => {
        const liveSendState = toast.sendId ? sendStates?.get(toast.sendId) : undefined;
        const sendStatus = liveSendState ?? toast.sendStatus;
        const tone = sendStatus ? sendStatusTone(sendStatus) : toast.tone;
        return (
          <div key={toast.id} className={`toast-slot${toast.leaving ? " is-leaving" : ""}${toast.leaving && swipedRef.current.has(toast.id) ? " is-swiped" : ""}`}>
            <div className="toast-clip">
              <div
                className={`toast${tone === "error" ? " is-error" : ""}${toast.leaving ? " is-leaving" : ""}`}
                // Any toast, Undo or not, can be flicked away on a touch screen
                // — toward the edge the stack sits at (up on wide screens, down
                // at a phone's bottom) — the only way to clear an action-less
                // one early.
                onPointerDown={(event) => {
                  if (toast.leaving) return;
                  startToastSwipe(
                    event.nativeEvent,
                    event.currentTarget,
                    () => {
                      swipedRef.current.add(toast.id);
                      settle(toast.id);
                    },
                    toastSwipeDirection(stackRef.current)
                  );
                }}
              >
                {toast.sendToast || sendStatus ? (
                  <SendStatus surface="toast" state={sendStatus ?? null} overrideText={toast.text} overrideTone={toast.tone} />
                ) : (
                  <>
                    {tone === "error" ? <CircleAlert size={15} className="toast-mark" aria-hidden="true" /> : null}
                    <span className="toast-text">
                      {toast.text}
                      {toast.detail ? (
                        <span className="toast-detail" aria-hidden="true">
                          {" "}
                          {toast.detail}
                        </span>
                      ) : null}
                    </span>
                  </>
                )}
                {toast.action ? <span className="toast-rule" aria-hidden="true" /> : null}
                {toast.action ? (
                  <button
                    type="button"
                    className="toast-action"
                    aria-keyshortcuts="F6"
                    onClick={() => {
                      const movesFocus = Boolean(toast.action?.movesFocus);
                      let missed: (() => void) | undefined;
                      if (movesFocus) {
                        // The action takes focus on (a revealed card), so the
                        // stack doesn't hand it back now — but keeps where it
                        // came from, for when the action finds nothing to take
                        // it to and focus would sit on <body>.
                        const back = returnFocusRef.current;
                        returnFocusRef.current = null;
                        missed = () => {
                          const active = document.activeElement;
                          const stranded = !active || active === document.body || !active.isConnected || stackRef.current?.contains(active);
                          if (!stranded) return;
                          if (back?.isConnected && !back.inert && !back.closest("[inert]")) back.focus({ preventScroll: true });
                          else if (active instanceof HTMLElement && stackRef.current?.contains(active)) active.blur();
                        };
                      }
                      toast.action?.run(missed);
                      settle(toast.id, movesFocus);
                    }}
                  >
                    {toast.action.label}
                  </button>
                ) : null}
                {toast.action || tone === "error" ? (
                  <button type="button" className="toast-dismiss" aria-label={dismissLabel} onClick={() => settle(toast.id)}>
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Frames to keep re-aiming a revealed card while content-visibility cards above it settle. */
const REVEAL_SETTLE_FRAMES = 6;
const REVEAL_INTERRUPTS: readonly (keyof WindowEventMap)[] = ["wheel", "touchstart", "keydown", "mousedown"];

/**
 * Scroll a revealed feed slot to the centre of the viewport below the sticky
 * topbar using a controlled per-frame glide + settling re-aim, rather than
 * native smooth scroll (which scroll anchoring cuts short as content-visibility
 * cards above materialize). Honours prefers-reduced-motion, dispatches
 * SCROLL_JUMP_EVENT for topbar chrome, and yields immediately to reader input.
 */
function scrollRevealedSlot(slot: HTMLElement): () => void {
  const targetY = (): number => {
    const band = Math.max(0, document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0);
    const rect = layoutRect(slot);
    const available = Math.max(0, window.innerHeight - band);
    const desiredTop = band + Math.max(16, (available - rect.height) / 2);
    const raw = Math.max(0, window.scrollY + rect.top - desiredTop);
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return maxScroll > 0 ? Math.min(raw, maxScroll) : raw;
  };

  window.dispatchEvent(new Event(SCROLL_JUMP_EVENT));
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let frame = 0;
  let cancelled = false;
  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    for (const type of REVEAL_INTERRUPTS) window.removeEventListener(type, stop);
  };
  for (const type of REVEAL_INTERRUPTS) window.addEventListener(type, stop, { once: true, passive: true });

  const runSettle = () => {
    let settled = 0;
    const step = () => {
      frame = 0;
      if (cancelled || !slot.isConnected) {
        stop();
        return;
      }
      const goal = targetY();
      if (Math.abs(goal - window.scrollY) > 1) window.scrollTo(0, goal);
      if (++settled < REVEAL_SETTLE_FRAMES) frame = window.requestAnimationFrame(step);
      else stop();
    };
    frame = window.requestAnimationFrame(step);
  };

  const initialGoal = targetY();
  if (reduced || Math.abs(initialGoal - window.scrollY) <= 1) {
    window.scrollTo(0, initialGoal);
    runSettle();
    return stop;
  }

  // Far trips jump within a couple viewports first so we never materialize
  // hundreds of off-screen content-visibility cards mid-flight.
  const maxGlide = Math.max(1, window.innerHeight) * 2.5;
  const initialDistance = initialGoal - window.scrollY;
  let startY = window.scrollY;
  if (Math.abs(initialDistance) > maxGlide) {
    startY = initialGoal - Math.sign(initialDistance) * maxGlide;
    window.scrollTo(0, startY);
  }

  const duration = Math.min(320, Math.max(180, 150 + 70 * Math.log10(Math.max(1, Math.abs(initialGoal - startY) / 100))));
  const startedAt = performance.now();
  let lastNow = startedAt;
  const glide = (now: number) => {
    frame = 0;
    if (cancelled || !slot.isConnected) {
      stop();
      return;
    }
    const goal = targetY();
    const dt = now - lastNow;
    lastNow = now;
    const t = dt > 250 ? 1 : Math.min(1, Math.max(0, (now - startedAt) / duration));
    if (t >= 1) {
      window.scrollTo(0, goal);
      runSettle();
      return;
    }
    const eased = 1 - (1 - t) ** 3;
    window.scrollTo(0, startY + (goal - startY) * eased);
    frame = window.requestAnimationFrame(glide);
  };
  frame = window.requestAnimationFrame(glide);
  return stop;
}

/**
 * Focus that a commit took away: still on <body>, on a node the commit
 * removed, or on one it made inert (a card's controls under its select
 * overlay) or disabled.
 */
function focusStranded(was: Element | null): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return true;
  if (active !== was) return false;
  return !active.isConnected || active.closest("[inert]") !== null || active.matches(":disabled");
}

/**
 * Where focus goes when the select toolbar leaves from under it: the control
 * the mode is entered from, in order — the location pill (memos), Trash's
 * Select, else Trash's ⌂ (the Select went with the last trashed memo).
 */
const LOCATION_FOCUS = [".loc-trigger", ".trash-select-button", ".view-trail .crumb-home"];

function focusLocation(): void {
  for (const selector of LOCATION_FOCUS) {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) continue;
    target.focus({ preventScroll: true });
    return;
  }
}

interface PendingBatchTag {
  /** Which entry point armed it — the selection toolbar or one card's menu. */
  scope: "selection" | "memo";
  tag: string;
  changed: Memo[];
  retryIds: string[];
  failedCount: number;
  firstFailure: string | null;
  alreadyTagged: number;
  targetCount: number;
}

const SORT_KEYS: SortKey[] = ["created-desc", "created-asc", "updated-desc", "updated-asc"];
const EMPTY_TAGS: string[] = [];
const NO_REVIEW_IDS: readonly string[] = [];

const SORT_COMPARATORS: Record<SortKey, (a: Memo, b: Memo) => number> = {
  "created-desc": (a, b) => b.createdAt.localeCompare(a.createdAt),
  "created-asc": (a, b) => a.createdAt.localeCompare(b.createdAt),
  "updated-desc": (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  "updated-asc": (a, b) => a.updatedAt.localeCompare(b.updatedAt)
};

function loadSortKey(): SortKey {
  const stored = localStorage.getItem("memo-sort");
  return SORT_KEYS.includes(stored as SortKey) ? (stored as SortKey) : "created-desc";
}

/** A line heading a run of cards: the pinned ones, the rest after them, or what meaning alone found. */
type FeedLeadKind = "pinned" | "rest" | "related";

interface MemoSlotProps {
  /** The card's key, `memo-<id>`, written to data-vt. */
  vtName: string | undefined;
  /** A semantic-only row held from the previous query's ranking (data-stale). */
  stale?: boolean;
  /** The last pinned card: the unpinned ones start a beat further down. */
  pinEnd?: boolean;
  children: ReactNode;
}

/**
 * Feed slot. It plays no motion of its own: the feed's motion layer
 * (lib/feedMotion.ts) watches the feed and gives a slot its entrance when it
 * mounts outside a change that moves it some other way.
 *
 * data-vt holds the card's key — `memo-<id>` — by which the motion layer,
 * the reading place (navHistory) and search highlights find the slot. A
 * send's morph names the landed slot inline, for that morph only
 * (landCreated).
 */
function MemoSlot({ vtName, stale, pinEnd, children }: MemoSlotProps) {
  return (
    <div className="memo-slot" data-vt={vtName} data-stale={stale ? "" : undefined} data-pin-end={pinEnd ? "" : undefined}>
      {children}
    </div>
  );
}

/**
 * The line heading a run of cards — "Pinned · 2" and, after the pins,
 * "Others · 40"; or where meaning's finds begin — as a feed row of its own,
 * before the run's first card. Both pin runs are named, so the beat between
 * them reads as two groups, not as a card gone missing. It is not
 * that card's: pinning one from the middle of the list slides the card in
 * under a heading that stays put while its figure rolls, rather than the
 * heading vanishing with the old first card and arriving with the new one.
 * The motion layer moves it with the cards (lib/chromeMotion.ts, the row
 * model). A real heading: a screen reader's way between the runs. The
 * page's own headings start at the dialogs' h2, so these are h2 as well.
 */
function FeedLead({ kind, count, query }: { kind: FeedLeadKind; count: number; query: string }) {
  const { formatNumber, tr } = useI18n();
  if (kind === "related") {
    return (
      <h2 className="feed-lead is-related">
        <span className="feed-lead-text">{tr(`Related by meaning — these don’t contain “${query}”`, `下面是意思相近、但没有出现「${query}」的`)}</span>
        <span className="feed-lead-rule" aria-hidden="true" />
      </h2>
    );
  }
  if (kind === "rest") {
    return (
      <h2 className="feed-lead is-rest">
        <span className="feed-lead-text">
          <span className="sr-only">{tr(`Others · ${formatNumber(count)}`, `其余 · ${formatNumber(count)}`)}</span>
          <span aria-hidden="true">
            {tr("Others · ", "其余 · ")}
            <RollingText value={count} />
          </span>
        </span>
      </h2>
    );
  }
  return (
    <h2 className="feed-lead is-pinned">
      <Pin size={12} aria-hidden="true" />
      <span className="feed-lead-text">
        {/* The figure rolls; the heading is read from a plain copy. */}
        <span className="sr-only">{tr(`Pinned · ${formatNumber(count)}`, `已置顶 · ${formatNumber(count)}`)}</span>
        <span aria-hidden="true">
          {tr("Pinned · ", "已置顶 · ")}
          <RollingText value={count} />
        </span>
      </span>
    </h2>
  );
}

/**
 * A removal unmounts the focused card — its ⋯ got focus back from the menu —
 * and would drop focus to <body>, sending a keyboard reader back to the top
 * of the page. Call before the change: the returned function, run once the
 * DOM holds the new state, moves focus to the next surviving card's ⋯ (else
 * the previous one's; else, for a keyboard reader, the composer; else the
 * location pill). A no-op when focus was not inside a card or survived the
 * change — unless the card itself survived far away: name the memo the
 * change is about, pass where it went (lib/feedMotion's departure, "up" or
 * "down"), and focus inside that card stays at the reader's place, on the
 * card that took the moved one's, as a save that re-sorts a card does
 * (handleSaveEdit). Left on the moved card, the next Tab would scroll the
 * reader off to it.
 */
function holdFeedFocus(memoId?: string): (departed?: Departure) => void {
  const active = document.activeElement;
  const slot = active instanceof HTMLElement ? active.closest<HTMLElement>(".memo-slot") : null;
  if (!active || !slot) return () => undefined;
  // A tap must not land in the composer and raise the on-screen keyboard.
  let keyboard = false;
  try {
    keyboard = active.matches(":focus-visible");
  } catch {
    keyboard = false;
  }
  const neighbours: Element[] = [];
  for (let next = slot.nextElementSibling; next; next = next.nextElementSibling) neighbours.push(next);
  for (let previous = slot.previousElementSibling; previous; previous = previous.previousElementSibling) neighbours.push(previous);
  const own = memoId !== undefined && slot.dataset.vt === `memo-${memoId}`;
  return (departed) => {
    const moved = own && (departed === "up" || departed === "down") && slot.contains(document.activeElement);
    if (!moved && active.isConnected && document.activeElement === active) return;
    const survivor = neighbours.find((element) => element.isConnected && element.classList.contains("memo-slot"));
    const target =
      survivor?.querySelector<HTMLElement>(".memo-menu-trigger:not([tabindex='-1'])") ??
      (keyboard ? document.querySelector<HTMLElement>(".composer:not([hidden]) textarea") : null) ??
      document.querySelector<HTMLElement>(".loc-trigger");
    target?.focus({ preventScroll: true });
  };
}

/** How many feed rows render before the scroll sentinel asks for more. */
const FEED_PAGE = 80;

/** Above this many memos a batch move to Trash asks once (naming the count)
 * before it runs; at or below it the toast's Undo is the safety net. */
const BATCH_TRASH_CONFIRM_AT = 20;

/** At or under this many rows the feed renders every card for real instead
 * of letting content-visibility hold unvisited slots at their estimated
 * height. A small list — a tag with a handful of memos — must report its
 * true height: placeholder estimates run about double a typical text card,
 * so a 16-memo tag promised five screens of scroll and delivered three,
 * with the difference materializing away under the reader. Rendering a
 * couple dozen cards outright costs nothing; the skip optimization exists
 * for hundred-row feeds, which stay above this line. */
const SMALL_FEED = 24;

/** Stable per-App action surface — what keeps FeedItem memoization honest. */
/* Dialogs opened on demand ship as their own chunks, fetched in idle time
   after start-up so opening one stays instant. */
const lazyLoaders = {
  share: () => import("./components/ShareDialog"),
  stats: () => import("./components/StatsModal"),
  storage: () => import("./components/StorageModal"),
  access: () => import("./components/AccessModal"),
  review: () => import("./components/ReviewSettingsModal"),
  model: () => import("./components/ModelSettingsModal")
};
const ShareDialog = lazy(() => lazyLoaders.share().then((module) => ({ default: module.ShareDialog })));
const StatsModal = lazy(() => lazyLoaders.stats().then((module) => ({ default: module.StatsModal })));
const StorageModal = lazy(() => lazyLoaders.storage().then((module) => ({ default: module.StorageModal })));
const AccessModal = lazy(() => lazyLoaders.access().then((module) => ({ default: module.AccessModal })));
const ReviewSettingsModal = lazy(() => lazyLoaders.review().then((module) => ({ default: module.ReviewSettingsModal })));
const ModelSettingsModal = lazy(() => lazyLoaders.model().then((module) => ({ default: module.ModelSettingsModal })));

function prefetchLazyDialogs(): () => void {
  const run = () => {
    for (const load of Object.values(lazyLoaders)) void load().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 5_000 });
    return () => window.cancelIdleCallback(id);
  }
  const timer = window.setTimeout(run, 2_000);
  return () => window.clearTimeout(timer);
}

/** Suspense for one lazy dialog, plus a catch for a chunk that failed to
    load (offline, or a deploy replaced it): the dialog stays closed and
    onFail says so, instead of the error unmounting the app. */
class LazyDialog extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense>;
  }
}

/** Stable wrappers around a ref of handlers: same identities for the life of
    the component, each call forwarding to the latest closure. */
function stableHandlers<T extends Record<string, (...args: never[]) => unknown>>(ref: { current: T }): T {
  const out: Record<string, (...args: unknown[]) => unknown> = {};
  for (const key of Object.keys(ref.current)) {
    out[key] = (...args) => (ref.current[key] as unknown as (...args: unknown[]) => unknown)(...args);
  }
  return out as unknown as T;
}

interface FeedHandlers {
  startEdit: (id: string) => void;
  cancelEdit: (draft: EditDraft | null) => void;
  saveEdit: (memo: Memo, data: EditorSubmission) => Promise<boolean>;
  acceptEditConflict: (id: string) => void;
  togglePin: (memo: Memo) => void;
  addTag: (memo: Memo) => void;
  copy: (memo: Memo) => void;
  share: (memo: Memo) => void;
  trash: (memo: Memo) => void;
  restore: (memo: Memo) => void;
  purge: (memo: Memo) => void;
  pickTag: (path: string) => void;
  openImage: (items: LightboxItem[], index: number) => void;
  /** `extend`: a shift-click, which takes the range from the last pick. */
  toggleSelect: (memo: Memo, extend?: boolean) => void;
  /** Enter select mode from one card's ⋯ menu, that card already picked. */
  selectFrom: (memo: Memo) => void;
  toggleTask: (memo: Memo, lineKey: number, checked: boolean) => void;
  /** The open edit's text after each change, held in memory for a re-login. */
  editDraftChange: (memoId: string, content: string) => void;
  /** The open edit's handle (Editor, onHandle), given as it opens and taken back as it goes. */
  editHandle: (memoId: string, handle: EditHandle, open: boolean) => void;
  /** A toast the inline editor raises on its own (an image removed, with Undo). */
  notice: (text: string, action?: ToastAction) => void;
  /** Daily review's "Not again": out of today's list, never drawn again here. */
  hideFromReview: (memo: Memo) => void;
  /** The memos closest in meaning to this one (Related memos). */
  related: (memo: Memo) => void;
  /** An unsent memo's own actions (the outbox): back into the composer, again, away. */
  takeBack: (memo: Memo) => void;
  retrySend: (memo: Memo) => void;
  discardUnsent: (memo: Memo) => void;
}

interface FeedItemProps {
  memo: Memo;
  variant: "normal" | "trash";
  knownTags: string[];
  editing: boolean;
  savingEdit: boolean;
  editConflict: boolean;
  /** A discarded edit being reopened by its toast's Undo. */
  editDraft: EditDraft | null;
  selecting: boolean;
  selected: boolean;
  /** The view has a select mode (memos, Trash) — offers ⋯ › Select. */
  canSelect: boolean;
  /** This memo's optimistic checkbox states (in-flight toggles), if any. */
  taskFlips: ReadonlyMap<number, boolean> | undefined;
  /** Text a held edit resumes with after a re-login. */
  resumeContent: string | undefined;
  /** A pin / trash / restore of this memo is in flight. */
  busy: boolean;
  /** Only here by the previous query's (stale) semantic ranking. */
  stale: boolean;
  /** Found by meaning alone: none of the query's words are in it. */
  related: boolean;
  /** Semantic search is on, so ⋯ (and a review card's row) offer Related memos. */
  relatable: boolean;
  /** The last pinned card (MemoSlot). */
  pinEnd: boolean;
  vtName: string | undefined;
  handlers: FeedHandlers;
  /** Daily review only: why the memo came back today. */
  reviewPick?: ReviewPick;
  /** Daily review only: the reader has seen this card today. */
  reviewSeen?: boolean;
  /** Still on its way to the server (the outbox). */
  sendState: SendState | undefined;
  /** An unsent memo the composer's draft keeps from going back into it. */
  recallBlocked: boolean;
}

/**
 * One memoized feed row. With `handlers` and `knownTags` held stable by App,
 * unrelated state changes (search keystrokes, toasts, dialogs, heartbeat
 * syncs) skip the entire feed — only rows whose memo or flags changed
 * re-render.
 */
const FeedItem = reactMemo(
  function FeedItem({ memo, variant, knownTags, editing, savingEdit, editConflict, editDraft, selecting, selected, canSelect, taskFlips, resumeContent, busy, stale, related, relatable, pinEnd, vtName, handlers, reviewPick, reviewSeen, sendState, recallBlocked }: FeedItemProps) {
    // Only a memo with words has a vector to compare; one still on its way
    // to the server has none yet, and Trash is not searched.
    const showRelated = relatable && variant === "normal" && !sendState && memo.content.trim() !== "" ? () => handlers.related(memo) : undefined;
    return (
      <MemoSlot vtName={vtName} stale={stale} pinEnd={pinEnd}>
        <MemoCard
          memo={memo}
          variant={variant}
          knownTags={knownTags}
          editing={editing}
          savingEdit={savingEdit}
          editConflict={editConflict}
          editDraft={editDraft}
          selecting={selecting}
          selected={selected}
          related={related}
          pendingTaskFlips={taskFlips}
          resumeContent={resumeContent}
          onEditDraftChange={editing ? (content) => handlers.editDraftChange(memo.id, content) : undefined}
          onEditHandle={(handle, open) => handlers.editHandle(memo.id, handle, open)}
          onEditNotice={handlers.notice}
          busy={busy}
          onToggleSelect={(extend) => handlers.toggleSelect(memo, extend)}
          // An unsent card can't be picked: a long press on it must not
          // start (or restart) select mode with it.
          onSelect={canSelect && !sendState ? () => handlers.selectFrom(memo) : undefined}
          onStartEdit={() => handlers.startEdit(memo.id)}
          onCancelEdit={handlers.cancelEdit}
          onSaveEdit={(data) => handlers.saveEdit(memo, data)}
          onAcceptEditConflict={() => handlers.acceptEditConflict(memo.id)}
          onTogglePin={() => handlers.togglePin(memo)}
          onAddTag={() => handlers.addTag(memo)}
          onShowRelated={showRelated}
          onCopy={() => handlers.copy(memo)}
          onShare={() => handlers.share(memo)}
          onDelete={() => handlers.trash(memo)}
          onRestore={() => handlers.restore(memo)}
          onPurge={() => handlers.purge(memo)}
          onPickTag={handlers.pickTag}
          onOpenImage={handlers.openImage}
          onToggleTask={(lineKey, checked) => handlers.toggleTask(memo, lineKey, checked)}
          stampPrefix={reviewPick ? <ReviewContext pick={reviewPick} createdAt={memo.createdAt} /> : undefined}
          headMark={reviewPick ? <ReviewSeenMark seen={Boolean(reviewSeen)} /> : undefined}
          reviewActions={
            reviewPick
              ? ({ live, edit }) => (
                  <ReviewActions
                    live={live}
                    createdAt={memo.createdAt}
                    pinned={Boolean(memo.pinnedAt)}
                    busy={busy}
                    onHide={() => handlers.hideFromReview(memo)}
                    onTogglePin={() => handlers.togglePin(memo)}
                    onEdit={edit}
                    onRelated={showRelated}
                  />
                )
              : undefined
          }
          sendState={sendState}
          recallBlocked={recallBlocked}
          onTakeBack={() => handlers.takeBack(memo)}
          onRetrySend={() => handlers.retrySend(memo)}
          onDiscardUnsent={() => handlers.discardUnsent(memo)}
        />
      </MemoSlot>
    );
  },
  (prev, next) =>
    prev.memo === next.memo &&
    prev.variant === next.variant &&
    prev.knownTags === next.knownTags &&
    prev.editing === next.editing &&
    prev.savingEdit === next.savingEdit &&
    prev.editConflict === next.editConflict &&
    prev.editDraft === next.editDraft &&
    prev.selecting === next.selecting &&
    prev.selected === next.selected &&
    prev.canSelect === next.canSelect &&
    prev.taskFlips === next.taskFlips &&
    prev.resumeContent === next.resumeContent &&
    prev.busy === next.busy &&
    prev.stale === next.stale &&
    prev.reviewPick === next.reviewPick &&
    prev.reviewSeen === next.reviewSeen &&
    prev.related === next.related &&
    prev.relatable === next.relatable &&
    prev.pinEnd === next.pinEnd &&
    prev.vtName === next.vtName &&
    prev.handlers === next.handlers &&
    prev.sendState === next.sendState &&
    prev.recallBlocked === next.recallBlocked
);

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
  const [phase, setPhase] = useState<Phase>("checking");
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupAllowed, setSetupAllowed] = useState(true);
  /** A recovery code exists, so the gate offers it for a forgotten passcode. */
  const [gateMode, setGateMode] = useState<NotebookMode>("legacy");
  /** The passcode just typed at the gate, for the upgrade that follows it. */
  const [upgradePasscode, setUpgradePasscode] = useState<{ passcode: string; kind: PasscodeKind }>();
  const [bootError, setBootError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState(() => createSyncState());
  // Cursor paired with the rendered state for cache persistence. The network
  // cursor may advance just before React commits a delta; stamping that newer
  // cursor onto the previous render could make a warm start skip the delta.
  const [snapshotCursor, setSnapshotCursor] = useState(0);
  const [snapshotSyncEpoch, setSnapshotSyncEpoch] = useState("");
  const syncStateRef = useRef(syncState);
  syncStateRef.current = syncState;
  // Invalidates results from requests that started under an older session.
  // This matters when a delayed mutation resolves after logout + re-login:
  // its response must never be merged into the newly bootstrapped notebook.
  const sessionEpochRef = useRef(0);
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
  const pinnedTags = useMemo(
    () => new Map([...syncState.tags.values()].filter((tag) => tag.pinnedAt).map((tag) => [tag.path, tag.pinnedAt as string])),
    [syncState.tags]
  );
  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);

  const [view, setView] = useState<View>("memos");
  const [sortKey, setSortKey] = useState<SortKey>(loadSortKey);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // What the search box shows while an IME is composing. The query itself
  // waits for the composed text: pinyin mid-composition ("chuang'bian") is
  // not what the reader is searching for, and filtering by it flashed an
  // empty feed (and embedded the pinyin) on every Chinese search.
  const [searchComposition, setSearchComposition] = useState<string | null>(null);
  const searchComposingRef = useRef(false);
  // Trash's own keyword search: never carried into the memos feed or back.
  // It waits out an IME composition the same way (see searchComposition).
  const [trashQuery, setTrashQuery] = useState("");
  const [trashComposition, setTrashComposition] = useState<string | null>(null);
  const trashComposingRef = useRef(false);
  // A device preference like theme and language: it survives logout and
  // session expiry (the hook itself only runs in the ready phase).
  const [semanticOn, setSemanticOn] = useState(() => {
    try {
      return localStorage.getItem("memo:semantic-search") === "1";
    } catch {
      return false;
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [filters, setFilters] = useState<FeedFilters>(EMPTY_FILTERS);
  const [statsDrilldown, setStatsDrilldown] = useState<StatsDrilldown | null>(null);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(loadSavedFilters);
  // Names the current filter combination via PromptDialog.
  const [savingFilter, setSavingFilter] = useState(false);

  // Session history (lib/navHistory): the entry on screen, whether the next
  // lens change adds an entry (a discrete pick) or edits this one in place
  // (typing), and reading places waiting to be restored.
  const navStoreRef = useRef<NavStore | null>(null);
  navStoreRef.current ??= createNavStore();
  const navBootedRef = useRef(false);
  const currentNavIdRef = useRef<string | null>(null);
  const navIntentRef = useRef<"push" | "replace">("replace");
  const pendingPlaceRef = useRef<NavPlace | null>(null);
  const [placeTick, setPlaceTick] = useState(0);
  // Where the reader left All memos, for the ⌂ pill to return to.
  const rootPlaceRef = useRef<NavPlace | null>(null);

  // Daily review: settings and the day's frozen batch are workspace
  // furniture (localStorage, like the sort key) — see lib/review.ts. The
  // batch is drawn lazily, on the first visit to the review view of a local
  // day, never ahead of time and never on the server.
  const [reviewSettings, setReviewSettings] = useState<ReviewSettings>(loadReviewSettings);
  const [reviewDay, setReviewDay] = useState<ReviewDay | null>(loadReviewDay);
  // Beside the batch, in the same per-device storage: the cards of the day
  // already seen, and the memos set aside with "Not again" — ids only. The
  // set-aside ones never enter a draw; today's list drops them at render.
  const [reviewSeen, setReviewSeen] = useState<ReviewSeen>(loadReviewSeen);
  const reviewSeenRef = useRef(reviewSeen);
  reviewSeenRef.current = reviewSeen;
  const [reviewHidden, setReviewHidden] = useState<readonly string[]>(loadReviewHidden);
  const reviewHiddenSet = useMemo<ReadonlySet<string>>(() => new Set(reviewHidden), [reviewHidden]);
  const reviewHiddenRef = useRef(reviewHiddenSet);
  reviewHiddenRef.current = reviewHiddenSet;
  // A batch drawn while a cold start is still loading older pages comes from
  // a partial pool. It serves this visit but is never saved, and the first
  // visit after loading finishes draws the real one (and saves that), so the
  // same day + settings + notebook still deal the same batch on any device.
  const provisionalReviewRef = useRef<ReviewDay | null>(null);
  const drawReviewDay = useCallback((pool: readonly Memo[], settings: ReviewSettings): ReviewDay => {
    const next = buildReviewDay(pool, settings, new Date(), reviewHiddenRef.current);
    if (bootstrapJobRef.current) {
      provisionalReviewRef.current = next;
    } else {
      provisionalReviewRef.current = null;
      persistReviewDay(next);
    }
    return next;
  }, []);
  const [reviewSettingsOpen, setReviewSettingsOpen] = useState(false);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  // Non-zero when the Brain button opened the panel to show unfinished work:
  // the panel washes its progress block and scrolls it into view. Reset on
  // close so a plain menu open stays quiet.
  const [modelSettingsAttend, setModelSettingsAttend] = useState(0);
  // Remembers that the settings panel was opened by a failed first Brain
  // toggle. Once download + self-test succeeds, honour that original click
  // and begin indexing without asking for a second click.
  const [enableSemanticWhenReady, setEnableSemanticWhenReady] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef(editingId);
  editingIdRef.current = editingId;
  const editingBaseSeqRef = useRef<number | null>(null);
  const [editConflictId, setEditConflictId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  // Unsent text survives a lost session within this page: the live editors
  // report into these refs, a drop to the gate holds a copy, and the next
  // sign-in seeds the remounted editors with it. Memory only, by design —
  // never written to Web Storage, IndexedDB or the server.
  const composerDraftRef = useRef("");
  const editDraftRef = useRef<{ memoId: string; content: string } | null>(null);
  const heldEditRef = useRef<{ memoId: string; content: string; baseSeq: number | null } | null>(null);
  // The held base waits here until the edit-conflict effect sees the resumed
  // editingId: that effect clears editingBaseSeqRef whenever no edit is open,
  // including in the very commit that hands the edit back.
  const resumedBaseRef = useRef<{ memoId: string; baseSeq: number | null } | null>(null);
  const [composerSeed, setComposerSeed] = useState("");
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
  // Feed checkbox toggles: an ephemeral optimistic layer (memoId → lineKey →
  // desired checked state) that only skins the rendered box. syncState stays
  // the server truth throughout, so snapshots and sync never persist a guess;
  // a failed request clears the layer and the box snaps back.
  const [pendingTaskFlips, setPendingTaskFlips] = useState<ReadonlyMap<string, ReadonlyMap<number, boolean>>>(() => new Map());
  // Per-memo serial queue: flips arriving while a request is in flight are
  // batched into the next one, computed against the then-latest seq/content —
  // rapid ticking never races itself into a version conflict.
  const taskFlipQueueRef = useRef(new Map<string, TaskFlipQueue>());
  // Pin / trash / restore: the same idea as the checkbox layer, one level up.
  // The guessed pinnedAt/deletedAt shows at the click (see optimisticMemos);
  // the per-memo token both marks the request in flight — a second tap on
  // the same memo waits instead of racing into a false "changed elsewhere"
  // conflict.
  const [optimisticMemos, setOptimisticMemos] = useState<OptimisticLayer>(() => new Map());
  const memoActionTokensRef = useRef(new Map<string, object>());

  // Sends that landed as cards before the server had them: the queue
  // (lib/outboxQueue) delivers them one at a time in the order they were
  // sent, retries them and lets them be taken back or discarded. Memory
  // only, like the drafts above: a logout discards it, a lost session keeps
  // it for the next sign-in. `outbox` is what renders; App hands the queue
  // its callbacks further down (sendQueue.connect).
  const { outbox, queue: sendQueue } = useOutbox(TOAST_LIMIT);
  const composerControlRef = useRef<ComposerControl | null>(null);
  const [composerOccupied, setComposerOccupied] = useState(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const stampTaskFlip = useCallback((memoId: string, lineKey: number, checked: boolean) => {
    setPendingTaskFlips((current) => {
      const memoFlips = new Map(current.get(memoId));
      memoFlips.set(lineKey, checked);
      // Untouched memos keep their inner-map identity — FeedItem memoization
      // re-renders only the card whose pending layer actually changed.
      const next = new Map(current);
      next.set(memoId, memoFlips);
      return next;
    });
  }, []);

  /**
   * Drop the pending flips `content` now satisfies — or that lost their task
   * line to a concurrent edit. null content (memo gone/trashed/failed
   * request) clears the memo's whole layer, snapping boxes back to truth.
   */
  const settleTaskFlips = useCallback((memoId: string, content: string | null) => {
    setPendingTaskFlips((current) => {
      const memoFlips = current.get(memoId);
      if (!memoFlips) return current;
      let survivors: Map<number, boolean> | null = null;
      if (content !== null) {
        const lines = content.split("\n");
        for (const [lineKey, checked] of memoFlips) {
          const parts = lineKey < lines.length ? splitTaskLine(lines[lineKey]) : null;
          if (parts && parts.checked !== checked) (survivors ??= new Map()).set(lineKey, checked);
        }
      }
      if (survivors && survivors.size === memoFlips.size) return current;
      const next = new Map(current);
      if (survivors) next.set(memoId, survivors);
      else next.delete(memoId);
      return next;
    });
  }, []);
  // Multi-select mode: entered from the location dropdown, exits via 取消 /
  // Escape / view switches / a fully successful batch delete.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const restoreLocationFocusRef = useRef(false);
  // Two-step batch delete, mirroring Empty Trash: arm, then fire.
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);
  const confirmBatchDeleteRef = useRef(false);
  confirmBatchDeleteRef.current = confirmBatchDelete;
  const [batchBusy, setBatchBusy] = useState(false);
  // Settled/total while a select-mode action spans several requests.
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  // The same sheet aimed at one card, opened from its ⋯ menu. Held by id so a
  // sync that edits or deletes the memo mid-flight is reflected, not stale.
  const [tagMemoId, setTagMemoId] = useState<string | null>(null);
  // Related memos, opened from a card's ⋯ (or a review card's row); by id,
  // as the tag sheet is.
  const [relatedMemoId, setRelatedMemoId] = useState<string | null>(null);
  const pendingBatchTagRef = useRef<PendingBatchTag | null>(null);
  const [renameTagTarget, setRenameTagTarget] = useState<string | null>(null);
  /** A tag whose removal waits for a yes: these AI access keys hide its memos. */
  const [revealTag, setRevealTag] = useState<{ path: string; keys: string } | null>(null);
  // Share of the server's scan finished while a rename runs (0–1).
  const [renameProgress, setRenameProgress] = useState<number | null>(null);
  const tagRenameUndoRef = useRef<(from: string, to: string, undo: RenameUndo) => Promise<void>>(async () => undefined);
  const exportAgainRef = useRef<() => Promise<void>>(async () => undefined);
  const [dialogBusy, setDialogBusy] = useState(false);
  // Two-step Empty Trash: first click arms the button, second click fires.
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  // While the delete request is in flight the pill must hold its armed look
  // (blur/timeout disarms would snap it back to "Empty Trash" mid-flight),
  // so the disarm paths and re-fires check this ref.
  const emptyTrashBusyRef = useRef(false);
  // Backup file waiting for the user's go-ahead: only the File handle and its
  // counts are kept; the records are re-read from it as they are sent.
  const [importTarget, setImportTarget] = useState<{ file: File; memoCount: number; imageCount: number } | null>(null);
  const [importProgress, setImportProgress] = useState<{ done: number; stopping: boolean } | null>(null);
  const importAbortRef = useRef<AbortController | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  // A running export: its Stop handle and the toast that shows its progress.
  const exportRef = useRef<{ controller: AbortController; toastId: number; text: string; detail?: string } | null>(null);

  const [lightbox, setLightbox] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  // Memo being shared as an image card; holds a snapshot until dismissed.
  const [shareMemo, setShareMemo] = useState<Memo | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  // Back over an open Stats panel or lightbox asks it to leave with its own
  // exit (bumped here, watched by both) rather than unmounting it mid-frame.
  const [layerCloseSignal, setLayerCloseSignal] = useState(0);
  const [changingPasscode, setChangingPasscode] = useState(false);
  const [recoveryCodeOpen, setRecoveryCodeOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerClosing, setDrawerClosing] = useState(false);
  const [toasts, setToasts] = useState<ToastState[]>([]);
  // The unlock reveal while it plays: where it opens from (the passcode
  // pad's centre, in viewport pixels).
  const [reveal, setReveal] = useState<{ x: number; y: number } | null>(null);
  // The keyboard shortcuts sheet (?).
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // The search box's list: open while it has focus, until an action, Esc or
  // a scroll of the page puts it away (SearchJump).
  const [jumpOpen, setJumpOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);
  // Whether the semantic model is on this device, so the list can offer
  // "search by meaning" without sending the reader to a download.
  const [modelOnDevice, setModelOnDevice] = useState(false);
  // The panel a lens chip reopens; bumping the counter opens it, at the
  // control the chip stands for (the calendar, or its facet's row).
  const [filterOpenRequest, setFilterOpenRequest] = useState(0);
  const [filterOpenTarget, setFilterOpenTarget] = useState<FilterOpenTarget>("range");

  // Per-toast clocks. A paused entry (pointer or focus on the stack, or the
  // tab in the background) keeps only its remaining time; resuming re-arms
  // from there once nothing holds the clocks any more.
  const toastTimersRef = useRef(new Map<number, { timer: number; expiresAt: number; remaining: number }>());
  const toastSeqRef = useRef(0);
  const toastsPausedRef = useRef(false);
  const toastHoldsRef = useRef(new Set<"pointer" | "focus" | "hidden">());
  // The gate's "session expired" toast, dismissed once the passcode unlocks.
  const authToastRef = useRef(0);
  const toastsRef = useRef(toasts);
  toastsRef.current = toasts;
  // The selection-pruned notice replaces itself rather than stacking up
  // while a search is being typed.
  const selectionNoticeRef = useRef(0);
  const bootAttemptRef = useRef(0);
  const drawerCloseTimerRef = useRef(0);
  const drawerCallbackFrameRef = useRef(0);
  const drawerAfterCloseRef = useRef<Array<() => void>>([]);
  const drawerBackdropRef = useRef<HTMLDivElement>(null);
  // A layer (drawer, Stats, lightbox) stands on a history entry of its own
  // while it is up — see the layer effect beside the popstate handler.
  const layerEntryRef = useRef(false);
  const layerSkipPopsRef = useRef(0);
  const layerBackTimerRef = useRef(0);
  const logoutBusyRef = useRef(false);
  // From the press of Log Out until the gate shows (finishLogout) — the
  // dialog's exit included, while logoutBusyRef is already down: no send
  // goes out with a session that is ending.
  const leavingRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const topbarRef = useRef<HTMLDivElement>(null);
  useTopbarTuck(topbarRef, phase === "ready");
  const errorMessageRef = useRef(errorMessage);
  errorMessageRef.current = errorMessage;

  const dismissToast = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (entry) window.clearTimeout(entry.timer);
    toastTimersRef.current.delete(id);
    setToasts((current) => (current.some((toast) => toast.id === id && !toast.leaving) ? current.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)) : current));
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), TOAST_LEAVE_MS);
  }, []);

  const armToast = useCallback(
    (id: number, ms: number) => {
      const timer = window.setTimeout(() => dismissToast(id), ms);
      toastTimersRef.current.set(id, { timer, expiresAt: Date.now() + ms, remaining: ms });
    },
    [dismissToast]
  );

  // Spoken through the standing live regions; an action is announced with
  // the key that reaches it (see ToastStack).
  const announceToast = useCallback(
    (text: string, tone: "info" | "error", label: string | undefined) => {
      const sentence = text.replace(/[.。]$/, "");
      // "Exporting your backup…" already ends its sentence.
      const stop = sentence.endsWith("…") ? ["", ""] : [".", "。"];
      announce(
        label ? tr(`${sentence}${stop[0]} Press F6 to ${label.toLowerCase()}.`, `${sentence}${stop[1]}按 F6 ${label}。`) : text,
        tone === "error" ? "assertive" : "polite"
      );
    },
    [tr]
  );

  const showToast = useCallback(
    (text: string, tone: "info" | "error" = "info", options: ToastOptions = {}) => {
      const id = ++toastSeqRef.current;
      const duration = options.duration ?? toastDuration(text, tone, Boolean(options.action));
      // Newest last: a toast already up never moves when another lands.
      // Past the cap the oldest steps off first.
      const live = toastsRef.current.filter((toast) => !toast.leaving);
      for (const stale of live.slice(0, Math.max(0, live.length + 1 - TOAST_LIMIT))) dismissToast(stale.id);
      setToasts((current) => [
        ...current,
        {
          id,
          text,
          tone,
          action: options.action,
          detail: options.detail,
          sendId: options.sendId,
          sendStatus: options.sendStatus,
          sendToast: Boolean(options.sendStatus)
        }
      ]);
      if (toastsPausedRef.current) toastTimersRef.current.set(id, { timer: 0, expiresAt: 0, remaining: duration });
      else armToast(id, duration);
      announceToast(text, tone, options.action?.label);
      return id;
    },
    [announceToast, armToast, dismissToast]
  );

  /**
   * Say what has changed in a toast still up, in its place — a send's
   * toast as the send moves on — rather than stacking a second one over it:
   * new words, tone and action, the clock started again, said again. One
   * already gone (its clock is the live mark, set as it is shown) is shown
   * afresh.
   */
  const reviseToast = useCallback(
    (id: number, text: string, tone: "info" | "error" = "info", options: ToastOptions = {}) => {
      const clock = toastTimersRef.current.get(id);
      if (!clock) return showToast(text, tone, options);
      window.clearTimeout(clock.timer);
      const duration = options.duration ?? toastDuration(text, tone, Boolean(options.action));
      setToasts((current) =>
        current.map((toast) =>
          toast.id === id
            ? {
                ...toast,
                text,
                tone,
                action: options.action,
                detail: options.detail,
                sendId: options.sendId,
                sendStatus: options.sendStatus,
                sendToast: toast.sendToast || Boolean(options.sendStatus)
              }
            : toast
        )
      );
      if (toastsPausedRef.current) toastTimersRef.current.set(id, { timer: 0, expiresAt: 0, remaining: duration });
      else armToast(id, duration);
      announceToast(text, tone, options.action?.label);
      return id;
    },
    [announceToast, armToast, showToast]
  );

  /** Rewrite a toast's detail in place (a running export's count); one already gone stays gone. */
  const updateToastDetail = useCallback((id: number, detail: string) => {
    setToasts((current) => (current.some((toast) => toast.id === id && !toast.leaving) ? current.map((toast) => (toast.id === id ? { ...toast, detail } : toast)) : current));
  }, []);

  /**
   * Holds or releases the clocks for one reason. An Undo must not run out
   * while the reader is in another tab, any more than while their pointer
   * rests on it; the clocks run again only once neither holds them.
   */
  const holdToasts = useCallback(
    (reason: "pointer" | "focus" | "hidden", held: boolean) => {
      const holds = toastHoldsRef.current;
      if (held === holds.has(reason)) return;
      if (held) holds.add(reason);
      else holds.delete(reason);
      const paused = holds.size > 0;
      if (paused === toastsPausedRef.current) return;
      toastsPausedRef.current = paused;
      if (!paused) {
        for (const [id, entry] of toastTimersRef.current) if (!entry.timer) armToast(id, entry.remaining);
        return;
      }
      const now = Date.now();
      for (const [id, entry] of toastTimersRef.current) {
        if (entry.timer) window.clearTimeout(entry.timer);
        // Coming back always grants a beat to finish reading.
        const remaining = entry.timer ? Math.max(800, entry.expiresAt - now) : entry.remaining;
        toastTimersRef.current.set(id, { timer: 0, expiresAt: 0, remaining });
      }
    },
    [armToast]
  );

  useEffect(() => {
    const onVisibility = () => holdToasts("hidden", document.visibilityState === "hidden");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [holdToasts]);

  const clearToasts = useCallback(() => {
    for (const entry of toastTimersRef.current.values()) window.clearTimeout(entry.timer);
    toastTimersRef.current.clear();
    // The stack's own holds go with its toasts; a background tab still holds.
    toastHoldsRef.current.delete("pointer");
    toastHoldsRef.current.delete("focus");
    toastsPausedRef.current = toastHoldsRef.current.size > 0;
    selectionNoticeRef.current = 0;
    authToastRef.current = 0;
    setToasts([]);
  }, []);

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
    setStorageOpen(false);
    setReviewSettingsOpen(false);
    setModelSettingsOpen(false);
    setModelSettingsAttend(0);
    setEnableSemanticWhenReady(false);
    setChangingPasscode(false);
    setRecoveryCodeOpen(false);
    setAccessOpen(false);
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

  // Opening the drawer lands on where the reader is — the marked nav row,
  // the tag in force, the heatmap day — not on the account menu at its top.
  // Read when the drawer opens (a getter), so it is the row of that moment.
  const drawerPlaceRef = useMemo(
    () => ({
      get current(): HTMLElement | null {
        const drawer = document.getElementById("app-sidebar");
        const place =
          drawer?.querySelector<HTMLElement>(".sidebar-nav [aria-current='page'], .tag-label[aria-pressed='true']") ??
          drawer?.querySelector<HTMLElement>(".heat-cell[aria-pressed='true']") ??
          drawer?.querySelector<HTMLElement>(".sidebar-nav .nav-item") ??
          null;
        place?.scrollIntoView?.({ block: "nearest" });
        return place;
      }
    }),
    []
  );
  const drawerRef = useModalA11y<HTMLElement>({
    enabled: drawerOpen,
    onEscape: () => closeDrawer(),
    initialFocusRef: drawerPlaceRef,
    allowOutsideSelector: "[role='menu']",
    isolateExemptSelector: ".drawer-backdrop"
  });

  // Before paint, so the theme radio's thumb and the page change in one frame.
  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (phase !== "ready") return;
    localStorage.setItem("memo-sort", sortKey);
  }, [phase, sortKey]);

  useEffect(() => {
    if (phase !== "ready") return;
    persistSavedFilters(savedFilters);
  }, [phase, savedFilters]);

  // Recent searches persist the way saved filters do (lib/recentSearches).
  useEffect(() => {
    if (phase !== "ready") return;
    persistRecentSearches(recentSearches);
  }, [phase, recentSearches]);

  // Presets and review settings stay per-device, but every open tab of this
  // device follows the latest write; otherwise a stale tab's next save would
  // overwrite the whole list with its old copy. (A same-value write fires no
  // storage event, so the persist effect above cannot echo back and forth.)
  useEffect(() => {
    if (phase !== "ready") return;
    async function onStorage(event: StorageEvent) {
      const key = await refreshWorkspace(event.key);
      if (key === null || key === SAVED_FILTERS_KEY) setSavedFilters(loadSavedFilters());
      if (key === null || key === REVIEW_SETTINGS_KEY) setReviewSettings(loadReviewSettings());
      if (key === null || key === REVIEW_SEEN_KEY) setReviewSeen(loadReviewSeen());
      if (key === null || key === REVIEW_HIDDEN_KEY) setReviewHidden(loadReviewHidden());
      if (key === null || key === RECENT_SEARCHES_KEY) setRecentSearches(loadRecentSearches());
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [phase]);

  const applySyncChanges = useCallback((changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => {
    setSyncState((current) => applySyncDelta(current, { memos: changed, purged, tags }));
    // A purged memo never comes back, so its unfolded state goes with it.
    if (purged.length > 0) forgetFolds(purged.map((memo) => memo.id));
    if (cursor !== undefined) setSnapshotCursor((current) => Math.max(current, cursor));
  }, []);

  /**
   * The feed's motion layer (lib/feedMotion.ts). Every action that changes
   * the list names its verb here — a lens, a pin, a trash: the layer
   * measures the painted feed, the change commits at once, and the cards
   * move from where the reader saw them — glides for the cards that shift,
   * the verb's own exit for the ones that leave. A send runs here too, inside
   * the view transition that carries its text into the card (landCreated).
   */
  const feedGhostsRef = useRef<HTMLDivElement | null>(null);
  const [feedMotion] = useState(() =>
    createFeedMotion({ feed: () => feedGhostsRef.current?.parentElement ?? null, ghosts: () => feedGhostsRef.current })
  );
  useEffect(() => () => feedMotion.settle(), [feedMotion]);
  // The ghost layer is always the feed's last child: mounting it is the
  // feed's, and the motion layer starts watching for arrivals there.
  const attachFeedGhosts = useCallback(
    (node: HTMLDivElement | null) => {
      feedGhostsRef.current = node;
      feedMotion.observe(node?.parentElement ?? null);
    },
    [feedMotion]
  );
  const moveFeed = useCallback(
    (intent: FeedIntent, ids: Iterable<string>, apply: () => void) => feedMotion.run(intent, ids, () => flushSync(apply)),
    [feedMotion]
  );

  /**
   * Another tab's or device's changes. Until now they landed as a cut: a memo
   * sent from the phone rose in while every card below it jumped, one
   * trashed elsewhere vanished and its gap snapped shut. They ride the same
   * layer — and above the screen they keep the reader's place instead.
   * Sync calls this from its own async work, never mid-render, so the
   * synchronous commit is safe.
   */
  const applyRemoteChanges = useCallback(
    (changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => {
      const ids = [...changed.map((memo) => memo.id), ...purged.map((memo) => memo.id)];
      moveFeed("remote", ids, () => applySyncChanges(changed, purged, tags, cursor));
    },
    [applySyncChanges, moveFeed]
  );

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

  // The seed belongs to that one resumed edit; a later edit starts from the memo.
  useEffect(() => {
    if (editSeed && editingId !== editSeed.memoId) setEditSeed(null);
  }, [editingId, editSeed]);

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
  // The cold-start loading line ticks per page, so it is not a live region;
  // only a stalled load is spoken.
  const bootstrapFailed = bootstrapLoad?.failed === true;
  useEffect(() => {
    if (bootstrapFailed) announce(tr("Couldn’t load the rest of your memos", "其余笔记载入失败"));
  }, [bootstrapFailed, tr]);

  /** Apply a mutation response locally, then reconcile cursor + sibling tabs. */
  const commitMutation = useCallback(
    (delta: { memos?: Memo[]; purged?: PurgedMemo[]; tags?: TagMeta[] }) => {
      applySyncChanges(delta.memos ?? [], delta.purged ?? [], delta.tags ?? []);
      void runSync();
      notifyPeers();
    },
    [applySyncChanges, runSync, notifyPeers]
  );

  // Stable callbacks below read these, so a language change (which renews
  // dropToLogin) never renews enterApp and re-runs the boot effect.
  const dropToLoginRef = useRef(dropToLogin);
  dropToLoginRef.current = dropToLogin;
  const pumpBootstrapRef = useRef<() => Promise<void>>(async () => undefined);
  // Background pages pause while the passcode changes, for the same reason
  // useSync does: a page sent with the old cookie can 401 after the rotation.
  const changingPasscodeRef = useRef(changingPasscode);
  changingPasscodeRef.current = changingPasscode;
  const passcodeChangesRef = useRef(0);

  /**
   * Load the remaining cold-start pages behind the rendered first page. Pages
   * share the frozen cursor, so they hold only rows at or below it, while sync
   * (already running from that cursor) supplies everything newer; merging is
   * seq-aware and tombstones block resurrection, so the order in which the
   * two streams land does not matter. A failed page is retried from the same
   * keyset cursor: nothing already loaded is fetched again.
   */
  const pumpBootstrap = useCallback(async () => {
    const job = bootstrapJobRef.current;
    if (!job || job.running || changingPasscodeRef.current) return;
    job.running = true;
    window.clearTimeout(job.timer);
    job.timer = 0;
    const epoch = sessionEpochRef.current;
    const passcodeChanges = passcodeChangesRef.current;
    const current = () => bootstrapJobRef.current === job && epoch === sessionEpochRef.current;
    try {
      while (current() && !changingPasscodeRef.current) {
        const page: BootstrapResponse = await bootstrap(job.after, job.snapshot);
        if (!current()) return;
        if (page.syncEpoch !== job.syncEpoch) {
          // The database was replaced mid-load; start over against the new one.
          bootstrapJobRef.current = null;
          handleServerReset();
          return;
        }
        const next = page.hasMore ? page.nextAfter : null;
        if (page.hasMore && (!next || next === job.after)) throw new Error("Bootstrap page did not advance its continuation cursor");
        job.failures = 0;
        setSyncState((state) => applySyncDelta(state, { memos: page.memos, tags: page.tags }));
        if (!next) {
          bootstrapJobRef.current = null;
          setBootstrapLoad(null);
          return;
        }
        job.after = next;
        setBootstrapLoad((load) => (load?.failed ? { ...load, failed: false } : load));
      }
    } catch (cause) {
      if (!current()) return;
      if (cause instanceof AuthRequiredError) {
        dropToLoginRef.current();
        return;
      }
      job.failures += 1;
      if (job.failures >= BOOTSTRAP_FAILED_AFTER) setBootstrapLoad((load) => (load && !load.failed ? { ...load, failed: true } : load));
      const delay = Math.min(BOOTSTRAP_RETRY_MAX_MS, 1_000 * 2 ** Math.min(job.failures - 1, 5));
      job.timer = window.setTimeout(() => {
        job.timer = 0;
        void pumpBootstrapRef.current();
      }, delay);
    } finally {
      job.running = false;
      // A passcode change renews the session epoch, which parks a page still
      // in flight; once the change is over, carry on from the same cursor.
      // (While it lasts, the effect below resumes the pump when it ends.)
      if (passcodeChangesRef.current !== passcodeChanges && bootstrapJobRef.current === job && !changingPasscodeRef.current) {
        void pumpBootstrapRef.current();
      }
    }
  }, [handleServerReset]);
  pumpBootstrapRef.current = pumpBootstrap;

  /**
   * The reader's own "try again" for a stalled cold load; resolves whether
   * the load got going again (the notice says so when it didn't).
   */
  const retryBootstrap = useCallback(async (): Promise<boolean> => {
    const job = bootstrapJobRef.current;
    if (!job) return true;
    await pumpBootstrapRef.current();
    // A pump already in flight (its backoff just ran out) returned at once.
    while (bootstrapJobRef.current === job && job.running) await new Promise((resolve) => window.setTimeout(resolve, 100));
    return bootstrapJobRef.current !== job || job.failures === 0;
  }, []);

  // A page that just failed has its own retry waiting: coming back here must
  // not cut that backoff short.
  useEffect(() => {
    if (phase === "ready" && !changingPasscode && !bootstrapJobRef.current?.timer) void pumpBootstrapRef.current();
  }, [phase, changingPasscode]);

  useEffect(() => {
    if (!bootstrapLoad?.failed) return;
    window.addEventListener("online", retryBootstrap);
    return () => window.removeEventListener("online", retryBootstrap);
  }, [bootstrapLoad?.failed, retryBootstrap]);

  // The boot splash's own state. A retry runs in place on the error splash
  // (its Retry goes busy), and a failure that repeats one before it says so.
  /** A retry reads as one even when the answer is instant (SyncNotice's RETRY_MIN_MS). */
  const BOOT_RETRY_MIN_MS = 600;
  const [bootRetrying, setBootRetrying] = useState(false);
  const bootRetryingRef = useRef(false);
  // The second unreachable start in a row: the line says "still".
  const [bootStill, setBootStill] = useState(false);
  // Keys the line's swap, so a failure said again visibly arrives again.
  const [bootFailures, setBootFailures] = useState(0);
  const bootUnreachableRef = useRef(false);
  const bootRetryButtonRef = useRef<HTMLButtonElement>(null);
  const bootRefocusRef = useRef(false);
  // The gate took the splash's mark over in a view transition (runInitialBoot),
  // so the pad's own mark doesn't pop in a second time.
  const [markCarried, setMarkCarried] = useState(false);

  const enterApp = useCallback(
    async (withReveal: boolean, start?: Promise<BootStart>) => {
      // Warm start: with a sealed local snapshot, one incremental sync
      // replaces the full-notebook bootstrap — startup traffic stays
      // constant-size no matter how large the notebook grows. Auth errors
      // propagate to the caller exactly like the bootstrap path's.
      const entryEpoch = sessionEpochRef.current;
      let entered = false;
      skipSnapshotSaveForRef.current = null;
      stopBootstrapLoad();
      const begun = await (start ?? startBoot());
      let firstPage = begun.kind === "cold" ? begun.firstPage : null;
      if (begun.kind === "warm") {
        const { sealed } = begun;
        const delta = await begun.firstSync;
        adoptCacheKey(delta.cacheKey);
        const snapshot = await openSnapshot(sealed);
        // The server epoch catches a replaced database even when its new
        // numeric counter has already grown past this sleeping client.
        if (snapshot && delta.syncEpoch === snapshot.syncEpoch && delta.cursor >= sealed.cursor) {
          const warmChanged = delta.memos.length > 0 || delta.purged.length > 0 || delta.tags.length > 0;
          const nextState = applySyncDelta(createSyncState(snapshot.memos, snapshot.tags, snapshot.purged), delta);
          // Render now. A long absence pages on through useSync from this
          // cursor, which also checks every page against this epoch.
          setSyncState(nextState);
          setSnapshotCursor(delta.cursor);
          setSnapshotSyncEpoch(snapshot.syncEpoch);
          setCursor(delta.cursor);
          setSyncEpoch(snapshot.syncEpoch);
          // The sealed record is already the exact working set when the warm
          // delta is empty. Avoid immediately re-encrypting the same notebook.
          skipSnapshotSaveForRef.current = warmChanged ? null : nextState;
          entered = true;
        } else {
          // Corrupt ciphertext, a rotated cache key, or a lower server cursor
          // / different server epoch means this record belongs to unusable
          // history. Clear it before cold bootstrap.
          await invalidateSnapshot();
          firstPage = bootstrap();
        }
      }
      if (!entered && firstPage) {
        // Cold start: the first page is the newest memos (plus every pinned
        // one), enough to render the top of the feed; the rest loads behind it.
        const page = await firstPage;
        adoptCacheKey(page.cacheKey);
        if (page.hasMore && !page.nextAfter) throw new Error("Bootstrap page is missing its continuation cursor");
        setSyncState(createSyncState(page.memos, page.tags));
        setSnapshotCursor(page.cursor);
        setSnapshotSyncEpoch(page.syncEpoch);
        setCursor(page.cursor);
        setSyncEpoch(page.syncEpoch);
        if (page.hasMore && page.nextAfter) {
          bootstrapJobRef.current = {
            after: page.nextAfter,
            snapshot: page.cursor,
            syncEpoch: page.syncEpoch,
            failures: 0,
            timer: 0,
            running: false
          };
          setBootstrapLoad({ total: typeof page.total === "number" ? page.total : null, failed: false });
        }
      }
      if (entryEpoch !== sessionEpochRef.current) return;
      const key = openedVault()?.keys.meta;
      if (key) await unlockWorkspace(key);
      if (entryEpoch !== sessionEpochRef.current || (key && openedVault()?.keys.meta !== key)) return;
      setSavedFilters(loadSavedFilters());
      setRecentSearches(loadRecentSearches());
      setReviewSettings(loadReviewSettings());
      setReviewDay(loadReviewDay());
      setReviewSeen(loadReviewSeen());
      setReviewHidden(loadReviewHidden());
      navStoreRef.current = createNavStore();
      setBootError(null);
      setBootStill(false);
      bootUnreachableRef.current = false;
      setMarkCarried(false);
      setGateMode("active");
      setUpgradePasscode(undefined);
      // The notebook opens from where the passcode went in: measured while
      // the gate is still on screen.
      const pad = withReveal ? document.querySelector(".login-screen .auth-card")?.getBoundingClientRect() : undefined;
      setPhase("ready");
      if (withReveal) {
        setReveal(pad && pad.width > 0 ? { x: pad.left + pad.width / 2, y: pad.top + pad.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight * 0.42 });
        window.setTimeout(() => setReveal(null), 350);
      }
      void pumpBootstrapRef.current();
    },
    [setCursor, setSyncEpoch, stopBootstrapLoad]
  );

  // One tab persists the snapshot (see useSnapshotWriterLease); a cold start
  // joins only once its working set is whole.
  const snapshotWriter = useSnapshotWriterLease(phase === "ready" && !bootstrapLoad);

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

  // An AI access key opens the memos its rules cover, handed to it by this
  // device (lib/accessKeys.ts). The tab that keeps the snapshot keeps those
  // in step too, once changes settle; a failed run is made up by the next.
  useEffect(() => {
    if (phase !== "ready" || bootstrapLoad || !snapshotWriter || !syncStatus.online) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => void syncAccessShares(memos, controller.signal).catch(() => undefined), 1_500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [phase, memos, bootstrapLoad, snapshotWriter, syncStatus.online]);

  /**
   * One start: the splash, then the notebook or the gate. A `retry` runs on
   * the error splash as it stands — the line stays and Retry goes busy in
   * place — and a failure waits out BOOT_RETRY_MIN_MS from the press, so an
   * instant one still reads as a retry instead of a blink (SyncNotice's
   * RETRY_MIN_MS). Success never waits.
   */
  const runInitialBoot = useCallback(
    async (retry = false) => {
      const attempt = ++bootAttemptRef.current;
      const started = performance.now();
      const settleRetry = () => {
        bootRetryingRef.current = false;
        setBootRetrying(false);
      };
      if (retry) {
        bootRetryingRef.current = true;
        setBootRetrying(true);
      } else {
        settleRetry();
        setBootError(null);
        setBootStill(false);
        setPhase("checking");
      }
      const fail = async (cause: unknown, fallbackEn: string, fallbackZh: string) => {
        const rest = retry ? BOOT_RETRY_MIN_MS - (performance.now() - started) : 0;
        if (rest > 0) await new Promise((resolve) => window.setTimeout(resolve, rest));
        if (attempt !== bootAttemptRef.current) return;
        // No answer at all, as opposed to an answer that was an error: only
        // the second of those in a row may say "still".
        const unreachable =
          (cause instanceof ApiError && cause.code === "NETWORK_ERROR") || cause instanceof TypeError || navigator.onLine === false;
        setBootStill(retry && unreachable && bootUnreachableRef.current);
        bootUnreachableRef.current = unreachable;
        setBootError(errorMessageRef.current(cause, fallbackEn, fallbackZh));
        setBootFailures((count) => count + 1);
        settleRetry();
        setPhase("error");
      };

      // Status, the local snapshot read and the first sync or bootstrap page all
      // start together. A signed-in boot never waits on status: a successful
      // authenticated pull already proves setup is done. Status only decides
      // between setup and login once that pull comes back 401.
      const status = getAuthStatus();
      status.catch(() => undefined);
      try {
        await enterApp(false, startBoot());
        if (attempt === bootAttemptRef.current) settleRetry();
      } catch (cause) {
        if (attempt !== bootAttemptRef.current) return;
        if (needsUpgrade(cause)) {
          settleRetry();
          setUpgradePasscode(undefined);
          setPhase("upgrade");
          return;
        }
        if (!(cause instanceof AuthRequiredError)) {
          await fail(cause, "Couldn’t load your memos", "加载失败");
          return;
        }
        // A revoked cookie at boot is the lost-device case: wipe like mid-session.
        if (isSessionRevoked(cause)) {
          void clearLocalDeviceData();
          resetLocalWorkspaceState();
        }
        let statusNow: Awaited<typeof status>;
        try {
          statusNow = await status;
        } catch (statusCause) {
          if (attempt !== bootAttemptRef.current) return;
          await fail(statusCause, "Couldn’t connect to the server", "无法连接服务器");
          return;
        }
        if (attempt !== bootAttemptRef.current) return;
        // The brand mark arrives once: the splash's mark and the pad's share
        // a view-transition name (app.css, "Splash + login gate"), so it
        // glides from the middle of the screen into the pad's header while
        // the pad scales in around it. Without a transition the pad's own
        // mark pops in as before.
        withViewTransition((animated) => {
          if (attempt !== bootAttemptRef.current) return;
          flushSync(() => {
            setNeedsSetup(statusNow.needsSetup);
            setSetupAllowed(statusNow.setupAllowed !== false);
            setGateMode(statusNow.mode ?? "legacy");
            setMarkCarried(animated);
            setBootStill(false);
            bootUnreachableRef.current = false;
            settleRetry();
            setPhase("login");
          });
        });
      }
    },
    [enterApp, resetLocalWorkspaceState]
  );

  useEffect(() => {
    void runInitialBoot();
    return () => {
      bootAttemptRef.current += 1;
    };
  }, [runInitialBoot]);

  /** Retry on the error splash; a second press (or `online`) while one runs is the same retry. */
  const retryBoot = useCallback(() => {
    if (bootRetryingRef.current) return;
    void runInitialBoot(true);
  }, [runInitialBoot]);

  // The connection coming back is the retry the reader would have pressed.
  useEffect(() => {
    if (phase !== "error") return;
    window.addEventListener("online", retryBoot);
    return () => window.removeEventListener("online", retryBoot);
  }, [phase, retryBoot]);

  // A busy Retry is disabled, which drops keyboard focus to the page. When
  // the retry fails, focus returns to the button it left.
  useEffect(() => {
    if (phase !== "error" || bootRetrying) return;
    const active = document.activeElement;
    if (bootRefocusRef.current && (!active || active === document.body)) bootRetryButtonRef.current?.focus({ preventScroll: true });
    bootRefocusRef.current = false;
  }, [phase, bootRetrying]);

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

  // What the reader sees: server truth with in-flight pin/trash/restore
  // guesses laid over it, and the sends the server does not have yet.
  // (`memos` itself stays the truth that snapshots save.)
  const unsent = useMemo(() => unsentMemos(outbox, syncState.memos), [outbox, syncState.memos]);
  const sendStates = useMemo(() => sendStatesOf(outbox, syncState.memos, syncStatus.online), [outbox, syncState.memos, syncStatus.online]);
  const shownMemos = useMemo(
    () => applyOptimisticLayer(unsent.length > 0 ? [...unsent, ...memos] : memos, optimisticMemos),
    [unsent, memos, optimisticMemos]
  );
  const activeMemos = useMemo(() => shownMemos.filter((memo) => !memo.deletedAt), [shownMemos]);
  // Server truth without the guesses. Anything that changes state or does
  // costly work off the active list (clearing a vanished tag filter, the
  // semantic index) reads this one, so a failed trash rolls back cleanly.
  const confirmedActiveMemos = useMemo(() => memos.filter((memo) => !memo.deletedAt), [memos]);
  const trashedMemos = useMemo(
    () => shownMemos.filter((memo) => memo.deletedAt).sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? "")),
    [shownMemos]
  );

  const { tree: tagTree, uniqueTagCount } = useMemo(
    () => buildTagTree(activeMemos, pinnedTags, locale),
    [activeMemos, pinnedTags, locale]
  );
  // Each tag's memo count, its subtree's included — the sidebar's figures,
  // for a chip's hover tip in the feed.
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const walk = (nodes: TagNode[]) => {
      for (const node of nodes) {
        counts.set(node.path, node.count);
        walk(node.children);
      }
    };
    walk(tagTree);
    return counts;
  }, [tagTree]);
  // The chip whose count the tip is showing.
  const tagTipRef = useRef<HTMLElement | null>(null);
  const knownTags = useMemo(() => {
    const set = new Set<string>();
    for (const memo of activeMemos) for (const tag of tagsOf(memo)) set.add(tag);
    return [...set].sort((a, b) => a.localeCompare(b, locale));
  }, [activeMemos, locale]);
  // The editors' tag list offers the tags used most recently first.
  const suggestTags = useMemo(() => tagsByRecentUse(activeMemos, locale), [activeMemos, locale]);
  const byDay = useMemo(() => countsByDay(activeMemos), [activeMemos]);
  // The earliest local day with a memo: the range calendar's floor.
  const minDay = useMemo(() => {
    let min: string | null = null;
    for (const key of byDay.keys()) if (min === null || key < min) min = key;
    return min;
  }, [byDay]);

  useEffect(() => {
    // A tag's memos may simply not have loaded yet during a cold start.
    if (!activeTag || bootstrapLoad) return;
    const holds = (memo: Memo) => tagsOf(memo).some((tag) => tagMatches(tag, activeTag));
    // (A tag only an unsent memo carries yet still exists.)
    const stillExists = confirmedActiveMemos.some(holds) || unsent.some(holds);
    if (!stillExists) setActiveTag(null);
  }, [activeTag, confirmedActiveMemos, unsent, bootstrapLoad]);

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

  // A sync delta can satisfy (or orphan) a pending checkbox flip — the same
  // box ticked from another tab, or its task line edited away. Re-settle the
  // optimistic layer against the fresh truth; settle is an idempotent prune,
  // so keying on the memos map alone is enough.
  useEffect(() => {
    if (pendingTaskFlips.size === 0) return;
    for (const memoId of pendingTaskFlips.keys()) {
      const current = syncState.memos.get(memoId);
      settleTaskFlips(memoId, current && !current.deletedAt ? current.content : null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-settle only when truth moves
  }, [syncState.memos, settleTaskFlips]);

  const trimmedQuery = query.trim().toLowerCase();
  // Filtering follows the keystroke at deferred priority: the input never
  // waits for a big feed to re-render.
  const deferredQuery = useDeferredValue(trimmedQuery);
  // Controls that set the search text outright — the clear ×, a saved preset,
  // going home — are not typing, and the deferral actively breaks them: they
  // run inside a change of the feed's motion layer, whose commit must leave
  // the DOM in its final state, and a deferred query lands one render too
  // late for that. The
  // swap glided the tag and the chips into place while the query's share of
  // the change popped in afterwards. Marking the value they set opts that one
  // value out of the deferral; typing (which clears the mark) never does.
  const queryLeapRef = useRef<string | null>(null);
  const feedQuery = feedQueryForStatsDrilldown(
    statsDrilldown,
    trimmedQuery,
    queryLeapRef.current === trimmedQuery ? trimmedQuery : deferredQuery
  );
  // Keywords AND together; "quoted" runs must match as whole phrases.
  const parsedQuery = useMemo(() => parseSearchQuery(feedQuery), [feedQuery]);
  const structuredFiltersOn = hasActiveFilters(filters);
  const filtersActive = activeTag !== null || activeDay !== null || statsDrilldown !== null || trimmedQuery.length > 0 || structuredFiltersOn;

  // Tag, day, stats, and structured filters are one intersection shared by
  // both retrieval paths. Keeping this corpus explicit prevents semantic
  // scoring from doing work outside the current view (and makes Tag + Filter
  // combinations behave exactly like ordinary keyword search).
  const semanticScopeActive = activeTag !== null || activeDay !== null || statsDrilldown !== null || structuredFiltersOn;
  const searchScopeMemos = useMemo(() => {
    if (!semanticScopeActive) return activeMemos;
    return filterPreservingId(activeMemos, editingId, (memo) =>
      memoMatchesSearchScope(memo, { activeTag, activeDay, statsDrilldown, filters })
    );
  }, [activeMemos, activeTag, activeDay, statsDrilldown, filters, editingId, semanticScopeActive]);
  const semanticScopeIds = useMemo(
    () => (semanticScopeActive ? new Set(searchScopeMemos.map((memo) => memo.id)) : null),
    [searchScopeMemos, semanticScopeActive]
  );

  /**
   * How a landed ranking reaches the feed. The single biggest reorder in the
   * app — every card can move at once, and rows sharing no keyword with the
   * query join the list — used to be the one feed reorder that cut instead of
   * moving: arrivals played their entrance while everything the reader was
   * already looking at teleported. It reads as a filter change, so it moves
   * like one (swapFeed, wired in below: the swap needs state declared after
   * this call, and a ranking can only land long after the first render).
   */
  const publishSemanticRef = useRef<(commit: () => void) => void>((commit) => commit());
  const publishSemanticResults = useCallback((commit: () => void) => publishSemanticRef.current(commit), []);

  // Semantic ranking rides the same search box. Keyword/phrase matching stays
  // active as the high-confidence tier; semantic results add related memos.
  // Ranking only runs in the memos view: Trash has its own keyword-only
  // search and review none, so the hook sees their query as empty.
  // Activation also waits for phase "ready": the sealed index only opens with
  // the cache key adopted from the first authenticated response, and starting
  // earlier misreads "not decryptable yet" as "no index", throwing away the
  // persisted vectors and re-embedding the whole notebook on every refresh.
  // It also waits out a cold start's background pages: reconciling against
  // the partial set would prune (and save) the vectors of every memo not yet
  // loaded, then embed them all again as their pages arrive.
  const semantic = useSemanticSearch(
    semanticOn && phase === "ready" && !bootstrapLoad,
    confirmedActiveMemos,
    view === "memos" ? feedQuery : "",
    semanticScopeIds,
    publishSemanticResults
  );
  // Gated on the switch as well as the hook's own state: the hook drops its
  // results from an effect, a commit later than the click that flipped the
  // switch, and the swap animating that click has to see the keyword-only
  // list it is switching back to.
  const semanticResults = semanticOn && view === "memos" ? semantic.results : null;
  // The previous query's ranking, held while this one is on its way: its
  // rows keep their places (the feed moves once, when the answer lands), but
  // nothing counts, announces or marks them as answers to the current text.
  const semanticStale = semanticResults !== null && semantic.stale;
  // The model download lives at app level (it outlives the settings panel),
  // so the Brain shows it as unfinished work too: closing the panel never
  // hides a running download.
  // Only the phase and the hook's busy bit reach App: the counters behind them
  // tick per batch and per slice, and only the settings panel shows them.
  const modelPhase = useModelDownloadPhase();
  const modelBusy = modelPhase === "downloading" || modelPhase === "activating";
  const semanticBusy = modelBusy || semantic.status === "preparing" || semantic.status === "indexing" || semantic.queryBusy;
  // Busy or stopped, the Brain opens the details panel rather than toggling.
  const semanticMonitor = semanticBusy || semantic.status === "error";
  // Its state in words for the button's accessible name — the counts stay
  // in the bubble and the panel.
  const semanticState =
    semantic.status === "error"
      ? tr("stopped", "已停止")
      : modelBusy
        ? modelPhase === "downloading"
          ? tr("downloading the model", "模型下载中")
          : tr("starting the model", "模型启动中")
        : semantic.status === "indexing"
          ? tr("indexing", "索引中")
          : semantic.queryBusy
            ? tr("working", "正在工作")
            : semantic.status === "preparing"
              ? tr("loading the model", "模型加载中")
              : null;
  // This query's ranking is still on its way. The keyword tier answers within
  // the keystroke, meaning answers a beat later, so a feed with nothing in it
  // yet is "still looking" — saying "no matching memos" there makes the app
  // contradict itself half a second later on every search whose answer is
  // semantic. Only for a live index: with no vectors to rank, or the model
  // still loading, the keyword answer is the whole answer.
  const semanticPending =
    semanticOn &&
    view === "memos" &&
    (semanticResults === null || semanticStale) &&
    !queryIsEmpty(parsedQuery) &&
    semantic.indexedMemos > 0 &&
    (semantic.status === "ready" || semantic.status === "indexing");
  useEffect(() => {
    try {
      if (semanticOn) localStorage.setItem("memo:semantic-search", "1");
      else localStorage.removeItem("memo:semantic-search");
    } catch {
      // Preference persistence is best-effort.
    }
  }, [semanticOn]);
  // Toggling semantic search on a device without the model routes straight
  // to the download dialog instead of leaving a silently dead switch.
  useEffect(() => {
    if (semantic.status !== "model-missing") return;
    setSemanticOn(false);
    setEnableSemanticWhenReady(true);
    setModelSettingsOpen(true);
  }, [semantic.status]);

  // The live feed lenses, for async work that lands later (checkbox toggle
  // batches read this at commit time instead of a render-stale capture).
  const feedContextRef = useRef({ view, filters, statsDrilldown, sortKey, parsedQuery });
  feedContextRef.current = { view, filters, statsDrilldown, sortKey, parsedQuery };
  // The lenses as of the latest render, for a toast action that runs later.
  const lensRef = useRef({ view, activeTag, activeDay, statsDrilldown, filters, parsedQuery });
  lensRef.current = { view, activeTag, activeDay, statsDrilldown, filters, parsedQuery };

  const visibleMemos = useMemo(() => {
    let list = searchScopeMemos;
    if (semanticResults) {
      // Hybrid retrieval is a union: an exact keyword/phrase match can never
      // disappear behind the semantic threshold, and meaning adds results
      // that share no literal text. The keyword tier stays first; semantic
      // score ranks within it and then ranks semantic-only matches. A stale
      // ranking (the previous query's) orders the same way, so keyword hits
      // keep their places and its semantic-only rows stay put, dimmed, until
      // the new ranking replaces them in one move.
      const hybridScores = new Map<string, number>();
      list = filterPreservingId(list, editingId, (memo) => {
        const score = hybridSearchScore(memoMatchesQuery(memo, parsedQuery), semanticResults.get(memo.id));
        if (score === null) return false;
        hybridScores.set(memo.id, score);
        return true;
      });
      const compare = SORT_COMPARATORS[sortKey];
      return [...list].sort((a, b) => {
        const scoreDelta = (hybridScores.get(b.id) ?? -1) - (hybridScores.get(a.id) ?? -1);
        if (scoreDelta !== 0) return scoreDelta;
        if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
        return compare(a, b);
      });
    }
    if (!queryIsEmpty(parsedQuery)) {
      list = filterPreservingId(list, editingId, (memo) => memoMatchesQuery(memo, parsedQuery));
    }
    const compare = SORT_COMPARATORS[sortKey];
    return [...list].sort((a, b) => {
      if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
      return compare(a, b);
    });
  }, [searchScopeMemos, parsedQuery, semanticResults, editingId, sortKey]);

  // The day's frozen batch, resolved against live truth: edits show through
  // (ids point at whatever the memo says now), deletions drop out, and the
  // draw order itself never reshuffles mid-day. A memo set aside with "Not
  // again" leaves it at once, and comes back to its place if that is undone.
  const reviewMemos = useMemo(() => {
    if (!reviewDay) return [];
    const list: Memo[] = [];
    for (const id of reviewDay.ids) {
      if (reviewHiddenSet.has(id)) continue;
      const stored = syncState.memos.get(id);
      const memo = stored ? withOptimistic(stored, optimisticMemos) : null;
      if (memo && !memo.deletedAt) list.push(memo);
    }
    return list;
  }, [reviewDay, syncState.memos, optimisticMemos, reviewHiddenSet]);
  const reviewIds = useMemo(() => reviewMemos.map((memo) => memo.id), [reviewMemos]);
  const reviewIdsRef = useRef(reviewIds);
  reviewIdsRef.current = reviewIds;
  // Seen is kept by day, so a re-deal mid-day keeps what was already read.
  const reviewSeenIds = useMemo<ReadonlySet<string>>(
    () => new Set(reviewDay && reviewSeen.day === reviewDay.day ? reviewSeen.ids : []),
    [reviewDay, reviewSeen]
  );
  const reviewSeenCount = useMemo(() => reviewIds.filter((id) => reviewSeenIds.has(id)).length, [reviewIds, reviewSeenIds]);

  // Trash search is keywords only — no semantic tier, no facets — over the
  // trashed memos alone, in their deletion order.
  const trashSearch = useDeferredValue(trashQuery.trim().toLowerCase());
  const trashFeedMemos = useMemo(() => {
    const parsed = parseSearchQuery(trashSearch);
    return queryIsEmpty(parsed) ? trashedMemos : trashedMemos.filter((memo) => memoMatchesQuery(memo, parsed));
  }, [trashedMemos, trashSearch]);

  const feedMemos = view === "trash" ? trashFeedMemos : view === "review" ? reviewMemos : visibleMemos;
  // What select mode can pick: an unsent memo has nothing a batch could act on yet.
  const visibleFeedIds = useMemo(() => feedMemos.filter((memo) => !sendStates.has(memo.id)).map((memo) => memo.id), [feedMemos, sendStates]);
  const visibleSelected = useMemo(() => selectionWithinVisibleIds(selected, visibleFeedIds), [selected, visibleFeedIds]);
  // Resolved every render, so a sync that deletes the memo closes its sheet.
  const tagMemoMatch = tagMemoId ? syncState.memos.get(tagMemoId) : null;
  const tagMemo = tagMemoMatch && !tagMemoMatch.deletedAt ? tagMemoMatch : null;
  const relatedMemoMatch = relatedMemoId ? syncState.memos.get(relatedMemoId) : null;
  const relatedMemo = relatedMemoMatch && !relatedMemoMatch.deletedAt ? relatedMemoMatch : null;

  // One vector per memo, from the index semantic search keeps: built only
  // while a surface that compares memos is up, and cached on the index object
  // (lib/semanticNeighbors), so reopening one costs nothing.
  const comparingMemos = relatedMemo !== null || storageOpen || tagMemo !== null || bulkTagOpen;
  const semanticVectors = useMemo(
    () => (comparingMemos && semantic.index ? memoVectorsOf(semantic.index) : null),
    [comparingMemos, semantic.index]
  );
  // Tags the nearest tagged memos carry, offered first in the tag sheet. Read
  // when the sheet opens (and when the index changes under it), not on every
  // sync, so its chips don't reshuffle while the reader is choosing.
  const recommendedTags = useMemo(() => {
    if (!semanticVectors) return EMPTY_TAGS;
    const targets = tagMemo ? [tagMemo.id] : bulkTagOpen ? [...visibleSelected] : [];
    if (targets.length === 0) return EMPTY_TAGS;
    const memosNow = syncStateRef.current.memos;
    const liveTagsOf = (id: string) => {
      const memo = memosNow.get(id);
      return memo && !memo.deletedAt ? tagsOf(memo) : EMPTY_TAGS;
    };
    // Never a tag every target already carries: adding it would change nothing.
    let owned: Set<string> | undefined;
    for (const id of targets) {
      const tags = liveTagsOf(id);
      owned = owned ? new Set(tags.filter((tag) => owned!.has(tag))) : new Set(tags);
    }
    const found = recommendTags(semanticVectors, targets, liveTagsOf, { owned });
    return found.length > 0 ? found : EMPTY_TAGS;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the targets' identity, not each sync's copy of them
  }, [semanticVectors, tagMemo?.id, bulkTagOpen, visibleSelected]);

  // The feed renders in pages: the first FEED_PAGE rows immediately, more as
  // the sentinel scrolls near. Keeps first paint and filter swaps flat no
  // matter how many memos exist.
  // Object identity is the generation token: revisiting an earlier query must
  // still start a fresh window rather than reviving that query's old cap.
  // The lenses are what open a new list — semantic search by being switched
  // on or off, NOT by re-ranking. Keying on the ranked map itself made every
  // re-rank a new generation, and a re-rank needs no reason of its own: an
  // edit anywhere reconciles the index, which re-runs the query and hands
  // back an identically ordered but freshly built map. A reader 200 rows into
  // their results watched the feed truncate to one page under them and the
  // browser clamp their scroll into whatever was left.
  const feedQueryKey = view === "trash" ? `trash:${trashSearch}` : feedQuery;
  const feedWindowKey = useMemo(() => ({}), [view, activeTag, activeDay, statsDrilldown, feedQueryKey, filters, sortKey, semanticOn]);
  const [renderWindow, setRenderWindow] = useState<FeedWindow<object>>({ key: {}, cap: FEED_PAGE });
  // Resolve a stale generation synchronously during render. An effect would
  // reconcile the previous, potentially huge window once before shrinking it.
  const renderCap = feedWindowCap(renderWindow, feedWindowKey, FEED_PAGE);
  const renderedFeedMemos = useMemo(() => {
    const rendered = feedMemos.slice(0, renderCap);
    if (!editingId || rendered.some((memo) => memo.id === editingId)) return rendered;
    const editingMemo = feedMemos.find((memo) => memo.id === editingId);
    return editingMemo ? [...rendered, editingMemo] : rendered;
  }, [feedMemos, renderCap, editingId]);
  const hasMoreFeed = feedMemos.length > renderCap;

  // Search feedback. The literal keyword hits are what get highlighted and
  // counted as found; with semantic search on, the rest of the list is what
  // meaning added. Memo text is lowercased once per snapshot (search.ts), so
  // a second pass over the result list costs little.
  const searching = view === "memos" && !queryIsEmpty(parsedQuery);
  // Trash's keyword search answers the same way: a count line, its hits
  // marked in the cards, the settled count read out. Every result there is
  // a literal hit.
  const trashParsedQuery = useMemo(() => parseSearchQuery(trashSearch), [trashSearch]);
  const trashSearching = view === "trash" && !queryIsEmpty(trashParsedQuery);
  const trashHitIds = useMemo(() => (trashSearching ? new Set(trashFeedMemos.map((memo) => memo.id)) : null), [trashSearching, trashFeedMemos]);
  const keywordHitIds = useMemo(() => {
    if (!searching) return null;
    const ids = new Set<string>();
    for (const memo of visibleMemos) if (memoMatchesQuery(memo, parsedQuery)) ids.add(memo.id);
    return ids;
  }, [searching, visibleMemos, parsedQuery]);
  // Held stale, the semantic-only rows answer the previous text: they are
  // no one's "related" count until this query's ranking lands.
  const relatedCount = useMemo(
    () =>
      keywordHitIds && semanticResults && !semanticStale
        ? visibleMemos.filter((memo) => !keywordHitIds.has(memo.id) && semanticResults.has(memo.id)).length
        : 0,
    [keywordHitIds, semanticResults, semanticStale, visibleMemos]
  );
  // What meaning alone found carries a badge, and its run (after every
  // keyword hit) opens under a line saying so. A stale ranking's rows keep
  // both: they hold their places, dimmed, until the new answer lands.
  const semanticOnlyIds = useMemo(() => {
    if (!keywordHitIds || !semanticResults) return null;
    const ids = new Set<string>();
    for (const memo of visibleMemos) if (!keywordHitIds.has(memo.id) && semanticResults.has(memo.id)) ids.add(memo.id);
    return ids;
  }, [keywordHitIds, semanticResults, visibleMemos]);
  const firstRelatedId = useMemo(
    () => (semanticOnlyIds?.size ? visibleMemos.find((memo) => semanticOnlyIds.has(memo.id))?.id ?? null : null),
    [semanticOnlyIds, visibleMemos]
  );
  // Pins lead the list wherever it keeps the reader's order — not while
  // meaning ranks a search, nor in Trash or a review's draw. Their run gets
  // a line and a beat after it, when there is a rest of the list to part.
  const pinsFloat = view === "memos" && !semanticResults;
  const pinnedRun = useMemo(() => {
    if (!pinsFloat) return 0;
    let run = 0;
    while (run < feedMemos.length && feedMemos[run].pinnedAt) run += 1;
    return run < feedMemos.length ? run : 0;
  }, [pinsFloat, feedMemos]);
  const searchNeedleList = useMemo(
    () => (searching ? searchNeedles(parsedQuery) : trashSearching ? searchNeedles(trashParsedQuery) : []),
    [searching, parsedQuery, trashSearching, trashParsedQuery]
  );
  const feedRef = useRef<HTMLElement | null>(null);
  useSearchHighlight(feedRef, searchNeedleList, searching ? keywordHitIds : trashHitIds);

  // Daily review's quiet progress: a card read on screen (or opened, pinned,
  // edited) counts as seen for the day; once the whole set is, the feed says
  // so after its last card — the one time it is spoken, too.
  const reviewDayRef = useRef(reviewDay);
  reviewDayRef.current = reviewDay;
  const markReviewSeen = useCallback(
    (id: string) => {
      const day = reviewDayRef.current?.day;
      if (!day) return;
      const current = reviewSeenRef.current;
      // Another tab of this device may have seen cards meanwhile.
      let next = current;
      const stored = loadReviewSeen();
      if (stored.day === day) for (const seenId of stored.ids) next = withReviewSeen(next, day, seenId);
      next = withReviewSeen(next, day, id);
      if (next === current) return;
      const ids = reviewIdsRef.current;
      const doneBefore = current.day === day && ids.every((reviewId) => current.ids.includes(reviewId));
      reviewSeenRef.current = next;
      persistReviewSeen(next);
      setReviewSeen(next);
      if (!doneBefore && ids.length > 0 && ids.every((reviewId) => next.ids.includes(reviewId))) {
        const title = reviewFinishTitle(ids.length, tr, formatNumber);
        announce(tr(`${title}. A new set tomorrow`, `${title}。明天再抽新的一组`));
      }
    },
    [formatNumber, tr]
  );
  useReviewSeen(feedRef, view === "review" && phase === "ready" ? reviewIds : NO_REVIEW_IDS, reviewSeenIds, markReviewSeen);

  // The sidebar row's mark: a dot while today's set still has cards to see —
  // including a set not dealt yet, if there is anything to deal — and
  // nothing once it is done; in the review itself, how far it has got.
  const reviewDealtToday = reviewDayValid(reviewDay, reviewSettings);
  const reviewNeedsDeal = !reviewDealtToday || reviewDay.ids.length === 0;
  const reviewCanDeal = useMemo(
    () => reviewNeedsDeal && eligibleReviewMemos(activeMemos, reviewSettings, new Date(), reviewHiddenSet).length > 0,
    [reviewNeedsDeal, activeMemos, reviewSettings, reviewHiddenSet]
  );
  const reviewPending = reviewCanDeal || (reviewDealtToday && reviewSeenCount < reviewIds.length);
  const reviewTotal = reviewIds.length;
  const reviewNavMark = useMemo(() => {
    if (view === "review") {
      if (!reviewDealtToday || reviewTotal === 0) return null;
      return (
        <span className="nav-count review-nav-count">
          <span aria-hidden="true">{`${formatNumber(reviewSeenCount)}/${formatNumber(reviewTotal)}`}</span>
          <span className="sr-only">{tr(`${reviewSeenCount} of ${reviewTotal} revisited`, `已回顾 ${reviewSeenCount} / ${reviewTotal}`)}</span>
        </span>
      );
    }
    return reviewPending ? <span className="nav-review-dot" role="img" aria-label={tr("Not revisited yet today", "今天还没看")} /> : null;
  }, [view, reviewDealtToday, reviewTotal, reviewSeenCount, reviewPending, formatNumber, tr]);
  // What the settings dialog offers to bring back: set-aside memos that still exist.
  const reviewHiddenCount = useMemo(
    () => reviewHidden.filter((id) => syncState.memos.get(id)?.deletedAt === null).length,
    [reviewHidden, syncState.memos]
  );
  // A tag, day, stats bar or filter quietly narrows what the query searches;
  // the result line and the empty state say so instead of implying the whole
  // notebook was searched.
  const otherScopeOn = activeDay !== null || statsDrilldown !== null || structuredFiltersOn;
  const searchScopeText = !semanticScopeActive
    ? null
    : activeTag
      ? otherScopeOn
        ? tr(`in #${activeTag} with filters`, `在 #${activeTag} 的筛选范围内`)
        : tr(`in #${activeTag}`, `在 #${activeTag} 中`)
      : tr("within the current filters", "在当前筛选范围内");
  // Matches the scope hides, offered when the scoped search comes up empty.
  const outsideHitCount = useMemo(() => {
    if (!searching || !semanticScopeActive || feedMemos.length > 0) return 0;
    let total = 0;
    for (const memo of activeMemos) if (memoMatchesQuery(memo, parsedQuery)) total += 1;
    return total;
  }, [searching, semanticScopeActive, feedMemos.length, activeMemos, parsedQuery]);
  const foundCount = (keywordHitIds?.size ?? 0) + relatedCount;
  const searchSummary = !searching
    ? ""
    : `${
        searchScopeText
          ? tr(`Found ${count(foundCount, "memo")} ${searchScopeText}`, `${searchScopeText}找到 ${count(foundCount, "memo")}`)
          : tr(`Found ${count(foundCount, "memo")}`, `找到 ${count(foundCount, "memo")}`)
      }${relatedCount > 0 ? tr(` · ${relatedCount} related by meaning`, ` · 其中 ${relatedCount} 条意思相近`) : ""}`;
  // While meaning is still on its way the count is about to grow, so the
  // line says so in words — and its figures roll when the answer lands
  // instead of snapping from "3" to "7 · 4 related".
  const searchPendingNote = semanticPending ? tr(" · looking for related…", " · 正在查找相关…") : "";
  const searchSummaryLine = !searching ? null : (
    <>
      {tr("Found ", `${searchScopeText ?? ""}找到 `)}
      <RollingCount value={foundCount} unit="memo" />
      {tr(searchScopeText ? ` ${searchScopeText}` : "", "")}
      {relatedCount > 0 ? (
        <>
          {tr(" · ", " · 其中 ")}
          <RollingText value={relatedCount} />
          {tr(" related by meaning", " 条意思相近")}
        </>
      ) : null}
      {searchPendingNote ? <span className="search-summary-pending">{searchPendingNote}</span> : null}
    </>
  );
  const trashSummary = trashSearching
    ? tr(`Found ${formatNumber(trashFeedMemos.length)} in Trash`, `回收站中找到 ${formatNumber(trashFeedMemos.length)} 条`)
    : "";
  const trashSummaryLine = !trashSearching ? null : (
    <>
      {tr("Found ", "回收站中找到 ")}
      <RollingText value={trashFeedMemos.length} />
      {tr(" in Trash", " 条")}
    </>
  );
  const searchEmptyTitle = searchScopeText
    ? tr(`No matching memos ${searchScopeText}`, `${searchScopeText}没有找到相关笔记`)
    : tr("No matching memos", "没有找到相关笔记");
  // The summary stays mounted through Trash and All memos so it can fold
  // in under the search box and back out; folding, it keeps its last line.
  const summaryShown = (searching || trashSearching) && feedMemos.length > 0;
  const summaryLineRef = useRef<ReactNode>(null);
  if (summaryShown) summaryLineRef.current = searching ? searchSummaryLine : trashSummaryLine;
  // A feed emptied by its lenses, with no search up: the title names them
  // (a day keeps its year: the trail's chip drops it, but the feed spans
  // years), and one press lifts them. The tag stays — it is where the reader
  // is, not what narrowed the list; alone, the way out is All memos.
  const lensEmpty = ((): { title: string; body: string; action: string; onAction: () => void; home?: boolean } | null => {
    if (view !== "memos" || searching) return null;
    const fullDay = (key: string) => statsDrilldownLabel({ kind: "day", day: key }, locale);
    const facets = FACET_ROWS.filter((row) => filters[row.key]);
    const { dateFrom, dateTo } = filters;
    const ranged = dateFrom !== null || dateTo !== null;
    const lenses = (activeDay ? 1 : 0) + (ranged ? 1 : 0) + (statsDrilldown ? 1 : 0) + facets.length;
    if (lenses === 0) {
      if (!activeTag) return null;
      return {
        title: tr(`No memos in #${activeTag}`, `#${activeTag} 下没有笔记`),
        body: tr("Head back to all your memos.", "回到全部笔记看看"),
        action: tr("Show all memos", "显示全部笔记"),
        // Called on a press, long after the callbacks below are declared.
        onAction: () => showAll(),
        home: true
      };
    }
    const body =
      lenses > 1
        ? activeTag
          ? tr(`Clear them to see everything in #${activeTag}.`, `清除后显示 #${activeTag} 下的全部笔记`)
          : tr("Clear them to see all your memos.", "清除后显示全部笔记")
        : activeTag
          ? tr(`Clear it to see everything in #${activeTag}.`, `清除后显示 #${activeTag} 下的全部笔记`)
          : tr("Clear it to see all your memos.", "清除后显示全部笔记");
    const lift = { body, onAction: () => clearRefinements() };
    if (lenses > 1) return { ...lift, title: tr("No memos match these filters", "没有符合这些筛选条件的笔记"), action: tr("Clear filters", "清除筛选") };
    if (activeDay) return { ...lift, title: tr(`No memos on ${fullDay(activeDay)}`, `${fullDay(activeDay)} 没有笔记`), action: tr("Clear date", "清除日期") };
    if (statsDrilldown) {
      const label = statsDrilldownLabel(statsDrilldown, locale);
      return { ...lift, title: tr(`No memos for ${label}`, `${label} 没有笔记`), action: tr("Clear statistics filter", "清除统计筛选") };
    }
    if (ranged) {
      const [lo, hi] = dateFrom !== null && dateTo !== null && dateTo < dateFrom ? [dateTo, dateFrom] : [dateFrom, dateTo];
      const title =
        lo !== null && hi !== null
          ? lo === hi
            ? tr(`No memos on ${fullDay(lo)}`, `${fullDay(lo)} 没有笔记`)
            : tr(`No memos from ${fullDay(lo)} to ${fullDay(hi)}`, `${fullDay(lo)} 至 ${fullDay(hi)} 没有笔记`)
          : lo !== null
            ? tr(`No memos since ${fullDay(lo)}`, `${fullDay(lo)} 以来没有笔记`)
            : tr(`No memos up to ${fullDay(hi!)}`, `${fullDay(hi!)} 及之前没有笔记`);
      return { ...lift, title, action: tr("Clear date range", "清除日期范围") };
    }
    const row = facets[0];
    return {
      ...lift,
      title: row.key === "noTags" ? tr("No untagged memos", "没有无标签的笔记") : tr(`No memos ${row.en.toLowerCase()}`, `没有${row.zh}的笔记`),
      action: tr(`Clear “${row.en}”`, `清除「${row.zh}」`)
    };
  })();
  // A cold start renders its first page while older ones load behind it.
  // Until they are all in, an empty list must not speak for the whole
  // notebook — "Trash is empty", "No memos in #tag" and its way out: it says
  // the load is under way and how far it has got, as the meaning search's
  // pending line does, and offers no exit from a list that may yet fill. A
  // day's review is drawn from what is loaded (drawReviewDay) and keeps its
  // own words.
  const coldLoadEmpty = ((): { title: string; body: string } | null => {
    if (!bootstrapLoad || view === "review") return null;
    const loaded = formatNumber(loadedMemoCount);
    const soFar =
      bootstrapLoad.total === null
        ? tr(`${loaded} loaded so far`, `已载入 ${loaded} 条`)
        : tr(`${loaded} of ${formatNumber(bootstrapLoad.total)} loaded so far`, `已载入 ${loaded} / ${formatNumber(bootstrapLoad.total)} 条`);
    return {
      title: tr("Still loading your memos…", "仍在载入笔记…"),
      body: view === "trash" ? tr(`${soFar}, and none are in Trash yet.`, `${soFar}，回收站里暂时还没有`) : tr(`${soFar}, and none match yet.`, `${soFar}，暂时还没有相关笔记`)
    };
  })();
  // What the polite live region reads: the settled answer, not every
  // keystroke's (or the "still looking" state's) intermediate one.
  const searchSettled =
    searching && !semanticPending
      ? feedMemos.length === 0
        ? coldLoadEmpty?.title ?? searchEmptyTitle
        : searchSummary
      : trashSearching
        ? trashFeedMemos.length === 0
          ? coldLoadEmpty?.title ?? tr("No matching memos in Trash", "回收站里没有相关笔记")
          : trashSummary
        : "";
  const [searchAnnouncement, setSearchAnnouncement] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchAnnouncement(searchSettled), searchSettled ? 400 : 0);
    return () => window.clearTimeout(timer);
  }, [searchSettled]);
  const searchText = searchComposition ?? query;
  const trashText = trashComposition ?? trashQuery;
  const searchPlaceholder = activeTag
    ? semanticOn
      ? tr(`Search #${activeTag} by meaning`, `按意思搜索 #${activeTag}`)
      : tr(`Search #${activeTag}`, `搜索 #${activeTag}`)
    : semanticOn
      ? tr("Search by meaning", "按意思搜索")
      : tr("Search memos", "搜索笔记");
  const searchSyntaxHint = tr("Space separates keywords (all must match); “quotes” match an exact phrase.", "空格分隔多个关键词（须全部命中）；“引号”匹配完整短语。");

  // Typing opens a new result list, and a new list starts at the top — the
  // same rule every other lens follows through changeFeed. Search reached the
  // feed straight from the input instead (moving the feed on every keystroke
  // would be worse than not moving it at all), so it was the one lens that
  // left the reader's old offset in place: the shorter document clamped it,
  // and they landed partway down results they had never scrolled through.
  // Before paint, so the new list is never painted at the stale offset first.
  const feedQueryScrollRef = useRef(feedQueryKey);
  useLayoutEffect(() => {
    if (feedQueryScrollRef.current === feedQueryKey) return;
    feedQueryScrollRef.current = feedQueryKey;
    window.scrollTo(0, 0);
  }, [feedQueryKey]);

  const feedSentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!hasMoreFeed) return;
    const node = feedSentinelRef.current;
    if (!node) return;
    // Re-created after every cap bump so a still-visible sentinel re-fires.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          // The appended page is pure lookahead (the sentinel fires ~1200px
          // early), so it renders as a transition: clicks and keystrokes
          // interrupt the 80-row reconcile instead of waiting behind it.
          startTransition(() => setRenderWindow((current) => advanceFeedWindow(current, feedWindowKey, FEED_PAGE)));
        }
      },
      { rootMargin: "1200px 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feedWindowKey, hasMoreFeed, renderCap]);

  function closeDrawer(afterClose?: () => void) {
    if (!drawerOpen) {
      afterClose?.();
      return;
    }
    if (afterClose) drawerAfterCloseRef.current.push(afterClose);
    if (drawerClosing) return;
    setDrawerClosing(true);
    window.clearTimeout(drawerCloseTimerRef.current);
    // Under reduced motion the drawer fades out on --t-fast instead of
    // sliding on --t-exit (app.css); either way it is gone when this fires.
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? T_FAST : EXIT_MS;
    drawerCloseTimerRef.current = window.setTimeout(finishDrawerClose, delay);
  }

  /** The drawer's last beat: gone, and whatever waited for it runs. */
  function finishDrawerClose() {
    window.clearTimeout(drawerCloseTimerRef.current);
    setDrawerOpen(false);
    setDrawerClosing(false);
    if (drawerAfterCloseRef.current.length > 0) {
      window.cancelAnimationFrame(drawerCallbackFrameRef.current);
      drawerCallbackFrameRef.current = window.requestAnimationFrame(() => {
        const callbacks = drawerAfterCloseRef.current.splice(0);
        for (const callback of callbacks) callback();
      });
    }
  }

  // The drawer exists only below 900px. Widened past it (an iPad turned to
  // landscape), the sidebar is back in the layout and the drawer has nothing
  // left to cover — it goes at once, taking its modal lock, inert page and
  // focus trap with it, instead of trapping Tab behind a hidden toggle.
  useEffect(() => {
    if (!drawerOpen || typeof window.matchMedia !== "function") return;
    const narrow = window.matchMedia("(max-width: 900px)");
    const onChange = () => {
      if (!narrow.matches) finishDrawerClose();
    };
    narrow.addEventListener?.("change", onChange);
    return () => narrow.removeEventListener?.("change", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finishDrawerClose only touches setters and refs
  }, [drawerOpen]);

  // A leftward swipe on the open drawer closes it (touch only); installed to
  // the home screen, a swipe in from the left edge opens it.
  useDrawerSwipe(drawerRef, drawerBackdropRef, drawerOpen, () => closeDrawer());
  useDrawerEdgeSwipe(drawerRef, drawerBackdropRef, drawerOpen, phase === "ready", () => setDrawerOpen(true));

  useEffect(
    () => () => {
      window.clearTimeout(drawerCloseTimerRef.current);
      window.cancelAnimationFrame(drawerCallbackFrameRef.current);
      drawerAfterCloseRef.current = [];
    },
    []
  );

  /**
   * A new list for the feed, moved by the feed's motion layer: shared cards
   * glide to their new places, departures sink, arrivals rise. A cut while
   * the phone drawer is open (its own closing slide is the motion).
   *
   * `rewind` separates the two kinds of reorder. A new result list (a filter,
   * a tag, the sort key) starts over: back to page one, back to the top —
   * the scroll reset is part of the change, so the cards move from where
   * the reader saw them to where they will. A re-ranking of the list the
   * reader is already in (semantic scores landing) keeps both their page and
   * their place — collapsing the window under them would drop them somewhere
   * else entirely.
   */
  const swapFeed = useCallback(
    (apply: () => void, { rewind, morph = true }: { rewind: boolean; morph?: boolean }) => {
      feedMotion.run(
        "lens",
        [],
        () => {
          try {
            flushSync(() => {
              if (rewind) setRenderWindow((current) => ({ ...current, cap: FEED_PAGE }));
              apply();
            });
          } finally {
            // The swap's lens change has been recorded (or there was none).
            navIntentRef.current = "replace";
          }
          if (rewind) window.scrollTo(0, 0);
        },
        // `morph: false` is a swap the browser already animated (a Back swipe
        // with its own slide): moving the feed on top would show it twice.
        { motion: drawerOpen || !morph ? "none" : "auto" }
      );
    },
    [drawerOpen, feedMotion]
  );

  const navLens = useMemo<NavLens>(
    () => ({ view, tag: activeTag, day: activeDay, drilldown: statsDrilldown, filters, query }),
    [view, activeTag, activeDay, statsDrilldown, filters, query]
  );
  const navLensRef = useRef(navLens);
  navLensRef.current = navLens;

  /** Measure the reading place before the feed changes under the reader. */
  const noteLeavingPlace = useCallback(() => {
    const place = captureFeedPlace(FEED_PAGE);
    const id = currentNavIdRef.current;
    if (id) navStoreRef.current?.setPlace(id, place);
    if (isRootLens(navLensRef.current)) rootPlaceRef.current = place;
  }, []);

  /**
   * A lens the reader has been in before (Back/Forward, the ⌂ pill): the
   * same morph, but landing on the card they left rather than the top. The
   * restore itself runs in the layout effect below, once the list exists.
   */
  const returnToFeed = useCallback(
    (apply: () => void, place: NavPlace | null, intent: "push" | "replace", morph = true) => {
      swapFeed(
        () => {
          navIntentRef.current = intent;
          pendingPlaceRef.current = place;
          apply();
          setPlaceTick((tick) => tick + 1);
        },
        { rewind: place === null, morph }
      );
    },
    [swapFeed]
  );

  /**
   * The reading place a move to `target` should land on, if it is a lens
   * the reader has just left: All memos (where ⌂ goes back to), or the entry
   * under this one in Back — the tag a search was typed in, the list a chip
   * narrowed. Any other lens is a new list, and starts at the top.
   */
  const returnPlaceFor = useCallback((target: NavLens): NavPlace | null => {
    if (lensesEqual(target, navLensRef.current)) return null;
    if (isRootLens(target)) return rootPlaceRef.current;
    const id = currentNavIdRef.current;
    const below = id ? navStoreRef.current?.below(id) : null;
    return below && lensesEqual(below.lens, target) ? below.place : null;
  }, []);

  /**
   * A discrete lens change: a new result list, and a new Back step. The
   * one path every control takes — tag rows, heatmap days, chips and their
   * ×, crumbs, the search's × and Esc, presets, Trash, Daily review — so they
   * all behave alike. `to` names the lens the change leads to (from the one
   * on screen); one the reader has just left lands back on the card they
   * left it at, the way Back and ⌂ do, instead of rewinding to the top.
   */
  const changeFeed = useCallback(
    (apply: () => void, to?: (lens: NavLens) => NavLens) => {
      noteLeavingPlace();
      const place = to ? returnPlaceFor(to(navLensRef.current)) : null;
      if (place) {
        returnToFeed(apply, place, "push");
        return;
      }
      swapFeed(() => {
        navIntentRef.current = "push";
        apply();
      }, { rewind: true });
    },
    [swapFeed, noteLeavingPlace, returnPlaceFor, returnToFeed]
  );

  // Declared after the query-scroll effect above so a restored place wins
  // over its scroll-to-top. A place deep in the feed first widens the render
  // window (a synchronous re-render, still before paint) so its card exists.
  useLayoutEffect(() => {
    const place = pendingPlaceRef.current;
    if (!place) return;
    if (renderCap < place.cap && hasMoreFeed) {
      setRenderWindow({ key: feedWindowKey, cap: place.cap });
      return;
    }
    pendingPlaceRef.current = null;
    restoreFeedPlace(place);
  }, [placeTick, feedWindowKey, renderCap, hasMoreFeed]);

  // The wiring promised above the useSemanticSearch call.
  publishSemanticRef.current = (commit) => swapFeed(commit, { rewind: false });

  /** Search text set by a control: lands with the swap that animates it. */
  const swapQuery = useCallback((next: string) => {
    queryLeapRef.current = next.trim().toLowerCase();
    searchComposingRef.current = false;
    setSearchComposition(null);
    setQuery(next);
  }, []);
  /** Search text set by the keyboard: stays on the deferred path. */
  const typeQuery = useCallback(
    (next: string) => {
      queryLeapRef.current = null;
      setSearchComposition(null);
      // The keystroke that starts a search leaves the lens it was typed in:
      // one Back step per search (Back clears it again), and the place left
      // behind (All memos' too, for ⌂) is measured now. Later keystrokes
      // edit that entry in place.
      const current = navLensRef.current;
      if (next.trim() !== "" && current.query.trim() === "") {
        noteLeavingPlace();
        navIntentRef.current = "push";
      } else if (next.trim() === "" && current.query.trim() !== "") {
        // Typed back to nothing: the list the search was typed over returns,
        // at the card it was left at (measured by the first keystroke) — as
        // the × and Esc bring it back. The emptied query skips the deferral
        // so the list and its place land in one commit.
        const place = returnPlaceFor({ ...current, query: "" });
        if (place) {
          queryLeapRef.current = "";
          pendingPlaceRef.current = place;
          setPlaceTick((tick) => tick + 1);
        }
      }
      setQuery(next);
    },
    [noteLeavingPlace, returnPlaceFor]
  );

  /**
   * The lenses — tag, day, search, facets, sort, presets — change freely
   * while a memo is being edited: the feed keeps the editing row mounted
   * through every swap (filterPreservingId, renderedFeedMemos), so nothing is
   * lost. Only the views that would unmount the editor — Trash, Daily review,
   * select mode — wait for it, and they say so as a note, not an error: the
   * open editor is where the reader's attention goes back.
   */
  const holdForOpenEdit = useCallback(
    (destinationEn: string, destinationZh: string) => {
      if (!editingId) return false;
      showToast(tr(`Save or cancel the memo you’re editing, then ${destinationEn}.`, `先保存或取消正在编辑的笔记，再${destinationZh}`));
      const area = document.querySelector<HTMLTextAreaElement>(".editor-edit textarea");
      if (area) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        area.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
        area.focus({ preventScroll: true });
      }
      return true;
    },
    [editingId, showToast, tr]
  );

  const pickTag = useCallback(
    (path: string | null) => {
      if (view === "memos" && activeTag === path) {
        return;
      }
      changeFeed(
        () => {
          setActiveTag(path);
          setStatsDrilldown(null);
          setView("memos");
          // Inside a tag every memo carries it, so "No tags" would only ever
          // answer with an empty feed; the chip folds away with the move.
          if (path) setFilters((current) => (current.noTags ? { ...current, noTags: false } : current));
        },
        (lens) => ({
          ...lens,
          view: "memos",
          tag: path,
          drilldown: null,
          filters: path && lens.filters.noTags ? { ...lens.filters, noTags: false } : lens.filters
        })
      );
    },
    [view, activeTag, changeFeed]
  );

  const pickDay = useCallback(
    (key: string | null) => {
      if (view === "memos" && activeDay === key) {
        return;
      }
      changeFeed(
        () => {
          setActiveDay(key);
          // One date lens at a time: a heatmap day replaces a date range
          // (their intersection was a second chip and, mostly, an empty feed).
          if (key) setFilters((current) => (current.dateFrom !== null || current.dateTo !== null ? { ...current, dateFrom: null, dateTo: null } : current));
          setStatsDrilldown(null);
          setView("memos");
        },
        (lens) => ({
          ...lens,
          view: "memos",
          day: key,
          drilldown: null,
          filters: key ? { ...lens.filters, dateFrom: null, dateTo: null } : lens.filters
        })
      );
    },
    [view, activeDay, changeFeed]
  );

  const showAll = useCallback(() => {
    if (view === "memos" && activeTag === null && activeDay === null && statsDrilldown === null && query.length === 0 && !hasActiveFilters(filters)) {
      return;
    }
    // Home is a lens the reader has been in: back to the card they left
    // All memos at, not to the top of a reset window.
    noteLeavingPlace();
    returnToFeed(
      () => {
        setActiveTag(null);
        setActiveDay(null);
        setStatsDrilldown(null);
        swapQuery("");
        setFilters(EMPTY_FILTERS);
        // A selection belongs to the view it was made in.
        if (view !== "memos") {
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
        }
        setView("memos");
      },
      rootPlaceRef.current,
      "push"
    );
  }, [view, activeTag, activeDay, statsDrilldown, query, filters, noteLeavingPlace, returnToFeed, swapQuery]);

  /**
   * Lifts just the lenses that hide one memo (a just-created one, from its
   * toast), then brings its card into view and moves focus to it once the
   * feed has re-rendered. `missed` runs when no card ends up with focus (the
   * memo is gone, or lands past the rendered window), so the caller can put
   * focus back rather than leave it on <body>.
   *
   * `deep` is for a memo picked from anywhere in the notebook (the Storage
   * view's images): one in Trash is shown there, and one past the rendered
   * window widens it to reach the card, as a restored place deep in the
   * feed does, with the longer wait that rendering takes.
   */
  const revealIdRef = useRef<string | null>(null);
  const revealDeepRef = useRef(false);
  const revealMissRef = useRef<(() => void) | null>(null);
  const revealScrollStopRef = useRef<(() => void) | null>(null);
  const [revealTick, setRevealTick] = useState(0);
  useEffect(() => () => revealScrollStopRef.current?.(), []);
  const revealMemo = useCallback(
    (id: string, missed?: () => void, deep = false) => {
      // (Or a send the server does not have yet.)
      const memo = syncStateRef.current.memos.get(id) ?? sendQueue.get(id)?.memo;
      const trashed = Boolean(memo?.deletedAt);
      if (!memo || (trashed && !deep)) {
        missed?.();
        return;
      }
      const lens = lensRef.current;
      // Trash unmounts an open editor, so it waits for it as its nav item does.
      if (trashed && lens.view !== "trash" && holdForOpenEdit("open Trash", "打开回收站")) {
        missed?.();
        return;
      }
      revealIdRef.current = id;
      revealDeepRef.current = deep;
      revealMissRef.current = missed ?? null;
      setRevealTick((value) => value + 1);
      // Past the rendered window (an oldest-first feed) there is no card to
      // bring in; don't leave a jump armed for whenever paging reaches it.
      window.setTimeout(
        () => {
          if (revealIdRef.current !== id) return;
          revealIdRef.current = null;
          const miss = revealMissRef.current;
          revealMissRef.current = null;
          miss?.();
        },
        deep ? 3000 : 1000
      );
      changeFeed(() => {
        if (trashed) {
          // Trash's own search could hide it; the feed's lenses don't apply there.
          setTrashQuery("");
          setTrashComposition(null);
          trashComposingRef.current = false;
          if (lens.view !== "trash") {
            setStatsDrilldown(null);
            setSelectMode(false);
            setSelected(new Set());
            setConfirmBatchDelete(false);
            setView("trash");
          }
          return;
        }
        if (!memoMatchesQuery(memo, lens.parsedQuery)) swapQuery("");
        const tag = lens.activeTag;
        if (tag && !tagsOf(memo).some((path) => tagMatches(path, tag))) setActiveTag(null);
        if (lens.activeDay && dayKeyOf(memo) !== lens.activeDay) setActiveDay(null);
        if (lens.statsDrilldown && !memoMatchesStatsDrilldown(memo, lens.statsDrilldown)) setStatsDrilldown(null);
        if (!memoMatchesFilters(memo, lens.filters)) setFilters(EMPTY_FILTERS);
        if (lens.view !== "memos") {
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
          setView("memos");
        }
      });
    },
    [changeFeed, sendQueue, swapQuery, holdForOpenEdit]
  );
  const revealWindowRef = useRef({ feedMemos, renderCap, feedWindowKey });
  revealWindowRef.current = { feedMemos, renderCap, feedWindowKey };
  useEffect(() => {
    const id = revealIdRef.current;
    if (!id) return;
    if (!renderedFeedMemos.some((memo) => memo.id === id)) {
      if (!revealDeepRef.current) return;
      // A deep pick past the window: render up to its page, then come back here.
      const { feedMemos: list, renderCap: cap, feedWindowKey: key } = revealWindowRef.current;
      const index = list.findIndex((memo) => memo.id === id);
      if (index >= cap) setRenderWindow({ key, cap: (Math.floor(index / FEED_PAGE) + 1) * FEED_PAGE });
      return;
    }
    // A frame later: the swap's own rewind to the top lands first. The card
    // glides to the centre of the viewport through a controlled re-aiming
    // scroll (surviving scroll anchoring and content-visibility layout
    // settling), takes focus with preventScroll so focusing never fights the
    // glide, and lights its ring once so the eye lands right on it.
    const frame = window.requestAnimationFrame(() => {
      if (revealIdRef.current !== id) return;
      revealIdRef.current = null;
      const miss = revealMissRef.current;
      revealMissRef.current = null;
      const slot = Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).find((node) => node.dataset.vt === `memo-${id}`);
      if (!slot) {
        miss?.();
        return;
      }
      revealScrollStopRef.current?.();
      revealScrollStopRef.current = scrollRevealedSlot(slot);
      const card = slot.querySelector<HTMLElement>(".memo-card");
      if (card) {
        if (!card.hasAttribute("tabindex")) {
          card.setAttribute("tabindex", "-1");
          card.addEventListener("blur", () => card.removeAttribute("tabindex"), { once: true });
        }
        card.focus({ preventScroll: true });
      }
      if (!card || document.activeElement !== card) miss?.();
      slot.dataset.reveal = "";
      window.setTimeout(() => delete slot.dataset.reveal, 1200);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [renderedFeedMemos, revealTick]);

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

  /** Widens a scoped search to the whole notebook, keeping the query. */
  const searchAllMemos = useCallback(() => {
    changeFeed(
      () => {
        setActiveTag(null);
        setActiveDay(null);
        setStatsDrilldown(null);
        setFilters(EMPTY_FILTERS);
      },
      (lens) => ({ ...lens, tag: null, day: null, drilldown: null, filters: EMPTY_FILTERS })
    );
  }, [changeFeed]);

  /**
   * Lifts the search, as the home pill restores a list: one press, and the
   * list the search was typed over glides back — to the card it was left at.
   * The search box's ×, its Esc and an empty result's way out all run it.
   */
  const clearSearch = useCallback(() => {
    changeFeed(
      () => swapQuery(""),
      (lens) => ({ ...lens, query: "" })
    );
  }, [changeFeed, swapQuery]);

  /** Facet on/off is a discrete choice — it rides the same feed morph as a
      tag or sort change, whether it comes from the panel or a chip's ×. */
  const toggleFacet = useCallback(
    (key: FacetKey) => {
      changeFeed(
        () => setFilters((current) => ({ ...current, [key]: !current[key] })),
        (lens) => ({ ...lens, filters: { ...lens.filters, [key]: !lens.filters[key] } })
      );
    },
    [changeFeed]
  );

  /**
   * The empty feed's way out of the lenses that emptied it: every
   * refinement chip at once (day, statistics bar, date range, facets), the
   * tag kept — it is where the reader is, not what narrowed it.
   */
  const clearRefinements = useCallback(() => {
    changeFeed(
      () => {
        setActiveDay(null);
        setStatsDrilldown(null);
        setFilters(EMPTY_FILTERS);
      },
      (lens) => ({ ...lens, day: null, drilldown: null, filters: EMPTY_FILTERS })
    );
  }, [changeFeed]);

  // The calendar's first tap (an open "since") updates in place rather than
  // morphing. Starting a range is a Back step; closing it (below) is not.
  const patchDateRange = useCallback(
    (patch: Partial<Pick<FeedFilters, "dateFrom" | "dateTo">>) => {
      const { filters: current } = navLensRef.current;
      if (current.dateFrom === null && current.dateTo === null) {
        noteLeavingPlace();
        navIntentRef.current = "push";
      }
      setFilters((value) => ({ ...value, ...patch }));
      // One date lens at a time: a range replaces a heatmap day.
      if (patch.dateFrom || patch.dateTo) setActiveDay(null);
    },
    [noteLeavingPlace]
  );

  /** A quick range lands whole, so it morphs like a facet does. */
  const applyPresetRange = useCallback(
    (from: string, to: string) => {
      // The calendar's second tap closes the open range its first tap made:
      // one pick, one Back step.
      const { filters: current } = navLensRef.current;
      const closing = current.dateFrom !== null && current.dateTo === null;
      changeFeed(
        () => {
          if (closing) navIntentRef.current = "replace";
          setFilters((value) => ({ ...value, dateFrom: from, dateTo: to }));
          setActiveDay(null);
        },
        (lens) => ({ ...lens, day: null, filters: { ...lens.filters, dateFrom: from, dateTo: to } })
      );
    },
    [changeFeed]
  );

  const clearDateRange = useCallback(() => {
    changeFeed(
      () => setFilters((current) => ({ ...current, dateFrom: null, dateTo: null })),
      (lens) => ({ ...lens, filters: { ...lens.filters, dateFrom: null, dateTo: null } })
    );
  }, [changeFeed]);

  const clearStatsDrilldown = useCallback(() => {
    changeFeed(
      () => setStatsDrilldown(null),
      (lens) => ({ ...lens, drilldown: null })
    );
  }, [changeFeed]);

  const openStatsDrilldown = useCallback(
    (drilldown: StatsDrilldown) => {
      changeFeed(
        () => {
          setStatsOpen(false);
          setStatsDrilldown(drilldown);
          setActiveTag(null);
          setActiveDay(null);
          swapQuery("");
          setFilters(EMPTY_FILTERS);
          setView("memos");
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
        },
        (lens) => ({ ...lens, view: "memos", drilldown, tag: null, day: null, query: "", filters: EMPTY_FILTERS })
      );
    },
    [changeFeed, swapQuery]
  );

  /** The checked preset as of the latest render (set below its memo). */
  const activeSavedIdRef = useRef<string | null>(null);

  /**
   * A preset restores the whole feed context in one morph. Pressed again
   * while it is the one in force (its row is checked), it lifts what it
   * set, as a second press on a tag, a day or a facet does: back to All
   * memos, at the card the reader left it at.
   */
  const applySavedFilter = useCallback(
    (item: SavedFilter) => {
      if (item.id === activeSavedIdRef.current) {
        changeFeed(
          () => {
            setActiveTag(null);
            setActiveDay(null);
            setStatsDrilldown(null);
            swapQuery("");
            setFilters(EMPTY_FILTERS);
          },
          (lens) => ({ ...lens, view: "memos", tag: null, day: null, drilldown: null, query: "", filters: EMPTY_FILTERS })
        );
        return;
      }
      // A preset aimed at a tag that is gone (renamed or removed on another
      // device) would be cleared by the missing-tag effect the moment it
      // applied — silently widening the lens to every memo. Say so instead.
      const tag = item.tag;
      if (tag && !knownTags.some((known) => tagMatches(known, tag))) {
        showToast(tr(`Couldn’t apply “${item.name}”: #${tag} no longer exists`, `无法应用「${item.name}」：#${tag} 已不存在`), "error");
        return;
      }
      changeFeed(
        () => {
          setView("memos");
          setActiveTag(item.tag);
          setActiveDay(item.day);
          setStatsDrilldown(null);
          swapQuery(item.query);
          setFilters(item.filters);
        },
        (lens) => ({ ...lens, view: "memos", tag: item.tag, day: item.day, drilldown: null, query: item.query, filters: item.filters })
      );
    },
    [changeFeed, swapQuery, knownTags, showToast, tr]
  );

  const deleteSavedFilter = useCallback(
    (item: SavedFilter) => {
      // Undo puts the preset back where it stood, not at the end of the list.
      const index = savedFilters.findIndex((entry) => entry.id === item.id);
      setSavedFilters((current) => current.filter((entry) => entry.id !== item.id));
      showToast(tr(`Deleted “${item.name}”`, `已删除「${item.name}」`), "info", {
        action: {
          label: tr("Undo", "撤销"),
          run: () =>
            setSavedFilters((current) => {
              if (current.some((entry) => entry.id === item.id)) return current;
              const next = [...current];
              next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, item);
              return next;
            })
        }
      });
    },
    [savedFilters, showToast, tr]
  );

  /** True: the dialog plays its exit, then onDone closes it. */
  function handleSaveFilterConfirmed(name: string): boolean {
    const snapshot = { name, query: query.trim(), tag: activeTag, day: activeDay, filters };
    setSavedFilters((current) => {
      const existing = current.find((entry) => entry.name === name);
      if (existing) return current.map((entry) => (entry.id === existing.id ? { ...snapshot, id: existing.id } : entry));
      return [...current, { ...snapshot, id: crypto.randomUUID() }];
    });
    showToast(tr(`Saved “${name}”`, `已保存「${name}」`));
    return true;
  }

  // The preset whose snapshot equals the live feed state — its row gets the
  // check mark, mirroring the sort menu's radio language.
  const activeSavedId = useMemo(() => {
    if (statsDrilldown) return null;
    const match = savedFilters.find(
      (item) =>
        item.tag === activeTag &&
        item.day === activeDay &&
        item.query.trim().toLowerCase() === trimmedQuery &&
        filtersEqual(item.filters, filters)
    );
    return match?.id ?? null;
  }, [savedFilters, activeTag, activeDay, statsDrilldown, trimmedQuery, filters]);
  activeSavedIdRef.current = activeSavedId;

  // Breadcrumb chip text for the date range; reversed ends still read as the
  // span between them (the predicate normalizes the same way).
  const rangeChipLabel = useMemo(() => {
    const { dateFrom, dateTo } = filters;
    if (dateFrom !== null && dateTo !== null) {
      const [lo, hi] = dateFrom <= dateTo ? [dateFrom, dateTo] : [dateTo, dateFrom];
      return lo === hi ? formatDayLabel(lo, locale) : `${formatDayLabel(lo, locale)} – ${formatDayLabel(hi, locale)}`;
    }
    if (dateFrom !== null) return tr(`From ${formatDayLabel(dateFrom, locale)}`, `${formatDayLabel(dateFrom, locale)} 起`);
    if (dateTo !== null) return tr(`Until ${formatDayLabel(dateTo, locale)}`, `${formatDayLabel(dateTo, locale)} 止`);
    return null;
  }, [filters, locale, tr]);
  const statsChipLabel = useMemo(() => (statsDrilldown ? statsDrilldownLabel(statsDrilldown, locale) : null), [statsDrilldown, locale]);

  // Filter-chip entrance choreography, Crumbs-style: chips new this commit
  // cascade in behind the pill on a short capped ripple, while chips already in the trail sit
  // still. The identity list is by lens ("day", "range", facet keys) — the
  // day chip keeps its identity across repicks, so changing days morphs the
  // label in place instead of replaying an entrance. The previous list
  // updates in a layout effect, after the render that compared against it.
  const chipKeys = useMemo(() => {
    if (view !== "memos" || selectMode) return [];
    const keys: string[] = [];
    if (activeDay) keys.push("day");
    if (statsChipLabel) keys.push("stats");
    if (rangeChipLabel) keys.push("range");
    for (const row of FACET_ROWS) if (filters[row.key]) keys.push(row.key);
    return keys;
  }, [view, selectMode, activeDay, statsChipLabel, rangeChipLabel, filters]);
  const prevChipsRef = useRef<string[]>([]);
  const prevChips = prevChipsRef.current;
  useLayoutEffect(() => {
    prevChipsRef.current = chipKeys;
  }, [chipKeys]);
  let newChipCount = 0;
  const chipDelay = (key: string) => (prevChips.includes(key) ? undefined : `${Math.min(newChipCount++, 3) * 0.02}s`);

  const openTrash = useCallback(() => {
    if (view === "trash") return;
    if (holdForOpenEdit("open Trash", "打开回收站")) return;
    changeFeed(
      () => {
        setView("trash");
        setTrashQuery("");
        setTrashComposition(null);
        trashComposingRef.current = false;
        setStatsDrilldown(null);
        // Same flush: the "已选 N 条" pill hands topbar-action to the Empty
        // Trash pill inside one morph instead of two competing transitions.
        setSelectMode(false);
        setSelected(new Set());
        setConfirmBatchDelete(false);
      },
      (lens) => ({ ...lens, view: "trash", drilldown: null })
    );
  }, [view, changeFeed, holdForOpenEdit]);

  /**
   * Opening 每日回顾 is what draws the batch: the first visit of a local day
   * freezes today's picks (in state and localStorage) and every later visit
   * replays them. Setting the batch inside the same flush as the view switch
   * lets the lens change carry cards shared with the previous feed to their
   * new positions instead of replaying entrances.
   */
  const openReview = useCallback(() => {
    if (view !== "review" && holdForOpenEdit("open Daily review", "打开每日回顾")) return;
    let next = reviewDay;
    const provisionalStale = next !== null && next === provisionalReviewRef.current && !bootstrapJobRef.current;
    if (!reviewDayValid(next, reviewSettings) || provisionalStale || reviewDayStarved(next, activeMemos, reviewSettings, new Date(), reviewHiddenSet)) {
      next = drawReviewDay(activeMemos, reviewSettings);
    }
    // Re-clicking the nav item on a still-valid day is a no-op; on a rolled-
    // over day it deals the new batch in place.
    if (view === "review" && next === reviewDay) return;
    changeFeed(
      () => {
        if (next !== reviewDay) setReviewDay(next);
        setView("review");
        setStatsDrilldown(null);
        setSelectMode(false);
        setSelected(new Set());
        setConfirmBatchDelete(false);
      },
      // Re-dealt in place (a new day), the review is a new list, not a return.
      (lens) => (view === "review" ? lens : { ...lens, view: "review", drilldown: null })
    );
  }, [view, reviewDay, reviewSettings, activeMemos, reviewHiddenSet, changeFeed, holdForOpenEdit, drawReviewDay]);

  // Crossing midnight while the review view sits open: returning focus (or
  // visibility) re-checks the frozen batch and deals the new day in place.
  useEffect(() => {
    if (phase !== "ready" || view !== "review") return;
    function refresh() {
      if (document.visibilityState === "hidden") return;
      if (reviewDayValid(reviewDay, reviewSettings)) return;
      const next = drawReviewDay(memosOf(syncStateRef.current), reviewSettings);
      moveFeed("lens", [], () => setReviewDay(next));
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [phase, view, reviewDay, reviewSettings, drawReviewDay, moveFeed]);

  // An empty batch frozen before anything qualified (the notebook was empty
  // when Review first opened) gives way once memos do — a sync bringing them
  // in while Review is up deals the real batch, as a new list.
  useEffect(() => {
    if (phase !== "ready" || view !== "review" || !reviewDayValid(reviewDay, reviewSettings)) return;
    if (!reviewDayStarved(reviewDay, activeMemos, reviewSettings, new Date(), reviewHiddenSet)) return;
    const frame = window.requestAnimationFrame(() => {
      const next = drawReviewDay(activeMemos, reviewSettings);
      moveFeed("lens", [], () => setReviewDay(next));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [phase, view, reviewDay, reviewSettings, activeMemos, reviewHiddenSet, drawReviewDay, moveFeed]);

  /** Put a remembered lens on screen (Back/Forward, or a reload). */
  function applyNavLens(lens: NavLens) {
    // Review replays the day's frozen batch, drawing it first if the day
    // rolled over — what openReview does.
    if (lens.view === "review" && (!reviewDayValid(reviewDay, reviewSettings) || reviewDayStarved(reviewDay, activeMemos, reviewSettings, new Date(), reviewHiddenSet))) {
      const next = buildReviewDay(activeMemos, reviewSettings, new Date(), reviewHiddenSet);
      persistReviewDay(next);
      setReviewDay(next);
    }
    // A selection and a Trash search belong to the view they were made in.
    if (lens.view !== view) {
      setSelectMode(false);
      setSelected(new Set());
      setConfirmBatchDelete(false);
      setTrashQuery("");
      setTrashComposition(null);
    }
    setView(lens.view);
    setActiveTag(lens.tag);
    setActiveDay(lens.day);
    setStatsDrilldown(lens.drilldown);
    setFilters(lens.filters);
    swapQuery(lens.query);
  }

  // Records lens changes into session history. The first ready commit
  // either restores the lens this tab's entry remembers (a reload) or stamps
  // the entry with the current one. After that a discrete pick adds an
  // entry and anything else (typing) edits the current one.
  useLayoutEffect(() => {
    const store = navStoreRef.current;
    if (phase !== "ready" || !store) {
      navBootedRef.current = false;
      return;
    }
    if (!navBootedRef.current) {
      navBootedRef.current = true;
      try {
        window.history.scrollRestoration = "manual";
      } catch {
        // Older engines: the browser's own restore only lands at the top.
      }
      const id = navIdOf(window.history.state);
      const entry = id ? store.get(id) : null;
      if (id && entry) {
        // Reloaded on a layer's entry (the drawer was open): the layer isn't,
        // so step down to the lens entry it covered rather than leave a Back
        // press that changes nothing.
        if (isLayerState(window.history.state)) {
          layerSkipPopsRef.current += 1;
          window.history.back();
        }
        currentNavIdRef.current = id;
        if (!lensesEqual(entry.lens, navLens)) applyNavLens(entry.lens);
        if (entry.place) {
          pendingPlaceRef.current = entry.place;
          setPlaceTick((tick) => tick + 1);
        }
      } else {
        currentNavIdRef.current = store.replace(null, navLens);
      }
      return;
    }
    const intent = navIntentRef.current;
    navIntentRef.current = "replace";
    const id = currentNavIdRef.current;
    const entry = id ? store.get(id) : null;
    if (entry && lensesEqual(entry.lens, navLens)) return;
    if (intent === "push" && entry && layerEntryRef.current) {
      // A pick made inside a layer (a tag in the drawer, a Stats bar) takes
      // over the layer's own entry: one Back step back to the lens the layer
      // covered, and closing the layer has no entry left to step off.
      currentNavIdRef.current = store.replace(null, navLens, id);
      // A layer that stays up through the pick (the search list while the
      // first letters of a search go in, or the filter panel while facets
      // toggle) keeps a Back step of its own over the new lens, so Back
      // still closes it before it changes the feed.
      if (standingLayers().length > 0) store.pushLayer(currentNavIdRef.current);
      else layerEntryRef.current = false;
      return;
    }
    // Each pushed entry remembers the one it covers, so a later pick that
    // lands back on that lens can return to its reading place (changeFeed).
    currentNavIdRef.current = intent === "push" && entry ? store.push(navLens, id) : store.replace(id, navLens);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per lens change; applyNavLens reads this render
  }, [phase, navLens]);

  // The tab's title names the lens the way the location trail does, so the
  // long-press Back menu reads as a list of places rather than a column of
  // "MEMO". Declared after the recorder above: a lens change pushes its entry
  // first and titles it second, so each entry keeps its own title. Tag paths
  // and search words never reach it: they are memo content, and a title
  // outlives a logout in the browser's global history (see navHistory.ts).
  // A tag lens reads as "Tag", a search as "Search".
  const lensTitle =
    view === "trash"
      ? tr("Trash", "回收站")
      : view === "review"
        ? tr("Daily review", "每日回顾")
        : [
            activeTag ? tr("Tag", "标签") : null,
            activeDay ? formatDayLabel(activeDay, locale) : null,
            statsDrilldown?.kind === "tag" ? tr("Tag", "标签") : statsChipLabel,
            rangeChipLabel,
            ...FACET_ROWS.filter((row) => filters[row.key]).map((row) => tr(row.en, row.zh)),
            trimmedQuery ? tr("Search", "搜索") : null
          ]
            .filter(Boolean)
            .join(" · ");
  useLayoutEffect(() => {
    const brand = DEMO_MODE ? "MEMO Demo" : "MEMO";
    document.title = phase === "ready" && lensTitle ? `${lensTitle} · ${brand}` : brand;
  }, [phase, lensTitle]);

  // App's own layers on the stack (lib/layerStack), beside the menus, the
  // search list and the filter panel that register themselves. The dialogs
  // share one place: Back bumps their close signal, and each leaves as its
  // Cancel would — through its exit, and not while it is busy or holding a
  // draft (mayRefuse: their entry stays until they really go). The drawer
  // holds its place through its slide out, so the panel it hands over to
  // (Statistics, a dialog) inherits the entry, while leaving:true stops Back
  // and picks made inside it from counting it as still up.
  const [dialogCloseSignal, setDialogCloseSignal] = useState(0);
  const dialogUp =
    shareMemo !== null ||
    bulkTagOpen ||
    tagMemo !== null ||
    relatedMemo !== null ||
    reviewSettingsOpen ||
    modelSettingsOpen ||
    importTarget !== null ||
    renameTagTarget !== null ||
    revealTag !== null ||
    savingFilter ||
    changingPasscode ||
    recoveryCodeOpen ||
    confirmLogout ||
    shortcutsOpen;
  const dialogMayRefuse =
    shareMemo !== null ||
    bulkTagOpen ||
    tagMemo !== null ||
    reviewSettingsOpen ||
    importTarget !== null ||
    renameTagTarget !== null ||
    revealTag !== null ||
    savingFilter ||
    changingPasscode ||
    recoveryCodeOpen ||
    confirmLogout;
  useLayer(drawerOpen, () => closeDrawer(), { leaving: drawerClosing });
  useLayer(statsOpen, () => setLayerCloseSignal((count) => count + 1), { coversBottom: true });
  useLayer(storageOpen, () => setLayerCloseSignal((count) => count + 1), { coversBottom: true });
  useLayer(accessOpen, () => setLayerCloseSignal((count) => count + 1), { mayRefuse: true, coversBottom: true });
  useLayer(lightbox !== null, () => setLayerCloseSignal((count) => count + 1));
  useLayer(dialogUp, () => setDialogCloseSignal((count) => count + 1), { mayRefuse: dialogMayRefuse, coversBottom: true });

  const popNavRef = useRef<(state: unknown, browserAnimated: boolean) => void>(() => undefined);
  popNavRef.current = (state, browserAnimated) => {
    // Our own step off a layer's entry, after the layer closed from the UI.
    if (layerSkipPopsRef.current > 0) {
      layerSkipPopsRef.current -= 1;
      return;
    }
    const store = navStoreRef.current;
    if (!store) return;
    const id = navIdOf(state);
    if (layerEntryRef.current) {
      // Back off the layer's entry onto the lens it covered: the topmost
      // layer closes through its own exit, and that is all — the feed behind
      // it stays where it is. While more layers stay up (a menu over the
      // drawer), or the one on top may decline (a dialog busy or holding a
      // draft), the layer's entry goes straight back on top: the next Back
      // still has a layer to close, and one that did close steps off it
      // itself (the effect below).
      if (id !== null && id === currentNavIdRef.current) {
        const top = topLayer();
        if (top && (standingLayers().length > 1 || top.mayRefuse())) store.pushLayer(id);
        else layerEntryRef.current = false;
        top?.close();
        return;
      }
      layerEntryRef.current = false;
    } else if (isLayerState(state)) {
      // Forward onto the entry of a layer that has since closed: there is
      // nothing to reopen, so step back over it.
      layerSkipPopsRef.current += 1;
      window.history.back();
      return;
    }
    // Multi-step history jump (or a rate-limited push that lacked a layer
    // entry) while a busy/dirty dialog is still up: keep the current lens and
    // let the dialog answer Back itself.
    const strayTop = topLayer();
    if (strayTop?.mayRefuse()) {
      currentNavIdRef.current = store.push(navLensRef.current);
      layerEntryRef.current = true;
      store.pushLayer(currentNavIdRef.current);
      strayTop.close();
      return;
    }
    const entry = id ? store.get(id) : null;
    const lens = entry?.lens ?? ROOT_LENS;
    const current = navLensRef.current;
    // Trash and Daily review wait for an open edit, as their nav items do.
    // The browser has already stepped, so the lens on screen goes back on top.
    if (lens.view !== current.view && lens.view !== "memos") {
      const held = lens.view === "trash" ? holdForOpenEdit("open Trash", "打开回收站") : holdForOpenEdit("open Daily review", "打开每日回顾");
      if (held) {
        currentNavIdRef.current = store.push(current);
        return;
      }
    }
    noteLeavingPlace();
    // An id the store no longer knows (an entry from before a logout, or one
    // trimmed past the cap) is stamped again with the lens it now shows, so
    // the next pick still adds a Back step on top of it.
    currentNavIdRef.current = id && entry ? id : store.replace(id, lens);
    for (const layer of standingLayers().reverse()) layer.close();
    if (drawerOpen) closeDrawer();
    setStatsOpen(false);
    setStorageOpen(false);
    setLightbox(null);
    if (lensesEqual(lens, current)) {
      if (entry?.place) restoreFeedPlace(entry.place);
      return;
    }
    returnToFeed(() => applyNavLens(lens), entry?.place ?? null, "replace", !browserAnimated);
  };

  useEffect(() => {
    if (phase !== "ready") return;
    // A Back swipe that the browser already slid in (iOS Safari, Chrome on
    // Android) lands without the feed morph on top.
    const onPopState = (event: PopStateEvent) => popNavRef.current(event.state, (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true);
    // A reload in this tab comes back to the same card, not just the lens.
    const onPageHide = () => {
      const id = currentNavIdRef.current;
      if (id) navStoreRef.current?.setPlace(id, captureFeedPlace(FEED_PAGE));
      navStoreRef.current?.flush();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [phase]);

  // Back closes the topmost layer and nothing else. The first layer up (a
  // menu, the search list, the filter panel, the drawer, Stats, the
  // lightbox, a dialog) pushes a transient entry over the lens entry (same
  // lens id); Back steps off it and the popstate above only closes the layer
  // — on Android that keeps Back inside #work, and at the root it no longer
  // leaves the app. Closed from the UI instead, the last layer steps off its
  // entry itself, a beat later so a layer handing over to the next (the
  // drawer's Statistics item) keeps it rather than stepping off and on
  // again. A pick made inside a layer takes the entry over (the recorder).
  const layerOpen = useLayersUp();
  useEffect(() => {
    if (phase !== "ready") {
      layerEntryRef.current = false;
      layerSkipPopsRef.current = 0;
      return;
    }
    if (layerOpen) {
      const id = currentNavIdRef.current;
      if (!layerEntryRef.current && id) {
        layerEntryRef.current = true;
        navStoreRef.current?.pushLayer(id);
      }
      return;
    }
    if (!layerEntryRef.current) return;
    layerBackTimerRef.current = window.setTimeout(() => {
      if (!layerEntryRef.current) return;
      layerEntryRef.current = false;
      if (!isLayerState(window.history.state)) return;
      layerSkipPopsRef.current += 1;
      window.history.back();
    }, 80);
    return () => window.clearTimeout(layerBackTimerRef.current);
  }, [phase, layerOpen]);

  function handleSaveReviewSettings(next: ReviewSettings) {
    setReviewSettingsOpen(false);
    showToast(tr("Saved daily review settings", "已保存每日回顾设置"));
    adoptReviewSettings(next);
  }

  /**
   * Keep the review scope on the tags it named after a sidebar rename or
   * removal. A rename leaves the same memos eligible, so today's batch is
   * carried over under the new fingerprint instead of being redrawn mid-day.
   */
  function followTagChangeInReview(next: ReviewSettings, sameMemos: boolean) {
    if (next === reviewSettings) return;
    if (sameMemos && reviewDayValid(reviewDay, reviewSettings)) {
      const carried = { ...reviewDay, fingerprint: reviewFingerprint(next) };
      persistReviewDay(carried);
      setReviewDay(carried);
      adoptReviewSettings(next, carried);
    } else {
      adoptReviewSettings(next);
    }
  }

  function adoptReviewSettings(next: ReviewSettings, currentDay: ReviewDay | null = reviewDay) {
    setReviewSettings(next);
    persistReviewSettings(next);
    if (reviewDayValid(currentDay, next)) return;
    if (view === "review") {
      // Redraw immediately — after the dialog's exit has painted, so the
      // feed's move to the new batch reads as its own beat.
      const nextDay = drawReviewDay(activeMemos, next);
      window.requestAnimationFrame(() => moveFeed("lens", [], () => setReviewDay(nextDay)));
    } else {
      // Invalidate; the next visit draws under the new settings.
      clearReviewDay();
      setReviewDay(null);
    }
  }

  // Where a shift-click's range starts: the last card picked or unpicked.
  const selectAnchorRef = useRef<string | null>(null);
  // The picks as last rendered, for saying what a range pick changed.
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const visibleFeedIdsRef = useRef(visibleFeedIds);
  visibleFeedIdsRef.current = visibleFeedIds;

  /**
   * Daily review's "Not again": the memo leaves today's list with the
   * trash's exit and is never drawn again on this device. Nothing is
   * deleted, so the toast's Undo simply lets it back into its place.
   */
  function hideFromReview(memo: Memo) {
    const current = reviewHiddenRef.current;
    if (current.has(memo.id)) return;
    const next = [...current, memo.id];
    const refocus = holdFeedFocus(memo.id);
    const departed = moveFeed("trash", [memo.id], () => {
      persistReviewHidden(next);
      setReviewHidden(next);
    }).departed.get(memo.id);
    refocus(departed);
    showToast(tr("This memo won’t come back in Daily review", "这条笔记不会再出现在每日回顾"), "info", {
      action: { label: tr("Undo", "撤销"), run: () => unhideFromReview([memo.id]) }
    });
  }

  /** Let set-aside memos be drawn again; any in today's list return to their places. */
  function unhideFromReview(ids: readonly string[]) {
    const drop = new Set(ids);
    const current = [...reviewHiddenRef.current];
    const next = current.filter((id) => !drop.has(id));
    if (next.length === current.length) return;
    moveFeed("restore", ids, () => {
      persistReviewHidden(next);
      setReviewHidden(next);
    });
  }

  /**
   * Select mode swaps the whole breadcrumb row for the selection toolbar, as
   * one change of the chrome (lib/chromeMotion.ts): the fused location pill
   * morphs into the "已选 N 条" counter — they hold the same slot — the trail
   * folds away and the toolbar's pills cascade in, while the card checkboxes
   * pop in via their own CSS transitions.
   */
  const enterSelectMode = useCallback((firstId?: string) => {
    // A send still on its way is no pick: starting with it would wipe the
    // selection under way, and pruning the pick out of view would then end
    // select mode altogether.
    if (firstId && sendQueue.has(firstId) && !syncStateRef.current.memos.has(firstId)) return;
    if (holdForOpenEdit("select memos", "多选笔记")) return;
    selectAnchorRef.current = firstId ?? null;
    const active = document.activeElement;
    moveFeed("select", [], () => {
      setSelectMode(true);
      setSelected(new Set(firstId ? [firstId] : []));
      setConfirmBatchDelete(false);
      setBulkTagOpen(false);
      setTagMemoId(null);
      pendingBatchTagRef.current = null;
    });
    // The control that asked has gone from under focus — the location
    // pill (its menu handed focus back to it) or Trash's Select are
    // replaced by the toolbar, and a card's ⋯ turns inert under its
    // select overlay. Focus moves with the reader instead of falling to
    // <body>: onto the card they picked from, else Select all.
    if (!focusStranded(active)) return;
    const picked = firstId
      ? Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).find((slot) => slot.dataset.vt === `memo-${firstId}`)
      : null;
    const target =
      picked?.querySelector<HTMLElement>(".memo-select-overlay") ??
      document.querySelector<HTMLElement>(".select-all:not(:disabled)") ??
      document.querySelector<HTMLElement>(".select-exit");
    target?.focus({ preventScroll: true });
  }, [holdForOpenEdit, moveFeed, sendQueue]);

  const exitSelectMode = useCallback(() => {
    selectAnchorRef.current = null;
    const active = document.activeElement;
    // Read before the commit: a card's select overlay leaves the tree with it.
    const slot = active instanceof Element ? active.closest(".memo-slot") : null;
    moveFeed("select", [], () => {
      setSelectMode(false);
      setSelected(new Set());
      setConfirmBatchDelete(false);
      setBulkTagOpen(false);
      setTagMemoId(null);
      pendingBatchTagRef.current = null;
    });
    // Cancel, Escape on a pill or on a card: what held focus is gone. A
    // card hands it to its own ⋯ again; the toolbar, to the control the
    // mode was entered from.
    if (!focusStranded(active)) return;
    const card = slot?.isConnected ? slot.querySelector<HTMLElement>(".memo-menu-trigger:not([tabindex='-1'])") : null;
    if (card) card.focus({ preventScroll: true });
    else focusLocation();
  }, [moveFeed]);

  /**
   * Selection changes are instant setState — motion per card tap would get
   * in the way of rapid toggling. The one exception: while the delete pill
   * is armed, any selection change disarms it, and THAT label/width change
   * deserves the same morph arming got.
   */
  const mutateSelection = useCallback((apply: () => void) => {
    if (confirmBatchDeleteRef.current) {
      moveFeed("select", [], () => {
        setConfirmBatchDelete(false);
        apply();
      });
    } else {
      apply();
    }
  }, [moveFeed]);

  const toggleSelect = useCallback(
    (memo: Memo, extend = false) => {
      const anchor = selectAnchorRef.current;
      selectAnchorRef.current = memo.id;
      const ids = visibleFeedIdsRef.current;
      const range = extend ? selectionRange(ids, anchor, memo.id) : null;
      if (range) {
        // Shift-click, or a long press on touch: every card from the anchor
        // to this one takes the state this one is toggled to, rippling out
        // from the anchor. Cards far off screen change too, so the outcome
        // is said aloud.
        rippleSelectRange(feedRef.current, range);
        const said = withSelectionRange(selectionWithinVisibleIds(selectedRef.current, ids), range, memo.id);
        const total = formatNumber(said.next.size);
        announce(
          said.on
            ? tr(`Selected ${count(range.length, "memo")}, ${total} in all`, `已选中 ${count(range.length, "memo")}，共 ${total} 条`)
            : tr(`Deselected ${count(range.length, "memo")}, ${total} still selected`, `已取消选择 ${count(range.length, "memo")}，还剩 ${total} 条`)
        );
        mutateSelection(() => setSelected((current) => withSelectionRange(current, range, memo.id).next));
        return;
      }
      mutateSelection(() =>
        setSelected((current) => {
          const next = new Set(current);
          if (next.has(memo.id)) next.delete(memo.id);
          else next.add(memo.id);
          return next;
        })
      );
    },
    [mutateSelection, count, formatNumber, tr]
  );

  /** The gate's "enter your passcode again" toast has done its job once the passcode is in. */
  function dismissAuthToast() {
    if (authToastRef.current) dismissToast(authToastRef.current);
    authToastRef.current = 0;
  }

  /** Past the gate: open the notebook, or the screen that encrypts it first. */
  async function enterSignedIn() {
    try {
      await enterApp(true);
    } catch (cause) {
      if (cause instanceof AuthRequiredError) throw cause;
      if (needsUpgrade(cause)) {
        setUpgradePasscode(undefined);
        setPhase("upgrade");
        return;
      }
      setBootError(errorMessage(cause, "Couldn’t load your memos", "加载失败"));
      setPhase("error");
    }
  }

  async function handleLogin(passcode: string, kind: PasscodeKind) {
    sessionEpochRef.current += 1;
    const { mode } = await login(passcode, kind).catch(async (cause: unknown) => {
      // Another device may have begun or finished the upgrade while this gate
      // stood here, and the passcode it asked for is no longer the one.
      if (gateMode !== "active" && cause instanceof ApiError && (cause.code === "INVALID_LOGIN" || cause.code === "CLIENT_OUTDATED")) {
        const now = (await getAuthStatus().catch(() => null))?.mode ?? gateMode;
        if (now !== gateMode) {
          setGateMode(now);
          throw new ApiError(now === "active" ? "E2EE_ALREADY_ACTIVE" : "E2EE_IN_PROGRESS", 409, "Another device moved the upgrade on.");
        }
      }
      throw cause;
    });
    dismissAuthToast();
    if (mode === "legacy" || mode === "migrating") {
      setUpgradePasscode({ passcode, kind: mode === "legacy" ? "previous" : kind });
      setPhase("upgrade");
      return;
    }
    await enterSignedIn();
  }

  async function handleSetup(passcode: string, recoveryCode: string) {
    sessionEpochRef.current += 1;
    await setupPassword(passcode, recoveryCode);
    setNeedsSetup(false);
    dismissAuthToast();
    await enterSignedIn();
  }

  async function handleRecover(recoveryCode: string, passcode?: string) {
    if (passcode === undefined) return recoverNotebook(recoveryCode);
    sessionEpochRef.current += 1;
    await recoverNotebook(recoveryCode, passcode);
    dismissAuthToast();
    await enterSignedIn();
  }

  /** Signed out in the middle of it, most likely because another device finished: the gate asks for what works now. */
  function leaveUpgrade() {
    dropToLogin();
    getAuthStatus().then(
      ({ mode }) => setGateMode(mode ?? "legacy"),
      () => undefined
    );
  }

  async function handleUpgraded() {
    sessionEpochRef.current += 1;
    // What this device kept of the notebook was sealed for the old session.
    await invalidateSnapshot();
    try {
      await enterApp(true);
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        setGateMode("active");
        setPhase("login");
        return;
      }
      throw cause;
    }
  }

  /**
   * Resolves true once the server has ended the session. Nothing answered
   * with the old cookie counts from here (epoch), and sibling tabs hear it
   * now; this tab's dialog plays its exit first, still saying "Logging
   * out…", and finishLogout then clears the device and shows the gate.
   */
  async function handleLogout(): Promise<boolean> {
    if (logoutBusyRef.current) return false;
    logoutBusyRef.current = true;
    leavingRef.current = true;
    // A retry answered after the server ended the session would read as an expired one.
    sendQueue.stopClocks();
    setLoggingOut(true);
    try {
      const result = await logout();
      if (!result.ok) throw new ApiError("LOGOUT_FAILED", 500, "The server did not confirm logout");
    } catch (cause) {
      if (!(cause instanceof AuthRequiredError)) {
        // Still signed in: the sends go on, their stopped clocks included.
        leavingRef.current = false;
        sendQueue.resume("wake");
        setLoggingOut(false);
        setConfirmLogout(false);
        showToast(tr("Logout wasn’t confirmed. Your session remains open.", "退出未得到服务器确认，当前登录仍然有效"), "error");
        return false;
      }
    } finally {
      logoutBusyRef.current = false;
    }

    sessionEpochRef.current += 1;
    notifyLogout();
    return true;
  }

  function finishLogout() {
    const localCleanup = clearLocalDeviceData();
    discardHeldDrafts();
    resetSessionUi();
    resetLocalWorkspaceState();
    leavingRef.current = false;
    setLoggingOut(false);
    setPhase("login");
    void localCleanup;
  }

  /**
   * Land a send, at the press: `apply` puts the memo in the feed, as the
   * outbox's card until the server has it. It comes in at the head of the
   * list as one change of the feed's motion layer — the cards below glide
   * down to make room — and the typed text becomes the new card in a view
   * transition around that change. The composer, cleared inside the same update through
   * onCommitted, morphs shut instead of snapping a frame later, and the
   * sticky bar is captured with it so the text passes under the bar (app.css
   * names both through `data-vt-create`, for this morph only). The cards
   * carry no names: they stay live, and move, under it. Resolves once the
   * DOM holds the new state.
   *
   * The text's journey is a shared name: for the outgoing capture the
   * composer's field carries the new card's `memo-<id>`, and the update takes
   * it off again before the card mounts with it, so the name stays unique.
   * Under reduced motion, without the API, or for a memo whose card is
   * already in the feed (an idempotent retry that sync delivered first)
   * there is no morph: the card drops in — fades in, under reduced motion,
   * as the composer's typed look hands over to the emptied one.
   *
   * The pictures ride along the same way: each composer tile going out
   * carries `sent-img-<id>` for the outgoing capture, and the update hands
   * the name to that picture's cell in the new card (as Lightbox hands its
   * photo's name over), so a tile grows into its cell instead of riding up
   * with the composer's frame.
   */
  /**
   * Decodes primed images for up to a beat before the composer→card morph so
   * they don't grow into a blank cell; yields at once if Esc aborts first.
   */
  function warmCreatedImages(saved: Memo, signal?: AbortSignal): Promise<{ warm: Set<string>; decoders: HTMLImageElement[] }> {
    const decodeWait = 120;
    const morphs = typeof document.startViewTransition === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const decoders: HTMLImageElement[] = [];
    const decoding = saved.images.map((image) => {
      // The variant the card's first render takes: a lone picture the
      // original, a grid the preview (StoredImage, cachedVariant).
      const url = morphs ? peekImage(image.id, saved.images.length === 1 ? "full" : "thumb") : null;
      if (!url || typeof HTMLImageElement.prototype.decode !== "function") return Promise.resolve(null);
      const decoder = new Image();
      decoder.src = url;
      decoders.push(decoder);
      return decoder.decode().then(
        () => image.id,
        () => null
      );
    });
    const warm = new Set<string>();
    for (const task of decoding) void task.then((id) => id && warm.add(id));
    if (decoders.length === 0 || signal?.aborted) return Promise.resolve({ warm, decoders });
    return new Promise((done) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        signal?.removeEventListener("abort", finish);
        done({ warm: new Set(warm), decoders });
      };
      const timer = window.setTimeout(finish, decodeWait);
      signal?.addEventListener("abort", finish, { once: true });
      void Promise.allSettled(decoding).then(finish);
    });
  }

  /** landCreated once its pictures are decoded (`warm`: the ones that are). */
  function landCreatedNow(saved: Memo, data: EditorSubmission, apply: () => void, warm: ReadonlySet<string>, decoders: HTMLImageElement[]): Promise<void> {
    return new Promise((resolve) => {
      const root = document.documentElement;
      const name = `memo-${saved.id}`;
      const field = document.querySelector<HTMLElement>(".composer .editor-field");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The composer stays editable during landing: if the reader has already
      // started typing the next memo, skip the composer→card morph so the new
      // draft never flies into the old card.
      const intact = (field?.querySelector<HTMLTextAreaElement>("textarea")?.value.trim() ?? "") === data.content;
      const shared =
        field !== null &&
        intact &&
        typeof document.startViewTransition === "function" &&
        !reduced &&
        !Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).some((slot) => slot.dataset.vt === name);
      // The commit, as the motion layer's change. A morph closing the
      // composer, or reduced motion's hand-over, wants the emptied field at
      // its new height at once; otherwise it eases down on its own.
      const land = (morphed: boolean, then?: () => void) =>
        feedMotion.run(
          "create",
          [saved.id],
          () => {
            flushSync(() => {
              apply();
              data.onCommitted?.(morphed || reduced);
            });
            then?.();
          },
          { morphed: morphed ? saved.id : undefined }
        );
      if (!shared) {
        try {
          land(false);
        } finally {
          decoders.length = 0;
          resolve();
        }
        return;
      }
      // Where a box's first line of text starts, from its border box.
      const firstLine = (frame: HTMLElement, text: HTMLElement | null) => {
        if (!text) return null;
        const outer = frame.getBoundingClientRect();
        const inner = text.getBoundingClientRect();
        const style = getComputedStyle(text);
        const px = (value: string) => Number.parseFloat(value) || 0;
        const leading = (px(style.lineHeight) - px(style.fontSize)) / 2;
        return {
          x: inner.left - outer.left + px(style.borderLeftWidth) + px(style.paddingLeft),
          y: inner.top - outer.top + px(style.borderTopWidth) + px(style.paddingTop) + Math.max(0, leading) - text.scrollTop
        };
      };
      const typed = firstLine(field, field.querySelector<HTMLElement>("textarea"));
      // Named for the outgoing capture: the field, the composer tiles going
      // out with it, and — through the root's mark — the composer and the bar.
      field.style.viewTransitionName = name;
      root.dataset.vtCreate = saved.id;
      const sent = new Set(saved.images.map((image) => image.id));
      const riders = Array.from(document.querySelectorAll<HTMLElement>(".composer .attachment[data-image-id]:not(.is-removing)")).filter(
        (tile) => sent.has(tile.dataset.imageId ?? "") && warm.has(tile.dataset.imageId ?? "")
      );
      for (const tile of riders) {
        tile.style.viewTransitionName = `sent-img-${tile.dataset.imageId}`;
        tile.style.setProperty("view-transition-class", "sent-img");
      }
      const unname = () => {
        field.style.viewTransitionName = "";
        for (const tile of riders) {
          tile.style.viewTransitionName = "";
          tile.style.removeProperty("view-transition-class");
        }
      };
      let landed: HTMLElement | null = null;
      // The card cells that took the tiles' names over.
      const cells: HTMLElement[] = [];
      const transition = withViewTransition((animated) => {
        unname();
        try {
          land(animated, () => {
            // The arriving half of the pair: named and classed so app.css
            // can seat the composer's text on the card's own text as the two
            // cross-fade, by the distance between the two first lines.
            landed = animated ? document.querySelector<HTMLElement>(`.memo-slot[data-vt="${name}"]`) : null;
            if (!landed) return;
            landed.style.viewTransitionName = name;
            landed.style.setProperty("view-transition-class", "sent");
            const card = firstLine(landed, landed.querySelector<HTMLElement>(".memo-content"));
            if (typed && card) {
              root.style.setProperty("--sent-dx", `${card.x - typed.x}px`);
              root.style.setProperty("--sent-dy", `${card.y - typed.y}px`);
            }
            for (const tile of riders) {
              const id = tile.dataset.imageId ?? "";
              const index = saved.images.findIndex((image) => image.id === id);
              const cell = landed.querySelector<HTMLElement>(`.memo-images > [data-lightbox-index="${index}"]`);
              if (index < 0 || !cell) continue;
              cell.style.viewTransitionName = `sent-img-${id}`;
              cell.style.setProperty("view-transition-class", "sent-img");
              cells.push(cell);
            }
            // A slot's content-visibility leaves a just-mounted card's
            // insides unrendered at capture, and names in there unseen.
            if (cells.length > 0) landed.style.contentVisibility = "visible";
          });
        } finally {
          resolve();
        }
      });
      // The marks last exactly as long as the transition that reads them.
      const clear = () => {
        unname();
        for (const cell of cells) {
          cell.style.viewTransitionName = "";
          cell.style.removeProperty("view-transition-class");
        }
        if (cells.length > 0) landed?.style.removeProperty("content-visibility");
        // The decoded pictures needed holding only until the card drew them.
        decoders.length = 0;
        if (landed) {
          landed.style.viewTransitionName = "";
          landed.style.removeProperty("view-transition-class");
        }
        if (root.dataset.vtCreate !== saved.id) return;
        delete root.dataset.vtCreate;
        root.style.removeProperty("--sent-dx");
        root.style.removeProperty("--sent-dy");
      };
      if (transition) void transition.finished.then(clear, clear);
      else clear();
    });
  }

  /**
   * Send. The memo lands as its card at the press — the composer→card morph
   * plays now, not after the round trip — and the composer is free for the
   * next one at once. The queue takes it to the server behind that
   * (lib/outboxQueue): the card says "Sending…" only if the trip takes a
   * while, and says so, with what can be done, if it fails.
   */
  async function handleCreate(data: EditorSubmission): Promise<boolean> {
    if (data.signal?.aborted) return false;
    const tag = activeTag;
    const content = tag ? inheritTagContext(data.content, tag) : data.content;
    const entry: OutboxEntry = {
      id: data.clientId,
      memo: optimisticMemo(data.clientId, content, data.newImages),
      content,
      draft: data.content,
      tag,
      images: data.newImages,
      selection: data.selection ?? { start: data.content.length, end: data.content.length },
      status: "sending",
      failure: null
    };
    const warmed = entry.memo.images.length > 0 ? await warmCreatedImages(entry.memo, data.signal) : { warm: new Set<string>(), decoders: [] as HTMLImageElement[] };
    if (data.signal?.aborted) {
      warmed.decoders.length = 0;
      return false;
    }
    // The composer stays up under a search, a day or a filter, and a memo
    // those lenses exclude would just vanish as the editor clears — read
    // as a failed send. Say where it went and offer the way to it.
    const id = entry.id;
    const inMemos = lensRef.current.view === "memos";
    const hidden = inMemos && !lensShows(entry.memo);
    if (inMemos && !hidden) {
      // In the view, but maybe past the render window (see the effect —
      // it runs as the memo lands, so this is marked first).
      createdPlacementRef.current = id;
      window.setTimeout(() => {
        if (createdPlacementRef.current === id) createdPlacementRef.current = null;
      }, 1000);
    }
    await sendQueue.send(entry, {
      hidden,
      land: async (admit) => {
        await landCreatedNow(entry.memo, data, admit, warmed.warm, warmed.decoders);
        // A small knock as the card lands under a finger.
        if (window.matchMedia?.("(pointer: coarse)").matches) navigator.vibrate?.(8);
      }
    });
    return true;
  }


  /** Whether the feed as it stands shows `memo` (a send's card, or the memo it became). */
  function lensShows(memo: Memo): boolean {
    const lens = lensRef.current;
    return lens.view === "memos" && memoMatchesSearchScope(memo, lens) && memoMatchesQuery(memo, lens.parsedQuery);
  }

  /**
   * A send the server has, said: by the stamp to the eye and in words to a
   * screen reader — or, when the view hides the memo, by a toast with the
   * way to it (the one that spoke for the hidden card, where there was one).
   */
  function saySent(saved: Memo, said: { toast: number } | undefined, leaves: boolean): number | void {
    if (!lensShows(saved) && (leaves || said)) {
      return reviseToast(said?.toast ?? 0, sendStatusLabel("sent", tr, "toast"), "info", {
        ...showSendAction(saved.id),
        sendStatus: "sent"
      });
    }
    // In view after all (the reader went to it): the card says the rest.
    if (said?.toast) dismissToast(said.toast);
    announce(sendStatusLabel("sent", tr, "card"));
  }

  /**
   * Put a sent memo back into the composer: the text as it was typed (with
   * the lens's tag written out if the lens has moved on), the pictures under
   * fresh ids, the caret where it was. False when the composer holds
   * anything — a draft is never clobbered.
   */
  function recallIntoComposer(entry: OutboxEntry): boolean {
    const control = composerControlRef.current;
    if (!control || view !== "memos") return false;
    const typed = entry.tag !== null && entry.tag === activeTag;
    return control.recall({
      content: typed ? entry.draft : entry.content,
      newImages: freshImages(entry.images),
      selectionStart: entry.selection.start,
      selectionEnd: entry.selection.end
    });
  }

  /**
   * ⌘Z on a send the server confirmed a moment ago: its text and pictures are
   * back in the composer while the stored copy goes to Trash (OutboxQueue.undoLast),
   * and the toast says so clearly so the reader knows a copy moved to Trash.
   */
  function trashUndoneSend(memo: Memo, said?: { toast: number }) {
    const toastId = reviseToast(
      said?.toast ?? 0,
      tr("Back in the composer — the sent copy moved to Trash", "已撤回到输入框，发出的副本已移入回收站"),
      "info"
    );
    void (async () => {
      try {
        await runOptimisticMemoAction(memo, { deletedAt: new Date().toISOString() }, async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null);
      } catch (cause) {
        if (reconcileVersionConflict(cause)) return;
        reviseToast(toastId, errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
      }
    })();
  }

  /**
   * A memo taken back (or discarded) that reached the server after all: it
   * was sent, so it goes to Trash with the way back on its toast — nothing
   * doubled, nothing lost.
   */
  async function trashReturned(memo: Memo) {
    try {
      const trashed = await runOptimisticMemoAction(
        memo,
        { deletedAt: new Date().toISOString() },
        async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!trashed) return;
      showToast(tr("That memo had reached the server after all — moved it to Trash", "这条笔记其实已经发出，已移入回收站"), "info", {
        action: { label: tr("Undo", "撤销"), run: () => void handleRestore(trashed) }
      });
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
    }
  }

  // What the queue says, in App's words and places: the toast that speaks
  // for a card the view hides (through the shared <SendStatus>), the live
  // region for one in view.
  const showSendAction = (id: string): ToastOptions => ({
    action: { label: tr("Show", "显示"), run: (missed) => revealMemo(id, missed), movesFocus: true }
  });
  const sendVoice: OutboxVoice = {
    sending: (id) =>
      showToast(sendStatusLabel("sending", tr, "toast"), "info", {
        ...showSendAction(id),
        sendId: id,
        sendStatus: "sending"
      }),
    failedHidden: (id, toast, state) =>
      reviseToast(toast, sendStatusLabel(state, tr, "toast"), sendStatusTone(state), {
        ...showSendAction(id),
        sendId: id,
        sendStatus: state
      }),
    sent: saySent,
    retrying: () => announce(sendStatusLabel("retrying", tr, "card"), "assertive"),
    offline: () => announce(sendStatusLabel("failed", tr, "card"), "assertive"),
    refused: (cause) => void showToast(errorMessage(cause, "Couldn’t send the memo.", "笔记发送失败"), "error", storageFullHelp(cause)),
    purged: () => void showToast(tr("That memo was sent earlier and has since been deleted for good", "这条笔记之前已经发出，后来被彻底删除了")),
    composerBusy: () => void showToast(tr("Send or clear what’s in the composer first", "先发出或清空输入框里的内容")),
    tookBack: (said) => {
      if (said?.toast) dismissToast(said.toast);
      announce(tr("Took the memo back into the composer", "已撤回到输入框"));
    },
    discarded: (undo, said) =>
      void reviseToast(said?.toast ?? 0, tr("Discarded the unsent memo", "已舍弃这条未发送的笔记"), "info", {
        action: { label: tr("Undo", "撤销"), run: undo }
      })
  };
  // The queue reads these as it works, so they are this render's.
  const sendDeps: OutboxDeps = {
    create: createMemo,
    update: updateMemo,
    signedIn: () => phaseRef.current === "ready",
    changingPasscode: () => changingPasscodeRef.current,
    leaving: () => leavingRef.current,
    session: () => ({ epoch: sessionEpochRef.current, passcodeChanges: passcodeChangesRef.current }),
    dropToLogin: () => dropToLogin(),
    stored: (id) => syncStateRef.current.memos.get(id),
    store: (saved) => applySyncChanges([saved], [], []),
    storeRemote: (saved) => applyRemoteChanges([saved], [], []),
    sync: () => void runSync(),
    notifyPeers: () => notifyPeers(),
    shows: lensShows,
    move: moveFeed,
    holdFocus: (id) => holdFeedFocus(id),
    recall: recallIntoComposer,
    busy: (id) => memoActionTokensRef.current.has(id),
    trashUndone: trashUndoneSend,
    trashReturned: (memo) => void trashReturned(memo),
    voice: sendVoice
  };
  sendQueue.connect(sendDeps);

  // What sync says about the queue (OutboxQueue.settle): a memo it brings
  // in that waits there with no request in flight was stored all along (its
  // answer lost): sent. One taken back or discarded that it brings in goes
  // to Trash.
  useEffect(() => {
    sendQueue.settle(syncState.memos);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs as the truth moves
  }, [syncState.memos]);

  // The link coming back is the retry the reader would have pressed: pulls
  // succeeding again, a sign-in, the end of a passcode change (sends pause
  // while the cookie changes hands). The browser going online and the page
  // coming back into view are the queue's own cues (useOutbox).
  const syncHealthy = syncStatus.online && !syncStatus.degraded;
  useEffect(() => {
    if (phase === "ready" && !changingPasscode && !loggingOut && syncHealthy) sendQueue.resume("link");
  }, [phase, changingPasscode, loggingOut, syncHealthy, sendQueue]);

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
      action: { label: tr("Undo", "撤销"), run: () => feedActionsRef.current.reopenEdit(entry) }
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
          handle ? { action: { label: tr("Discard & edit this", "放弃并编辑这条"), run: () => feedActionsRef.current.discardAndEdit(open, id) } } : {}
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

  /**
   * One optimistic pin / trash / restore. The guess lands at the click and
   * the card moves in its verb's language (lifted to the top, sunk out of
   * the feed, lifted out of Trash); the server's answer then replaces it in
   * place — same outcome, nothing moves. A failure peels the guess off with
   * the opposite verb, so the card goes back where it was, and rethrows for
   * the caller's toast. Resolves to null when the memo already has an action
   * in flight (or the session went away) — nothing to report then.
   */
  async function runOptimisticMemoAction(
    memo: Memo,
    patch: OptimisticPatch,
    request: () => Promise<Memo | null>,
    onDeparted?: (departed: Departure | undefined) => void
  ): Promise<Memo | null> {
    const tokens = memoActionTokensRef.current;
    if (tokens.has(memo.id)) return null;
    const token = {};
    tokens.set(memo.id, token);
    const intent = "deletedAt" in patch ? (patch.deletedAt ? "trash" : "restore") : patch.pinnedAt ? "pin" : "unpin";
    const undone = { pin: "unpin", unpin: "pin", trash: "restore", restore: "trash" } as const;
    // A card the guess removes (trash, restore) must not drop keyboard focus
    // to <body>: hand it on to a neighbour, as applyRemoval does. One the
    // guess carries off screen (a pin lifting it to the top, an unpin
    // sinking it) leaves focus at the reader's place the same way.
    const refocus = holdFeedFocus(memo.id);
    const departed = moveFeed(intent, [memo.id], () => setOptimisticMemos((current) => withPatch(current, memo.id, patch))).departed.get(memo.id);
    refocus(departed);
    onDeparted?.(departed);
    let settled: Memo | null = null;
    try {
      settled = await request();
    } finally {
      tokens.delete(memo.id);
      // The answer lands in place; a failure carries the card back, maybe
      // off screen again — focus that went with it stays here too.
      const refocusSettled = holdFeedFocus(memo.id);
      const back = moveFeed(settled ? intent : undone[intent], [memo.id], () => {
        if (settled) applySyncChanges([settled], [], []);
        setOptimisticMemos((current) => withoutPatch(current, memo.id));
      }).departed.get(memo.id);
      refocusSettled(back);
    }
    if (settled) {
      void runSync();
      notifyPeers();
    }
    return settled;
  }

  async function handleTogglePin(memo: Memo) {
    const pinning = !memo.pinnedAt;
    // Where the guess carried the card, if it left the screen.
    let went: Departure | undefined;
    try {
      const nextMemo = await runOptimisticMemoAction(
        memo,
        { pinnedAt: pinning ? new Date().toISOString() : null },
        async () => {
          const result = await guard(() => updateMemo(memo.id, { expectedSeq: memo.seq, pinned: pinning }));
          return result?.memo ?? (result?.memoPatch ? { ...memo, ...result.memoPatch } : null);
        },
        (departed) => {
          went = departed;
        }
      );
      if (!nextMemo) return;
      // Pinning lifts a card from deep in the feed out of view, so the
      // reverse rides on the toast. When the card left the screen, the
      // toast says where it went, as a save that moves one does: a pin can
      // only lift it to the pinned memos at the top, an unpin only sink it.
      const moved = went === "up" || went === "down";
      showToast(
        nextMemo.pinnedAt
          ? moved
            ? tr("Pinned — the memo moved to the top", "已置顶，这条笔记移到了顶部")
            : tr("Pinned", "已置顶")
          : moved
            ? tr("Unpinned — the memo moved further down this list", "已取消置顶，这条笔记移到了列表靠后")
            : tr("Unpinned", "已取消置顶"),
        "info",
        { action: { label: tr("Undo", "撤销"), run: () => void handleTogglePin(nextMemo) } }
      );
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t update the memo.", "更新笔记失败"), "error");
    }
  }

  /**
   * Feed checkbox click. The box flips optimistically (pending layer) while
   * the flip queues behind the memo's in-flight batch, if any; each batch is
   * one content edit through the normal updateMemo path, so it bumps
   * updatedAt/seq — the toggle counts as an Edit everywhere an edit does
   * (menu meta, Edited sorts, sync, version checks).
   */
  function handleToggleTask(memo: Memo, lineKey: number, checked: boolean) {
    // The open editor owns that memo's content; its draft would just
    // conflict with the flip. (The card shows the editor then anyway.)
    if (editingIdRef.current === memo.id) return;
    // Nor is there a stored memo to tick before an unsent one arrives.
    if (sendQueue.has(memo.id) && !syncStateRef.current.memos.has(memo.id)) return;
    stampTaskFlip(memo.id, lineKey, checked);
    let queue = taskFlipQueueRef.current.get(memo.id);
    if (!queue) {
      queue = { running: false, flips: [], base: memo };
      taskFlipQueueRef.current.set(memo.id, queue);
    } else {
      queue.base = freshestTaskMemo(queue.base, memo);
    }
    queue.flips.push({ lineKey, checked });
    if (!queue.running) void drainTaskFlips(memo.id, queue);
  }

  async function drainTaskFlips(memoId: string, queue: TaskFlipQueue) {
    queue.running = true;
    try {
      while (queue.flips.length > 0) {
        const batch = queue.flips.splice(0);
        const synced = syncStateRef.current.memos.get(memoId);
        if (!synced) {
          settleTaskFlips(memoId, null);
          return;
        }
        const current = freshestTaskMemo(queue.base, synced);
        queue.base = current;
        if (current.deletedAt) {
          settleTaskFlips(memoId, null);
          return;
        }
        // Stale flips (the line stopped being a task) drop silently; the
        // settle below clears their pending marks.
        const nextContent = applyTaskFlips(current.content, batch);
        if (nextContent === current.content) {
          // Net-zero batch (e.g. tick + untick before the drain ran), or a
          // concurrent edit already landed the requested state.
          settleTaskFlips(memoId, current.content);
          continue;
        }
        const result = await guard(() => updateMemo(memoId, { expectedSeq: current.seq, content: nextContent }));
        if (!result?.memo) {
          settleTaskFlips(memoId, null);
          return;
        }
        // Set this before touching React state: another queued batch can now
        // continue from the response's seq/content in this microtask.
        queue.base = freshestTaskMemo(queue.base, result.memo);
        commitTaskBatch(result.memo);
      }
    } catch (cause) {
      queue.flips.length = 0;
      settleTaskFlips(memoId, null);
      if (!reconcileVersionConflict(cause)) {
        showToast(errorMessage(cause, "Couldn’t update the task.", "任务状态更新失败"), "error");
      }
    } finally {
      queue.running = false;
    }
  }

  /**
   * Land one toggle batch. The card moves when the edit moves it — Edited
   * sorts reorder on the updatedAt bump, and ticking a memo's last open
   * task drops it out of the open-task filter — and otherwise nothing does,
   * leaving the motion to the checkbox's own transition.
   */
  function commitTaskBatch(nextMemo: Memo) {
    const { view: liveView, filters: liveFilters } = feedContextRef.current;
    const leavesTaskFilter = liveFilters.hasOpenTask && !facetsOf(nextMemo).hasOpenTask;
    moveFeed("task", [nextMemo.id], () => {
      applySyncChanges([nextMemo], [], []);
      settleTaskFlips(nextMemo.id, nextMemo.content);
    });
    void runSync();
    notifyPeers();
    if (liveView === "memos" && leavesTaskFilter) {
      showToast(tr("All tasks done — this memo left the “With open tasks” filter", "任务已全部完成，已移出「含未完成任务」筛选"));
    }
  }

  async function handleCopy(memo: Memo) {
    try {
      await navigator.clipboard.writeText(memo.content);
      // Named like the menu item that did it ("Copy content"), so the toast
      // says what is on the clipboard now.
      showToast(tr("Copied the memo’s content", "已复制这条笔记的内容"));
    } catch {
      showToast(tr("Couldn’t copy the memo’s content.", "复制笔记内容失败"), "error");
    }
  }

  /**
   * A permanent delete from Trash: the card fades where it stood — no
   * recede, nothing is going anywhere — while the cards below glide up into
   * its place on the compositor. No height-collapse hand-off, so there is
   * nothing to snap at the end.
   */
  const applyRemoval = useCallback(
    (changed: Memo[], purged: PurgedMemo[]) => {
      const refocus = holdFeedFocus();
      const ids = [...changed.map((memo) => memo.id), ...purged.map((memo) => memo.id)];
      moveFeed("purge", ids, () => applySyncChanges(changed, purged, []));
      refocus();
      void runSync();
      notifyPeers();
    },
    [applySyncChanges, moveFeed, runSync, notifyPeers]
  );

  /** Resolves true once the memo is in Trash; false when the move was refused or failed. */
  async function handleTrash(memo: Memo): Promise<boolean> {
    try {
      const trashed = await runOptimisticMemoAction(
        memo,
        { deletedAt: new Date().toISOString() },
        async () => (await guard(() => trashMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!trashed) return false;
      // Reversible, so the toast carries the reverse — the trashed memo's
      // own seq, since the trip to Trash bumped it.
      // Named like the batch toast ("Moved 3 memos to Trash") and the
      // restore below ("Restored the memo").
      showToast(tr("Moved the memo to Trash", "已将这条笔记移入回收站"), "info", { action: { label: tr("Undo", "撤销"), run: () => void handleRestore(trashed) } });
      return true;
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return false;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
      return false;
    }
  }

  async function handleRestore(memo: Memo) {
    try {
      const restored = await runOptimisticMemoAction(
        memo,
        { deletedAt: null },
        async () => (await guard(() => restoreMemo(memo.id, memo.seq)))?.memo ?? null
      );
      if (!restored) return;
      // Reversible like the trip to Trash, so it carries the way back — the
      // restored memo's own seq, as batch restore does.
      showToast(tr("Restored the memo", "已恢复这条笔记"), "info", {
        action: { label: tr("Undo", "撤销"), run: () => void handleTrash(restored) }
      });
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t restore the memo.", "恢复笔记失败"), "error");
    }
  }

  async function handlePurge(memo: Memo) {
    try {
      const result = await guard(() => purgeMemo(memo.id, memo.seq));
      if (!result) return;
      applyRemoval([], result.purged);
      showToast(tr("Permanently deleted the memo", "已彻底删除这条笔记"));
    } catch (cause) {
      if (reconcileVersionConflict(cause)) return;
      showToast(errorMessage(cause, "Couldn’t delete the memo.", "删除笔记失败"), "error");
    }
  }

  async function handleEmptyTrash() {
    // The server purges every trashed memo, so the count it confirms must be
    // the whole set: never while a cold start is still loading older pages.
    if (emptyTrashBusyRef.current || bootstrapJobRef.current) return;
    emptyTrashBusyRef.current = true;
    try {
      const result = await guard(() => emptyTrash());
      if (!result) {
        setConfirmEmptyTrash(false);
        return;
      }
      // Disarm in the same change that clears the cards: the red confirm
      // pill holds through the request and hands over as they fade, never
      // snapping back to a bare "Empty Trash" first.
      moveFeed(
        "purge",
        result.purged.map((memo) => memo.id),
        () => {
          setConfirmEmptyTrash(false);
          applySyncChanges([], result.purged, []);
        }
      );
      void runSync();
      notifyPeers();
      showToast(tr("Emptied Trash", "已清空回收站"));
    } catch (cause) {
      setEmptyTrashArm(false);
      showToast(errorMessage(cause, "Couldn’t empty Trash.", "清空回收站失败"), "error");
    } finally {
      emptyTrashBusyRef.current = false;
    }
  }

  /** The selected memos as live objects — the batch actions' targets. */
  function selectedMemos(inTrash: boolean): Memo[] {
    return [...visibleSelected]
      .map((id) => syncStateRef.current.memos.get(id))
      .filter((memo): memo is Memo => Boolean(memo && Boolean(memo.deletedAt) === inTrash));
  }

  /**
   * One batch of memo mutations, settled together: the survivors' cards and
   * the selection toolbar move in one change of the feed's motion layer, the
   * failures stay
   * selected so a retry is one tap away, and the toast reports the outcome.
   * Trash ↔ restore share this shape; each hands the other over as Undo.
   */
  async function settleBatch(
    targets: Memo[],
    op: "trash" | "restore",
    { fromSelection, done, failed }: { fromSelection: boolean; done: (changed: Memo[]) => void; failed: (failedCount: number) => string }
  ) {
    if (targets.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const result = await guard(() => runMemoBatch(op, targets));
      if (!result) return;
      // The server confirmed each change at the version we sent, so the
      // patch over our copy is exactly the server row.
      const byId = new Map(targets.map((memo) => [memo.id, memo]));
      const changed = result.patches.flatMap((patch) => {
        const memo = byId.get(patch.id);
        return memo ? [{ ...memo, ...patch }] : [];
      });
      const failedIds = result.failed.map((failure) => failure.id);
      if (changed.length > 0) {
        const apply = () => {
          applySyncChanges(changed, [], []);
          if (!fromSelection) return;
          if (failedIds.length === 0) {
            // Job done — leave select mode in the same breath.
            restoreLocationFocusRef.current = true;
            setSelectMode(false);
            setSelected(new Set());
          } else {
            // Keep only the failures selected so a retry is one tap away.
            setSelected(new Set(failedIds));
          }
        };
        // Departing cards take the verb's exit (a restore lifts out of
        // Trash). From select mode the toolbar folds back into the
        // breadcrumb in the same change.
        moveFeed(op, changed.map((memo) => memo.id), apply);
        notifyPeers();
      }
      // Refusals (a version changed elsewhere) pull the server truth too.
      if (changed.length > 0 || failedIds.length > 0) void runSync();
      if (failedIds.length > 0) showToast(failed(failedIds.length) + batchFailureDetail(result.failed), "error");
      else done(changed);
    } catch (cause) {
      showToast(failed(targets.length) + tr(" ", "，") + errorMessage(cause), "error");
    } finally {
      setBatchBusy(false);
      setBatchProgress(null);
    }
  }

  /**
   * One select-mode action through the batch endpoint, a chunk per request.
   * Large selections report settled/total for the busy pill; a single-chunk
   * job finishes before a count would mean anything.
   */
  function runMemoBatch(op: "trash" | "restore" | "purge" | "tag", targets: Memo[], tag?: string) {
    return batchMemos(op, targets, {
      tag,
      onProgress: (settled) => setBatchProgress(settled < targets.length ? { done: settled, total: targets.length } : null)
    });
  }

  /** The first refusal's reason, appended to a batch failure toast. */
  function batchFailureDetail(failures: MemoBatchFailure[]): string {
    if (failures.length === 0) return "";
    return tr(" ", "，") + errorMessage(failures[0]);
  }

  /**
   * Batch trash rides the same removal choreography as a single delete: one
   * change of the feed's motion layer in which every selected card recedes
   * while the survivors
   * (and the selection toolbar collapsing back into the breadcrumb) glide.
   * Reversible, so its toast carries the reverse.
   */
  function trashMany(targets: Memo[], fromSelection: boolean) {
    return settleBatch(targets, "trash", {
      fromSelection,
      failed: (n) => tr(`Couldn’t move ${count(n, "memo")} to Trash.`, `有 ${count(n, "memo")}未能移入回收站`),
      done: (changed) =>
        showToast(tr(`Moved ${count(changed.length, "memo")} to Trash`, `已将 ${count(changed.length, "memo")}移入回收站`), "info", {
          action: { label: tr("Undo", "撤销"), run: () => void restoreMany(changed, false) }
        })
    });
  }

  function restoreMany(targets: Memo[], fromSelection: boolean) {
    return settleBatch(targets, "restore", {
      fromSelection,
      failed: (n) => tr(`Couldn’t restore ${count(n, "memo")}.`, `有 ${count(n, "memo")}恢复失败`),
      done: (changed) =>
        showToast(tr(`Restored ${count(changed.length, "memo")}`, `已恢复 ${count(changed.length, "memo")}`), "info", {
          action: { label: tr("Undo", "撤销"), run: () => void trashMany(changed, false) }
        })
    });
  }

  /**
   * A full database is the one refusal the owner can do something about:
   * its toast leads to the Storage view, where the space can be found.
   */
  function storageFullHelp(cause: unknown): ToastOptions {
    if (!(cause instanceof ApiError) || cause.code !== "STORAGE_FULL") return {};
    return { action: { label: tr("Free up space", "释放空间"), run: () => setStorageOpen(true), movesFocus: true } };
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

  /** Permanent, so no Undo — the armed pill asked twice. */
  async function purgeMany(targets: Memo[]) {
    if (targets.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const result = await guard(() => runMemoBatch("purge", targets));
      if (!result) return;
      const purged = result.purged;
      const failedIds = result.failed.map((failure) => failure.id);
      if (purged.length > 0) {
        // The cards fade where they stood — gone for good — and select
        // mode ends in the same change.
        moveFeed(
          "purge",
          purged.map((memo) => memo.id),
          () => {
            applySyncChanges([], purged, []);
            if (failedIds.length === 0) {
              setSelectMode(false);
              setSelected(new Set());
            } else {
              setSelected(new Set(failedIds));
            }
          }
        );
        notifyPeers();
      }
      // Refusals (a version changed elsewhere) pull the server truth too.
      if (purged.length > 0 || failedIds.length > 0) void runSync();
      if (failedIds.length > 0) {
        showToast(
          tr(`Couldn’t delete ${count(failedIds.length, "memo")}.`, `有 ${count(failedIds.length, "memo")}删除失败`) + batchFailureDetail(result.failed),
          "error"
        );
      } else showToast(tr(`Permanently deleted ${count(purged.length, "memo")}`, `已彻底删除 ${count(purged.length, "memo")}`));
    } catch (cause) {
      showToast(
        tr(`Couldn’t delete ${count(targets.length, "memo")}.`, `有 ${count(targets.length, "memo")}删除失败`) + tr(" ", "，") + errorMessage(cause),
        "error"
      );
    } finally {
      setBatchBusy(false);
      setBatchProgress(null);
    }
  }

  /** One card's ⋯ menu aims the tag sheet at that memo alone. */
  function openMemoTagDialog(memo: Memo) {
    if (memo.deletedAt) return;
    pendingBatchTagRef.current = null;
    setBulkTagOpen(false);
    setTagMemoId(memo.id);
  }

  function selectionTagTargets(): Memo[] {
    return [...visibleSelected]
      .map((id) => syncStateRef.current.memos.get(id))
      .filter((memo): memo is Memo => Boolean(memo && !memo.deletedAt));
  }

  function memoTagTargets(): Memo[] {
    const memo = tagMemoId ? syncStateRef.current.memos.get(tagMemoId) : null;
    return memo && !memo.deletedAt ? [memo] : [];
  }

  const prepareBatchTag = (tag: string) => prepareTagApply(selectionTagTargets(), tag, "selection");
  const prepareMemoTag = (tag: string) => prepareTagApply(memoTagTargets(), tag, "memo");

  /**
   * Resolve the server work while the tag sheet stays present. The visual
   * commit is deliberately deferred: BulkTagDialog exits first, then
   * finishTagApply lets changed cards and the selection toolbar morph together.
   */
  async function prepareTagApply(targets: Memo[], tag: string, scope: PendingBatchTag["scope"]): Promise<boolean> {
    if (targets.length === 0 || pendingBatchTagRef.current) return false;

    const pendingTargets = targets.filter((memo) => !tagsOf(memo).includes(tag));
    try {
      // The server appends to its own current text, so no memo body is
      // uploaded, and a memo another tab already tagged comes back as is.
      const result = await guard(() => runMemoBatch("tag", pendingTargets, tag));
      if (!result) return false;

      // Gone or in Trash elsewhere (sync brings that news) or too long to
      // take the tag: a retry would fail the same way, so those leave the selection.
      const final = new Set(["MEMO_NOT_FOUND", "MEMO_TRASHED", "MEMO_CONTENT_TOO_LONG"]);
      // Even an all-failed batch has a settled result: close the sheet and
      // retain precisely those failures so retrying is one action away.
      pendingBatchTagRef.current = {
        scope,
        tag,
        changed: result.memos,
        retryIds: result.failed.filter((failure) => !final.has(failure.code)).map((failure) => failure.id),
        failedCount: result.failed.length,
        firstFailure: result.failed.length > 0 ? errorMessage(result.failed[0]) : null,
        alreadyTagged: targets.length - pendingTargets.length + result.unchanged.length,
        targetCount: targets.length
      };
      return true;
    } catch (cause) {
      showToast(errorMessage(cause, "Couldn’t add the tag.", "添加标签失败"), "error");
      return false;
    } finally {
      setBatchProgress(null);
    }
  }

  function closeTagDialogs() {
    setBulkTagOpen(false);
    setTagMemoId(null);
  }

  function finishTagApply() {
    const result = pendingBatchTagRef.current;
    pendingBatchTagRef.current = null;
    if (!result) {
      closeTagDialogs();
      return;
    }

    const fromSelection = result.scope === "selection";
    if (fromSelection && result.retryIds.length === 0) restoreLocationFocusRef.current = true;
    // The tagged cards cross-fade to their new text as the dialog closes.
    moveFeed(
      "retag",
      result.changed.map((memo) => memo.id),
      () => {
        closeTagDialogs();
        if (result.changed.length > 0) applySyncChanges(result.changed, [], []);
        if (!fromSelection) return;
        if (result.retryIds.length === 0) {
          setSelectMode(false);
          setSelected(new Set());
        } else {
          setSelected(new Set(result.retryIds));
        }
        setConfirmBatchDelete(false);
      }
    );

    if (result.changed.length > 0 || result.failedCount > 0) {
      void runSync();
    }
    if (result.changed.length > 0) {
      notifyPeers();
    }
    if (!fromSelection) {
      // One memo, so the batch counters collapse to a single outcome.
      if (result.failedCount > 0) {
        showToast(result.firstFailure ?? tr("Couldn’t add the tag.", "添加标签失败"), "error");
      } else if (result.alreadyTagged === result.targetCount) {
        showToast(tr(`This memo already has #${result.tag}`, `这条笔记已有 #${result.tag}`));
      } else {
        showToast(tr(`Added #${result.tag}`, `已添加 #${result.tag}`));
      }
      return;
    }

    if (result.failedCount > 0) {
      const successful = result.targetCount - result.failedCount;
      const detail = result.firstFailure ? ` ${result.firstFailure}` : "";
      const detailZh = result.firstFailure ? `，${result.firstFailure}` : "";
      showToast(
        tr(
          `Added #${result.tag} to ${successful} of ${count(result.targetCount, "memo")}.${detail}`,
          `已为 ${result.targetCount} 条笔记中的 ${successful} 条添加 #${result.tag}${detailZh}`
        ),
        "error"
      );
    } else if (result.alreadyTagged === result.targetCount) {
      showToast(tr(`All selected memos already have #${result.tag}`, `所选笔记都已有 #${result.tag}`));
    } else {
      showToast(tr(`Added #${result.tag} to ${count(result.changed.length, "memo")}`, `已为 ${count(result.changed.length, "memo")}添加 #${result.tag}`));
    }
  }

  // Latest closures behind one stable identity — FeedItem's memoization
  // survives every App re-render. (The handle* function declarations below
  // are hoisted, so assigning here each render is safe.)
  const feedActionsRef = useRef({
    startEdit: handleStartEdit,
    discardAndEdit,
    cancelEdit: handleCancelEdit,
    reopenEdit: reopenDiscardedEdit,
    saveEdit: handleSaveEdit,
    togglePin: handleTogglePin,
    addTag: openMemoTagDialog,
    copy: handleCopy,
    trash: handleTrash,
    restore: handleRestore,
    purge: handlePurge,
    toggleTask: handleToggleTask,
    hideFromReview,
    acceptEditConflict: (id: string) => {
      const current = syncStateRef.current.memos.get(id);
      if (!current || current.deletedAt) return;
      editingBaseSeqRef.current = current.seq;
      setEditConflictId(null);
      showToast(tr("Your draft is still here. Saving now will use the latest version as its base.", "草稿仍在，再次保存将以最新版本为基线"));
    },
    pickTag,
    toggleSelect,
    selectFrom: (memo: Memo) => enterSelectMode(memo.id),
    notice: (text: string, action?: ToastAction) => showToast(text, "info", action ? { action } : {}),
    takeBack: (memo: Memo) => void sendQueue.takeBack(memo.id),
    retrySend: (memo: Memo) => sendQueue.resume("reader", memo.id),
    discardUnsent: (memo: Memo) => sendQueue.discard(memo.id)
  });
  feedActionsRef.current = {
    startEdit: handleStartEdit,
    discardAndEdit,
    cancelEdit: handleCancelEdit,
    reopenEdit: reopenDiscardedEdit,
    saveEdit: handleSaveEdit,
    togglePin: handleTogglePin,
    addTag: openMemoTagDialog,
    copy: handleCopy,
    trash: handleTrash,
    restore: handleRestore,
    purge: handlePurge,
    toggleTask: handleToggleTask,
    hideFromReview,
    acceptEditConflict: (id: string) => {
      const current = syncStateRef.current.memos.get(id);
      if (!current || current.deletedAt) return;
      editingBaseSeqRef.current = current.seq;
      setEditConflictId(null);
      showToast(tr("Your draft is still here. Saving now will use the latest version as its base.", "草稿仍在，再次保存将以最新版本为基线"));
    },
    pickTag,
    toggleSelect,
    selectFrom: (memo: Memo) => enterSelectMode(memo.id),
    notice: (text: string, action?: ToastAction) => showToast(text, "info", action ? { action } : {}),
    takeBack: (memo: Memo) => void sendQueue.takeBack(memo.id),
    retrySend: (memo: Memo) => sendQueue.resume("reader", memo.id),
    discardUnsent: (memo: Memo) => sendQueue.discard(memo.id)
  };
  const feedHandlers = useMemo<FeedHandlers>(
    () => ({
      startEdit: (id) => feedActionsRef.current.startEdit(id),
      cancelEdit: (draft) => feedActionsRef.current.cancelEdit(draft),
      saveEdit: (memo, data) => feedActionsRef.current.saveEdit(memo, data),
      acceptEditConflict: (id) => feedActionsRef.current.acceptEditConflict(id),
      togglePin: (memo) => void feedActionsRef.current.togglePin(memo),
      addTag: (memo) => feedActionsRef.current.addTag(memo),
      copy: (memo) => void feedActionsRef.current.copy(memo),
      share: (memo) => setShareMemo(memo),
      trash: (memo) => void feedActionsRef.current.trash(memo),
      restore: (memo) => void feedActionsRef.current.restore(memo),
      purge: (memo) => void feedActionsRef.current.purge(memo),
      pickTag: (path) => feedActionsRef.current.pickTag(path),
      openImage: (items, index) => setLightbox({ items, index }),
      toggleSelect: (memo, extend) => feedActionsRef.current.toggleSelect(memo, extend),
      selectFrom: (memo) => feedActionsRef.current.selectFrom(memo),
      toggleTask: (memo, lineKey, checked) => feedActionsRef.current.toggleTask(memo, lineKey, checked),
      hideFromReview: (memo) => feedActionsRef.current.hideFromReview(memo),
      related: (memo) => setRelatedMemoId(memo.id),
      editDraftChange: (memoId, content) => {
        editDraftRef.current = { memoId, content };
      },
      editHandle: (memoId, handle, open) => {
        if (open) openEditHandleRef.current = { memoId, handle };
        else if (openEditHandleRef.current?.handle === handle) openEditHandleRef.current = null;
      },
      notice: (text, action) => feedActionsRef.current.notice(text, action),
      takeBack: (memo) => feedActionsRef.current.takeBack(memo),
      retrySend: (memo) => feedActionsRef.current.retrySend(memo),
      discardUnsent: (memo) => feedActionsRef.current.discardUnsent(memo)
    }),
    []
  );

  // The sidebar is memoized; its handlers read the latest closures through a
  // ref so App re-renders (every keystroke in search) never reach it.
  const sidebarActions = {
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
    onOpenReviewSettings: () => closeDrawer(() => setReviewSettingsOpen(true)),
    onOpenModelSettings: () =>
      closeDrawer(() => {
        setEnableSemanticWhenReady(false);
        setModelSettingsOpen(true);
      }),
    onOpenStats: () => closeDrawer(() => setStatsOpen(true)),
    onOpenStorage: () => closeDrawer(() => setStorageOpen(true)),
    onChangePasscode: () =>
      closeDrawer(() => {
        sessionEpochRef.current += 1;
        passcodeChangesRef.current += 1;
        changingPasscodeRef.current = true;
        setChangingPasscode(true);
      }),
    onRecoveryCode: () => closeDrawer(() => setRecoveryCodeOpen(true)),
    onOpenAccess: () => closeDrawer(() => setAccessOpen(true)),
    onExportData: () => closeDrawer(() => void handleExport()),
    onImportData: () => closeDrawer(() => importFileRef.current?.click()),
    onLogout: () => closeDrawer(() => setConfirmLogout(true))
  };
  const sidebarActionsRef = useRef(sidebarActions);
  sidebarActionsRef.current = sidebarActions;
  const sidebarHandlers = useMemo(() => stableHandlers(sidebarActionsRef), []);

  const lazyDialogFailed = useCallback(() => {
    setShareMemo(null);
    setStatsOpen(false);
    setStorageOpen(false);
    setAccessOpen(false);
    setReviewSettingsOpen(false);
    setModelSettingsOpen(false);
    showToast(tr("Couldn’t open this panel. Reload the page and try again.", "无法打开此面板，请刷新页面后重试"), "error");
  }, [showToast, tr]);
  useEffect(() => prefetchLazyDialogs(), []);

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

  // Select mode's keys: ⌘/Ctrl+A takes every memo in the list, Delete or
  // Backspace arms the batch delete (focus goes to its pill, so Enter
  // confirms and leaving it disarms) — never on its own, held or not. A
  // field or a dialog keeps its own keys; the rest are the app's.
  const selectKeysRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  selectKeysRef.current = (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || (view !== "memos" && view !== "trash")) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
    if (layerCount() > 0 || document.querySelector("[aria-modal='true']")) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && !event.shiftKey && event.key.toLowerCase() === "a") {
      event.preventDefault();
      if (visibleFeedIds.length > 0) mutateSelection(() => setSelected(new Set(visibleFeedIds)));
      return;
    }
    if (command || (event.key !== "Delete" && event.key !== "Backspace")) return;
    event.preventDefault();
    if (event.repeat || batchBusy || visibleSelected.size === 0) return;
    if (!confirmBatchDelete) setBatchDeleteArm(true);
    document.querySelector<HTMLElement>(".select-delete:not(:disabled)")?.focus({ preventScroll: true });
  };

  // Escape backs out of select mode (view switches already clear it inside
  // their own transitions; this is the keyboard path).
  useEffect(() => {
    if (!selectMode) return;
    function onKey(event: KeyboardEvent) {
      // An Escape that cancels an IME candidate belongs to the IME.
      if (event.key === "Escape" && !event.isComposing) exitSelectMode();
      else selectKeysRef.current(event);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, exitSelectMode]);

  // A filter change can hide a selected memo. Prune against the rendered feed
  // so a later batch action can never affect a card the user can no longer
  // see — and say so, since the picks left the count without a click. A
  // batch in flight is exempt: a sync can deliver its first committed chunk
  // before the last one returns, and the batch settles the selection itself.
  useEffect(() => {
    if (!selectMode || batchBusy) return;
    const next = selectionWithinVisibleIds(selected, visibleFeedIds);
    const unchanged = next.size === selected.size && [...next].every((id) => selected.has(id));
    if (unchanged) return;
    setSelected(next);
    setConfirmBatchDelete(false);
    const dropped = selected.size - next.size;
    if (selectionNoticeRef.current) dismissToast(selectionNoticeRef.current);
    if (next.size === 0) {
      // A sync can delete or filter away every failed retry target. Do not
      // strand the toolbar in an inert "0 selected" state.
      restoreLocationFocusRef.current = true;
      setSelectMode(false);
      selectionNoticeRef.current = showToast(
        tr("Selection cleared — the selected memos are no longer in view", "所选笔记已不在当前视图，选择已清除")
      );
    } else {
      selectionNoticeRef.current = showToast(
        tr(`${count(dropped, "memo")} left the selection — no longer in view`, `${count(dropped, "memo")}已不在当前视图，已从选择中移除`)
      );
    }
  }, [selectMode, batchBusy, selected, visibleFeedIds, showToast, dismissToast, count, tr]);

  useLayoutEffect(() => {
    if (selectMode || !restoreLocationFocusRef.current) return;
    restoreLocationFocusRef.current = false;
    focusLocation();
  }, [selectMode]);

  // The same floor for the controls a lens change removes from under the
  // press: ⌂, an ancestor crumb (it becomes the pill), a chip's ×, the
  // Trash/Review ⌂, the empty feed's way out. Armed on the press with what
  // has focus; once the new lens commits, a focus left on <body> lands on
  // the chip now in the removed one's slot (so × after × clears the trail
  // in turn), else on the location pill. Expires so a press that changed
  // nothing can't steer a later, unrelated lens change.
  const focusFloorRef = useRef<{ from: Element; chip: number; at: number } | null>(null);
  const armFocusFloor = useCallback(() => {
    const from = document.activeElement;
    if (!from || from === document.body) return;
    const chips = [...document.querySelectorAll(".topbar .filter-chip")];
    focusFloorRef.current = { from, chip: chips.findIndex((chip) => chip.contains(from)), at: performance.now() };
  }, []);
  useLayoutEffect(() => {
    const floor = focusFloorRef.current;
    focusFloorRef.current = null;
    if (!floor || floor.from.isConnected || performance.now() - floor.at > 1500) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const chips = [...document.querySelectorAll<HTMLElement>(".topbar .filter-chip")];
    const chip = floor.chip >= 0 && chips.length > 0 ? chips[Math.min(floor.chip, chips.length - 1)] : null;
    const target = chip
      ? chip.matches("button")
        ? chip
        : chip.querySelector<HTMLElement>("button.filter-chip-x")
      : document.querySelector<HTMLElement>(".topbar .loc-trigger");
    target?.focus({ preventScroll: true });
  }, [navLens]);

  async function handlePinTag(path: string, pinned: boolean) {
    try {
      const result = await guard(() => pinTag(path, pinned));
      if (!result) return;
      applySyncChanges([], [], [result.tag]);
      void runSync();
      notifyPeers();
      showToast(pinned ? tr(`Pinned #${path}`, `已置顶 #${path}`) : tr(`Unpinned #${path}`, `已取消置顶 #${path}`));
    } catch (cause) {
      showToast(errorMessage(cause, "Couldn’t complete the action.", "操作失败"), "error");
    }
  }

  /** Resolves true once renamed: the dialog exits in its busy look, then onDone closes it. */
  async function handleRenameTagConfirmed(to: string): Promise<boolean> {
    if (!renameTagTarget) return false;
    const from = renameTagTarget;
    if (tagRenamePathsOverlap(from, to)) {
      showToast(tr("A tag cannot be renamed to its own parent or child path.", "标签不能重命名到自身的上级或下级路径"), "error");
      return false;
    }
    if (refuseTagRewrite(from, to)) return false;
    // Onto a path already in use the two tags merge, and their memos can no
    // longer be told apart — no Undo for that. A plain rename reverses exactly.
    const merges = tagPathInUse(to);
    setDialogBusy(true);
    try {
      const result = await performTagRename(from, to, setRenameProgress);
      if (!result) return false;
      const undo = result.undo;
      if (merges || result.merged) {
        showToast(tr(`Merged #${from} into #${to} in ${count(result.updated, "memo")}`, `已将 #${from} 合并到 #${to}，更新了 ${count(result.updated, "memo")}`));
      } else {
        showToast(tr(`Renamed #${from} to #${to} in ${count(result.updated, "memo")}`, `已将 #${from} 重命名为 #${to}，更新了 ${count(result.updated, "memo")}`), "info", {
          action: undo ? { label: tr("Undo", "撤销"), run: () => void tagRenameUndoRef.current(from, to, undo) } : undefined
        });
      }
      return true;
    } catch (cause) {
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, from, to)) showToast(errorMessage(cause, "Couldn’t rename the tag.", "重命名标签失败"), "error");
      return false;
    } finally {
      setDialogBusy(false);
      setRenameProgress(null);
    }
  }

  /**
   * Say which memos a tag rename (or removal: `to` null) would leave empty
   * or over-long, before anything is sent; true when it refused. The API layer
   * checks again after the last sync page, including any newly arrived memos.
   */
  function refuseTagRewrite(from: string, to: string | null): boolean {
    const blockers = tagRewriteBlockers([...memos, ...unsent], from, to);
    const empty = blockers.empty.length;
    const tooLong = blockers.tooLong.length;
    if (empty + tooLong === 0) return false;
    showTagRewriteBlocked(from, to, empty, tooLong, [...blockers.empty, ...blockers.tooLong]);
    return true;
  }

  /**
   * TAG_REWRITE_BLOCKED from the rename itself (another device wrote a memo
   * in the way meanwhile), told as refuseTagRewrite tells it; false for any
   * other failure.
   */
  function showTagRewriteRefusal(cause: unknown, from: string, to: string | null): boolean {
    if (!(cause instanceof ApiError)) return false;
    const refusal = refusalOf(cause.params);
    if (cause.code !== "TAG_REWRITE_BLOCKED" || refusal.empty + refusal.tooLong === 0) return false;
    const named = refusal.ids.flatMap((id) => syncState.memos.get(id) ?? []);
    showTagRewriteBlocked(from, to, refusal.empty, refusal.tooLong, named);
    return true;
  }

  /** Names the memos in the way by their stamps (the first three), and what to do about them. */
  function showTagRewriteBlocked(from: string, to: string | null, empty: number, tooLong: number, named: readonly Memo[]) {
    const total = empty + tooLong;
    const stamps = named.slice(0, 3).map((memo) => formatTime(memo.createdAt, locale));
    const more = total - stamps.length;
    const listEn = stamps.length > 0 ? ` (${stamps.join("; ")}${more > 0 ? ` and ${formatNumber(more)} more` : ""})` : "";
    const listZh = stamps.length > 0 ? `（${stamps.join("、")}${more > 0 ? ` 等` : ""}）` : "";
    const them = total === 1 ? "it" : "them";
    const [reasonEn, reasonZh, fixEn, fixZh] =
      tooLong === 0
        ? [`would be left empty`, `会变成空白`, `Add some text to ${them} first.`, `请先补充内容`]
        : empty === 0
          ? [
              `would pass ${formatNumber(MAX_CONTENT_CHARS)} characters`,
              `会超过 ${formatNumber(MAX_CONTENT_CHARS)} 字`,
              `Shorten ${them} first.`,
              `请先缩短内容`
            ]
          : [`would be left empty or too long`, `会变成空白或超出长度上限`, `Edit ${them} first.`, `请先编辑这些笔记`];
    const [leadEn, leadZh] = to === null ? [`Couldn’t remove #${from}`, `无法移除 #${from}`] : [`Couldn’t rename #${from}`, `无法重命名 #${from}`];
    showToast(tr(`${leadEn}: ${count(total, "memo")} ${reasonEn}${listEn}. ${fixEn}`, `${leadZh}：${count(total, "memo")}${reasonZh}${listZh}，${fixZh}`), "error");
  }

  /** True when `path` or a tag under it is on any memo, Trash and the sends on their way included — renaming onto it merges. */
  function tagPathInUse(path: string): boolean {
    const carries = (memo: Memo) => tagsOf(memo).some((tag) => tagMatches(tag, path));
    return memos.some(carries) || unsent.some(carries);
  }

  /**
   * Rename on the server, then carry every per-device reference along: the
   * open tag lens, saved presets, a stats drill-down, the review scope and
   * the sends still on their way.
   */
  async function performTagRename(from: string, to: string, onProgress?: (fraction: number) => void, undo?: RenameUndo) {
    const release = sendQueue.hold();
    const scope = sendQueue.retagScope();
    try {
      const result = await guard(() => renameTag(from, to, onProgress, undo));
      if (!result) return undefined;
      applySyncChanges(result.memos, [], result.tags);
      sendQueue.retag(from, to, scope);
      setActiveTag((current) => (current && tagMatches(current, from) ? to + current.slice(from.length) : current));
      setSavedFilters((current) => renameSavedFilterTags(current, from, to));
      setStatsDrilldown((current) =>
        current?.kind === "tag" && tagMatches(current.tag, from) ? { ...current, tag: to + current.tag.slice(from.length) } : current
      );
      followTagChangeInReview(renameReviewSettingsTag(reviewSettings, from, to), true);
      void runSync();
      notifyPeers();
      return result;
    } finally {
      release();
    }
  }

  /** The rename toast's Undo: the same rename in reverse, unless that would now merge. */
  async function undoTagRename(from: string, to: string, undo: RenameUndo) {
    if (tagPathInUse(from)) {
      showToast(tr(`Couldn’t undo: #${from} is in use again`, `无法撤销：#${from} 已重新使用`), "error");
      return;
    }
    if (refuseTagRewrite(to, from)) return;
    try {
      const result = await performTagRename(to, from, undefined, undo);
      if (result) showToast(tr(`Renamed #${to} back to #${from}`, `已将 #${to} 改回 #${from}`));
    } catch (cause) {
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, to, from)) showToast(errorMessage(cause, "Couldn’t undo the rename.", "撤销重命名失败"), "error");
    }
  }
  // A toast's Undo outlives the render that created it; read the latest state.
  tagRenameUndoRef.current = undoTagRename;

  /** Resolves true once removed, for the dialog that asks when an AI would come to see the memos. */
  async function handleRemoveTag(path: string, revealing = false): Promise<boolean> {
    if (refuseTagRewrite(path, null)) return false;
    const release = sendQueue.hold();
    const scope = sendQueue.retagScope();
    try {
      const result = await guard(() => removeTag(path, undefined, revealing));
      if (!result) return false;
      // One change covers the whole blast radius: the tag row leaves the
      // sidebar (its siblings FLIP up), memo bodies cross-fade to their
      // tagless text — or, when the feed was filtered by that tag, the
      // filter resets and the whole list changes with it.
      const resets = activeTag !== null && tagMatches(activeTag, path);
      moveFeed(
        resets ? "lens" : "retag",
        result.memos.map((memo) => memo.id),
        () => {
          applySyncChanges(result.memos, [], result.tags);
          sendQueue.retag(path, null, scope);
          if (resets) setActiveTag(null);
          setSavedFilters((current) => removeSavedFiltersForTag(current, path));
          setStatsDrilldown((current) => (current?.kind === "tag" && tagMatches(current.tag, path) ? null : current));
        }
      );
      followTagChangeInReview(removeReviewSettingsTag(reviewSettings, path), false);
      void runSync();
      notifyPeers();
      showToast(tr(`Removed #${path} from ${count(result.updated, "memo")}`, `已从 ${count(result.updated, "memo")}中移除 #${path}`));
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "TAG_HIDDEN_FROM_AI") {
        setRevealTag({ path, keys: String(cause.params?.keys ?? "") });
        return false;
      }
      void runSync();
      notifyPeers();
      if (!showTagRewriteRefusal(cause, path, null)) showToast(errorMessage(cause, "Couldn’t remove the tag.", "移除标签失败"), "error");
      return false;
    } finally {
      release();
    }
  }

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
  exportAgainRef.current = handleExport;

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

  // ---- The search box's list (components/SearchJump) ----
  const tagEntries = useMemo(() => flattenTags(tagTree), [tagTree]);
  const pinnedEntries = useMemo(() => tagEntries.filter((tag) => pinnedTags.has(tag.path)), [tagEntries, pinnedTags]);
  const rememberRecent = useCallback((text: string) => setRecentSearches((current) => rememberSearch(current, text)), []);
  const coarsePointer = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

  /** A tag picked from the list: its lens, the typed words gone with the list. */
  function jumpToTag(path: string) {
    setJumpOpen(false);
    if (!(view === "memos" && activeTag === path && query === "")) {
      changeFeed(
        () => {
          setActiveTag(path);
          setStatsDrilldown(null);
          setView("memos");
          swapQuery("");
          setFilters((current) => (current.noTags ? { ...current, noTags: false } : current));
        },
        (lens) => ({ ...lens, view: "memos", tag: path, drilldown: null, query: "", filters: lens.filters.noTags ? { ...lens.filters, noTags: false } : lens.filters })
      );
    }
    // After the change, so the box narrows from where the motion found it.
    searchRef.current?.blur();
  }

  function actOnJump(row: JumpRow) {
    switch (row.kind) {
      case "recent":
        setJumpOpen(false);
        rememberRecent(row.text);
        changeFeed(
          () => swapQuery(row.text),
          (lens) => ({ ...lens, query: row.text })
        );
        return;
      case "saved":
        setJumpOpen(false);
        applySavedFilter(row.item);
        searchRef.current?.blur();
        return;
      case "pinned":
        jumpToTag(row.path);
        return;
      case "tag":
        jumpToTag(row.hit.path);
        return;
      case "search":
      case "meaning":
        // The feed already follows the text; this files it as a recent
        // search, and by meaning turns the lens on for it (the Brain's own
        // switch — the ranking lands later and moves the feed itself).
        setJumpOpen(false);
        rememberRecent(row.text);
        if (row.kind === "meaning" && !semanticOn) setSemanticOn(true);
        // On a phone the keyboard goes away, as the Search key always did.
        if (coarsePointer()) searchRef.current?.blur();
        return;
    }
  }

  const searchJump = useSearchJump({
    query: searchText,
    composing: searchComposition !== null,
    open: jumpOpen && view === "memos",
    tags: tagEntries,
    pinned: pinnedEntries,
    saved: savedFilters,
    recent: recentSearches,
    meaningAvailable: !semanticOn && modelOnDevice && !modelBusy,
    // The feed's figure for exactly the typed text; null while a deferred
    // keystroke is still on its way to the feed.
    searchCount: statsDrilldown === null && feedQuery === trimmedQuery ? visibleMemos.length : null,
    onAct: actOnJump,
    onForgetRecent: (text) => setRecentSearches((current) => forgetSearch(current, text)),
    onClearRecents: () => setRecentSearches([]),
    onComplete: (text) => {
      setJumpOpen(true);
      typeQuery(text);
    },
    onOpen: () => setJumpOpen(true),
    onCollapse: () => setJumpOpen(false)
  });

  /** Cheap (a key listing): asked as the box takes focus, not on every key. */
  const checkModelOnDevice = useCallback(() => {
    void storedModelState().then(
      (state) => setModelOnDevice(state === "complete"),
      () => setModelOnDevice(false)
    );
  }, []);

  // ---- The app's own keys (lib/shortcuts) ----
  // Only outside text fields and layers: the editor keeps ⌘K and friends,
  // the feed its select-mode keys, a menu, a panel or a dialog everything.
  // The layer stack is asked at the press, so a layer that registered in
  // this very commit already counts.
  useEffect(() => {
    if (phase !== "ready") return;
    function onKeyDown(event: KeyboardEvent) {
      const shortcut = globalShortcutOf(event);
      if (!shortcut || layerCount() > 0) return;
      if (isTextEntry(document.activeElement) || (event.target instanceof Element && isTextEntry(event.target))) return;
      // An open menu or panel answers its own keys.
      if (document.querySelector("[aria-modal='true'], .action-menu")) return;
      if (shortcut === "search") {
        const field = document.querySelector<HTMLInputElement>(".topbar .search-tools input");
        if (!field || field.closest("[inert]") || field.getClientRects().length === 0) return;
        event.preventDefault();
        field.focus();
        try {
          field.setSelectionRange(field.value.length, field.value.length);
        } catch {
          // Not every field type keeps a selection.
        }
        return;
      }
      if (shortcut === "compose") {
        if (revealComposer(window.matchMedia("(prefers-reduced-motion: reduce)").matches)) event.preventDefault();
        return;
      }
      if (shortcut === "undo") {
        // The newest toast only, and only its Undo: ⌘Z never reaches past
        // what the reader can see.
        const newest = toastsRef.current.filter((toast) => !toast.leaving).at(-1);
        if (!newest?.action || !isUndoLabel(newest.action.label)) return;
        event.preventDefault();
        newest.action.run();
        dismissToast(newest.id);
        return;
      }
      event.preventDefault();
      setShortcutsOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, dismissToast]);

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
                onClick={() => setReviewSettingsOpen(true)}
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
                    setModelSettingsOpen(true);
                    return;
                  }
                  // While work is unfinished the Brain is a monitor, not a
                  // switch: it opens the panel and marks the progress block.
                  if (semanticBusy) {
                    setModelSettingsAttend((count) => count + 1);
                    setModelSettingsOpen(true);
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
              <div className={`searchbox${searchOpen || trashText ? " is-open" : ""}`}>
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
              ) : view === "review" && reviewDealtToday && reviewDay.ids.length > 0 ? (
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
                  <button type="button" className="ghost-button feed-empty-action" onClick={() => setReviewSettingsOpen(true)}>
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
      {storageOpen ? (
        <LazyDialog onFail={lazyDialogFailed}>
          <StorageModal
            memos={memos}
            loadReport={loadStorageReport}
            onClose={() => setStorageOpen(false)}
            onOpenMemo={(id) => {
              setStorageOpen(false);
              revealMemo(id, undefined, true);
            }}
            onOpenTrash={() => {
              setStorageOpen(false);
              openTrash();
            }}
            onPurge={purgeFromStorage}
            vectors={semanticVectors}
            semanticStatus={semanticOn ? semantic.status : "off"}
            onTrashMemo={trashFromStorage}
            closeSignal={layerCloseSignal}
          />
        </LazyDialog>
      ) : null}
      {accessOpen ? (
        <LazyDialog onFail={lazyDialogFailed}>
          <AccessModal
            memos={memos}
            knownTags={knownTags}
            loadingMemos={bootstrapLoad !== null}
            onAuthLost={dropToLogin}
            onClose={() => setAccessOpen(false)}
            closeSignal={layerCloseSignal}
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
      {reviewSettingsOpen ? (
        <LazyDialog onFail={lazyDialogFailed}>
          <ReviewSettingsModal
            settings={reviewSettings}
            memos={activeMemos}
            knownTags={knownTags}
            onSave={handleSaveReviewSettings}
            onClose={() => setReviewSettingsOpen(false)}
            closeSignal={dialogCloseSignal}
            hiddenCount={reviewHiddenCount}
            onRestoreHidden={() => unhideFromReview(reviewHidden)}
          />
        </LazyDialog>
      ) : null}
      {modelSettingsOpen ? (
        <LazyDialog onFail={lazyDialogFailed}>
          <ModelSettingsModal
            onClose={() => {
              setModelSettingsOpen(false);
              setModelSettingsAttend(0);
              setEnableSemanticWhenReady(false);
            }}
            onModelReady={() => {
              setModelOnDevice(true);
              if (!enableSemanticWhenReady) return;
              setEnableSemanticWhenReady(false);
              setSemanticOn(true);
            }}
            onModelCleared={() => {
              setModelOnDevice(false);
              setEnableSemanticWhenReady(false);
              setSemanticOn(false);
            }}
            onSemanticRetry={semantic.retry}
            onSemanticReindex={semantic.rebuild}
            semanticStatus={semantic.status}
            semanticLive={semantic.live}
            semanticError={semantic.error}
            semanticIndexedMemos={semantic.indexedMemos}
            semanticRebuilding={semantic.rebuilding}
            semanticQuery={view === "memos" ? feedQuery : ""}
            attend={modelSettingsAttend}
            closeSignal={dialogCloseSignal}
          />
        </LazyDialog>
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
      {changingPasscode ? (
        <ChangePasscode
          onClose={() => setChangingPasscode(false)}
          onAuthLost={dropToLogin}
          closeSignal={dialogCloseSignal}
          onDone={() => {
            setChangingPasscode(false);
            showToast(tr("Updated your passcode. Other devices will ask for the new one.", "已更新密码，其他设备需要输入新密码"));
          }}
        />
      ) : null}
      {recoveryCodeOpen ? (
        <RecoveryCodeDialog
          onClose={() => setRecoveryCodeOpen(false)}
          onRenewed={() => showToast(tr("The new recovery code is in use. The old one no longer works.", "新的恢复码已启用，旧的已失效"))}
          onAuthLost={dropToLogin}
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
            setModelSettingsOpen(true);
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
