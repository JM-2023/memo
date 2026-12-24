import { useCallback, useEffect, useRef } from "react";
import { useLatest, useLatestInto } from "../hooks/useLatest";
import { AuthRequiredError, bootstrap, type BootstrapResponse } from "../lib/api";
import { announce } from "../lib/liveAnnouncer";
import { applySyncDelta } from "../lib/syncState";
import { BOOTSTRAP_FAILED_AFTER, BOOTSTRAP_RETRY_MAX_MS } from "./model";
import type { Dialogs } from "./useDialogs";
import type { Records } from "./useRecords";
import type { Session } from "./useSession";
import { useI18n } from "../lib/i18n";

interface BootstrapLoadDeps {
  session: Session;
  records: Records;
  dialogs: Dialogs;
  dropToLogin: (revoked?: boolean) => void;
  handleServerReset: () => void;
}

/**
 * The rest of a cold start: older pages arrive in the background, with retries
 * that back off and a failure said once.
 */
export function useBootstrapLoad({ session, records, dialogs, dropToLogin, handleServerReset }: BootstrapLoadDeps) {
  const { tr } = useI18n();
  const { phase, sessionEpochRef } = session;
  const { bootstrapJobRef, bootstrapLoad, setBootstrapLoad, setSyncState } = records;
  const { changingPasscode } = dialogs;

  // The cold-start loading line ticks per page, so it is not a live region;
  // only a stalled load is spoken.
  const bootstrapFailed = bootstrapLoad?.failed === true;
  useEffect(() => {
    if (bootstrapFailed) announce(tr("Couldn’t load the rest of your memos", "其余笔记载入失败"));
  }, [bootstrapFailed, tr]);

  // Stable callbacks below read these, so a language change (which renews
  // dropToLogin) never renews enterApp and re-runs the boot effect.
  const dropToLoginRef = useLatest(dropToLogin);
  const pumpBootstrapRef = useRef<() => Promise<void>>(async () => undefined);
  // Background pages pause while the passcode changes, for the same reason
  // useSync does: a page sent with the old cookie can 401 after the rotation.
  const changingPasscodeRef = useLatest(changingPasscode);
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
  useLatestInto(pumpBootstrapRef, pumpBootstrap);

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

  return { pumpBootstrapRef, passcodeChangesRef, changingPasscodeRef, retryBootstrap };
}

export type BootstrapLoad = ReturnType<typeof useBootstrapLoad>;
