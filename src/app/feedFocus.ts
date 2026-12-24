import { layoutRect } from "../lib/feedBoxes";
import type { Departure } from "../lib/feedMotion";
import { SCROLL_JUMP_EVENT } from "../lib/navHistory";

/** Frames to keep re-aiming a revealed card while content-visibility cards above it settle. */
export const REVEAL_SETTLE_FRAMES = 6;
export const REVEAL_INTERRUPTS: readonly (keyof WindowEventMap)[] = ["wheel", "touchstart", "keydown", "mousedown"];

/**
 * Scroll a revealed feed slot to the centre of the viewport below the sticky
 * topbar using a controlled per-frame glide + settling re-aim, rather than
 * native smooth scroll (which scroll anchoring cuts short as content-visibility
 * cards above materialize). Honours prefers-reduced-motion, dispatches
 * SCROLL_JUMP_EVENT for scroll-driven chrome, and yields immediately to reader input.
 */
export function scrollRevealedSlot(slot: HTMLElement): () => void {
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
export function focusStranded(was: Element | null): boolean {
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
export const LOCATION_FOCUS = [".loc-trigger", ".trash-select-button", ".view-trail .crumb-home"];

export function focusLocation(): void {
  for (const selector of LOCATION_FOCUS) {
    const target = document.querySelector<HTMLElement>(selector);
    if (!target) continue;
    target.focus({ preventScroll: true });
    return;
  }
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
export function holdFeedFocus(memoId?: string): (departed?: Departure) => void {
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
