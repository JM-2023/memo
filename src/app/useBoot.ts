import { type Dispatch, type RefObject, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { syncAccessShares } from "../lib/accessKeys";
import { ApiError, AuthRequiredError, bootstrap, getAuthStatus, isSessionRevoked } from "../lib/api";
import { type BootStart, startBoot } from "../lib/boot";
import { adoptCacheKey, invalidateSnapshot, openSnapshot } from "../lib/cache";
import { clearLocalDeviceData } from "../lib/logoutCleanup";
import { createNavStore } from "../lib/navHistory";
import { isUnreachable, offlineUnlockAvailable } from "../lib/offlineUnlock";
import { loadRecentSearches } from "../lib/recentSearches";
import { loadReviewDay, loadReviewHidden, loadReviewSeen, loadReviewSettings } from "../lib/review";
import { loadSavedFilters } from "../lib/savedFilters";
import { applySyncDelta, createSyncState } from "../lib/syncState";
import type { SyncStatus } from "../lib/useSync";
import { openedVault } from "../lib/vault";
import { withViewTransition } from "../lib/viewTransition";
import { unlockWorkspace } from "../lib/workspaceStorage";
import { needsUpgrade } from "./model";
import type { BootstrapLoad } from "./useBootstrapLoad";
import type { Lens } from "./useLens";
import type { Records } from "./useRecords";
import type { ReviewState } from "./useReviewState";
import type { Session } from "./useSession";

interface BootDeps {
  session: Session;
  records: Records;
  lens: Lens;
  review: ReviewState;
  coldLoad: BootstrapLoad;
  setReveal: Dispatch<SetStateAction<{ x: number; y: number; } | null>>;
  errorMessageRef: RefObject<(cause: unknown, fallbackEn?: string, fallbackZh?: string) => string>;
  resetLocalWorkspaceState: () => void;
  setCursor: (cursor: number) => void;
  setSyncEpoch: (epoch: string) => void;
  syncStatus: SyncStatus;
  snapshotWriter: boolean;
}

/**
 * Opening the notebook: from the sealed snapshot when there is one, from the
 * server otherwise, and the retries when neither answers.
 */
export function useBoot({
  session, records, lens, review, coldLoad, setReveal, errorMessageRef, resetLocalWorkspaceState, setCursor, setSyncEpoch, syncStatus,
  snapshotWriter
}: BootDeps) {
  const { bootAttemptRef, phase, sessionEpochRef, setBootError, setGateMode, setNeedsSetup, setPhase, setSetupAllowed, setUpgradePasscode } = session;
  const {
    bootstrapJobRef, bootstrapLoad, memos, setBootstrapLoad, setSnapshotCursor, setSnapshotSyncEpoch, setSyncState, skipSnapshotSaveForRef,
    stopBootstrapLoad
  } = records;
  const { navStoreRef, setRecentSearches, setSavedFilters } = lens;
  const { setReviewDay, setReviewHidden, setReviewSeen, setReviewSettings } = review;
  const { pumpBootstrapRef } = coldLoad;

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
  // The gate stands here because nothing answered, not because the session
  // ended: the passcode opens the copy on this device (lib/offlineUnlock).
  const [offlineGate, setOfflineGate] = useState(false);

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
      if (begun.kind === "offline") {
        // The snapshot as it was sealed. The first pull that gets through
        // brings it up to date, or finds the session gone.
        const { snapshot } = begun;
        const state = createSyncState(snapshot.memos, snapshot.tags, snapshot.purged);
        setSyncState(state);
        setSnapshotCursor(snapshot.cursor);
        setSnapshotSyncEpoch(snapshot.syncEpoch);
        setCursor(snapshot.cursor);
        setSyncEpoch(snapshot.syncEpoch);
        skipSnapshotSaveForRef.current = state;
        entered = true;
      }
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
      setOfflineGate(false);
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
          if (isUnreachable(cause) && (await offlineUnlockAvailable())) {
            // (In the same way as the gate below.)
            withViewTransition((animated) => {
              if (attempt !== bootAttemptRef.current) return;
              flushSync(() => {
                settleRetry();
                setNeedsSetup(false);
                setGateMode("active");
                setOfflineGate(true);
                setMarkCarried(animated);
                setPhase("login");
              });
            });
            return;
          }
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
            setOfflineGate(false);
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

  /** From the offline gate: ask the server first, so a gate that would only come back is never taken away. */
  const reconnect = useCallback(async () => {
    await getAuthStatus();
    void runInitialBoot();
  }, [runInitialBoot]);

  useEffect(() => {
    if (phase !== "login" || !offlineGate) return;
    const again = () => void reconnect().catch(() => undefined);
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [phase, offlineGate, reconnect]);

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

  return { enterApp, offlineGate, reconnect, bootStill, bootRetrying, bootFailures, bootRetryButtonRef, bootRefocusRef, retryBoot, markCarried };
}

export type Boot = ReturnType<typeof useBoot>;
