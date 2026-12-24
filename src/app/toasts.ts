import type { SendStatusKind } from "../components/SendStatus";
import { EXIT_MS } from "../lib/motion";

export interface ToastAction {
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

export interface ToastState {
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

export interface ToastOptions {
  action?: ToastAction;
  detail?: string;
  /** Overrides the length-derived stay, in ms. */
  duration?: number;
  sendId?: string;
  sendStatus?: SendStatusKind;
}

/** Toasts up at once; past this the oldest steps off. */
export const TOAST_LIMIT = 3;

/** A progress toast stays until its work ends (the longest setTimeout delay). */
export const STICKY_TOAST_MS = 2_147_483_647;
export const TOAST_LEAVE_MS = EXIT_MS;

/**
 * How long a toast stays: a reading pace for its length, with floors for an
 * error (it has to be read, not glimpsed) and for anything offering an
 * action (the hand needs time to reach it). Hovering or focusing the stack
 * holds every toast where it is.
 */
export function toastDuration(text: string, tone: "info" | "error", hasAction: boolean): number {
  const reading = 2_600 + Math.max(0, text.length - 32) * 40;
  const floor = hasAction ? 6_000 : tone === "error" ? 5_000 : 0;
  return Math.min(10_000, Math.max(floor, reading));
}
