import { useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import type { NotebookMode, PasscodeKind } from "../lib/api";
import type { Phase } from "./model";

/**
 * Where the session stands: the screen it is on, the notebook's mode, and the
 * guards that keep an answer to an old session out of a new one.
 */
export function useSession() {

  const [phase, setPhase] = useState<Phase>("checking");
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupAllowed, setSetupAllowed] = useState(true);
  /** A recovery code exists, so the gate offers it for a forgotten passcode. */
  const [gateMode, setGateMode] = useState<NotebookMode>("legacy");
  /** The passcode just typed at the gate, for the upgrade that follows it. */
  const [upgradePasscode, setUpgradePasscode] = useState<{ passcode: string; kind: PasscodeKind }>();
  const [bootError, setBootError] = useState<string | null>(null);

  // Invalidates results from requests that started under an older session.
  // This matters when a delayed mutation resolves after logout + re-login:
  // its response must never be merged into the newly bootstrapped notebook.
  const sessionEpochRef = useRef(0);

  const phaseRef = useLatest(phase);

  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // The gate's "session expired" toast, dismissed once the passcode unlocks.
  const authToastRef = useRef(0);

  const bootAttemptRef = useRef(0);

  const logoutBusyRef = useRef(false);
  // From the press of Log Out until the gate shows (finishLogout) — the
  // dialog's exit included, while logoutBusyRef is already down: no send
  // goes out with a session that is ending.
  const leavingRef = useRef(false);

  return {
    phase, authToastRef, setConfirmLogout, sessionEpochRef, setPhase, loggingOut, setBootError, setGateMode, setUpgradePasscode,
    bootAttemptRef, setNeedsSetup, setSetupAllowed, confirmLogout, gateMode, logoutBusyRef, leavingRef, setLoggingOut, phaseRef, bootError,
    needsSetup, setupAllowed, upgradePasscode
  };
}

export type Session = ReturnType<typeof useSession>;
