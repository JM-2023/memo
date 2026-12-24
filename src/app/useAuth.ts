import { ApiError, AuthRequiredError, getAuthStatus, login, logout, type PasscodeKind, recoverNotebook, setupPassword } from "../lib/api";
import { invalidateSnapshot } from "../lib/cache";
import { clearLocalDeviceData } from "../lib/logoutCleanup";
import { isUnreachable, offlineUnlockAvailable, unlockOffline } from "../lib/offlineUnlock";
import type { OutboxQueue } from "../lib/outboxQueue";
import { needsUpgrade } from "./model";
import type { Notebook } from "./notebook";
import type { Boot } from "./useBoot";
import type { Session } from "./useSession";
import type { Toasts } from "./useToasts";
import { useI18n } from "../lib/i18n";

interface AuthDeps {
  session: Session;
  toaster: Toasts;
  notebook: Notebook;
  boot: Boot;
  sendQueue: OutboxQueue;
  resetSessionUi: () => void;
  resetLocalWorkspaceState: () => void;
  discardHeldDrafts: () => void;
  dropToLogin: (revoked?: boolean) => void;
  notifyLogout: () => void;
}

/**
 * Signing in, setting up, recovering, upgrading and leaving.
 */
export function useAuth({
  session, toaster, notebook, boot, sendQueue, resetSessionUi, resetLocalWorkspaceState, discardHeldDrafts, dropToLogin, notifyLogout
}: AuthDeps) {
  const { errorMessage, tr } = useI18n();
  const {
    authToastRef, gateMode, leavingRef, logoutBusyRef, sessionEpochRef, setBootError, setConfirmLogout, setGateMode, setLoggingOut,
    setNeedsSetup, setPhase, setUpgradePasscode
  } = session;
  const { dismissToast } = toaster;
  const { showToast } = notebook;
  const { enterApp, offlineGate } = boot;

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

  /** The passcode against this device's own copy; the server is not asked. */
  async function openOffline(passcode: string) {
    sessionEpochRef.current += 1;
    const opened = await unlockOffline(passcode);
    if (opened === "wrong-passcode") throw new ApiError("INVALID_LOGIN", 401, "Incorrect passcode");
    if (opened === "unavailable") throw new ApiError("NETWORK_ERROR", 0, "The server could not be reached.");
    dismissAuthToast();
    await enterApp(true, Promise.resolve({ kind: "offline", snapshot: opened.snapshot }));
  }

  async function handleLogin(passcode: string, kind: PasscodeKind) {
    if (offlineGate) return openOffline(passcode);
    sessionEpochRef.current += 1;
    const answer = await login(passcode, kind).catch(async (cause: unknown) => {
      // The connection went while the gate stood here.
      if (isUnreachable(cause) && (await offlineUnlockAvailable())) return null;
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
    if (!answer) return openOffline(passcode);
    const { mode } = answer;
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

  return { handleLogin, handleSetup, handleRecover, handleUpgraded, leaveUpgrade, handleLogout, finishLogout };
}

export type Auth = ReturnType<typeof useAuth>;
