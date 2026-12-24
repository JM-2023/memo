import { useCallback, useEffect, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import { announce } from "../lib/liveAnnouncer";
import { TOAST_LEAVE_MS, TOAST_LIMIT, toastDuration, type ToastOptions, type ToastState } from "./toasts";
import type { Session } from "./useSession";
import { useI18n } from "../lib/i18n";

interface ToastsDeps {
  session: Session;
}

/**
 * The toasts on screen: raised, revised in place, held while the reader is on
 * them, and gone when their time is up.
 */
export function useToasts({ session }: ToastsDeps) {
  const { tr } = useI18n();
  const { authToastRef } = session;

  const [toasts, setToasts] = useState<ToastState[]>([]);

  // Per-toast clocks. A paused entry (pointer or focus on the stack, or the
  // tab in the background) keeps only its remaining time; resuming re-arms
  // from there once nothing holds the clocks any more.
  const toastTimersRef = useRef(new Map<number, { timer: number; expiresAt: number; remaining: number }>());
  const toastSeqRef = useRef(0);
  const toastsPausedRef = useRef(false);
  const toastHoldsRef = useRef(new Set<"pointer" | "focus" | "hidden">());

  const toastsRef = useLatest(toasts);
  // The selection-pruned notice replaces itself rather than stacking up
  // while a search is being typed.
  const selectionNoticeRef = useRef(0);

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

  return { clearToasts, showToast, dismissToast, reviseToast, selectionNoticeRef, toastsRef, updateToastDetail, toasts, holdToasts };
}

export type Toasts = ReturnType<typeof useToasts>;
