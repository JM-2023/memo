import { CircleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ToastState } from "../app/toasts";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { useBottomSheetUp } from "../hooks/useLayer";
import { MODAL_EXEMPT_ATTR } from "../hooks/useModalA11y";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { EASE, EASE_OUT, T_ENTER, T_FAST } from "../lib/motion";
import type { SendState } from "../lib/outbox";
import { startToastSwipe, toastSwipeDirection } from "../lib/toastSwipe";
import { SendStatus, sendStatusTone } from "./SendStatus";

export interface ToastStackProps {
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
export function ToastStack({ toasts, sendStates, dismissLabel, regionLabel, onDismiss, onHold }: ToastStackProps) {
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
