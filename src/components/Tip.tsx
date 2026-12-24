import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";
import { useLatest } from "../hooks/useLatest";

export interface TipContent {
  /** Emphasised leading part, e.g. "3 条". */
  strong?: string;
  text: string;
}

interface TipState extends TipContent {
  /** Anchor top-center (or bottom-center when flipped) in viewport coords. */
  x: number;
  y: number;
  below: boolean;
}

export interface TipOptions {
  /**
   * The first-show delay for this anchor, in ms. Tips that are read while
   * scanning (a heat grid) can ask for less than the default hover intent.
   */
  delay?: number;
}

export interface TipBinding {
  onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
  onBlur: () => void;
}

interface TipApi {
  show: (anchor: Element, tip: TipContent, options?: TipOptions) => void;
  hide: () => void;
  /**
   * Spread onto an anchor: the tip shows for a hovering mouse or pen and for
   * keyboard focus, not for a touch (a tap's emulated hover would leave the
   * bubble standing after the tap) or a click's focus. Pass a function to
   * read live state at show time. The bubble itself is aria-hidden, so
   * anything it says beyond the anchor's name must also reach the anchor's
   * accessible name, description or aria-keyshortcuts.
   */
  bind: (content: TipContent | (() => TipContent | null), options?: TipOptions) => TipBinding;
}

/** A tip binding whose onFocus also runs the anchor's own focus handler. */
export function withFocus(binding: TipBinding, onFocus: () => void): TipBinding {
  return {
    ...binding,
    onFocus: (event) => {
      onFocus();
      binding.onFocus(event);
    }
  };
}

function focusIsVisible(element: Element): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

const TipContext = createContext<TipApi | null>(null);

export function useTip(): TipApi {
  const api = useContext(TipContext);
  if (!api) throw new Error("useTip must be used inside <TipProvider>");
  return api;
}

/** Hover intent: a cursor merely crossing the topbar shows nothing. */
const SHOW_DELAY = 400;
/** First-show delay for data cells (heat grids, bars) that are read by scanning. */
export const DATA_TIP_DELAY = 150;
/** A tip asked for this soon after the last one hid shows at once. */
const SKIP_DELAY_WINDOW = 400;
const HIDE_GRACE = 80;

/**
 * One floating tooltip for the whole app, portaled to <body> so it can never
 * hide under sibling cells, cards or modals (the old data-tip pseudo-element
 * could). Hover-intent timing: a deliberate pause before the first show, a
 * grace period on leave — so sweeping across a heat grid makes the bubble
 * glide from cell to cell instead of flickering — and skip-delay grouping:
 * once one tip has been read, the next one within a beat needs no pause.
 */
export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipState | null>(null);
  const [visible, setVisible] = useState(false);
  // Entering from hidden: position instantly (no transform transition).
  const [snap, setSnap] = useState(true);

  const bubbleRef = useRef<HTMLDivElement>(null);
  const showTimer = useRef(0);
  const hideTimer = useRef(0);
  const visibleRef = useLatest(visible);
  const lastHiddenAtRef = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    // Only a hide counts (not the initial hidden state): it opens the
    // skip-delay window for the next anchor.
    return () => {
      if (visible) lastHiddenAtRef.current = performance.now();
    };
  }, [visible]);

  const place = useCallback((anchor: Element, content: TipContent): TipState => {
    const rect = anchor.getBoundingClientRect();
    const below = rect.top < 76;
    return { ...content, x: rect.left + rect.width / 2, y: below ? rect.bottom : rect.top, below };
  }, []);

  const show = useCallback(
    (anchor: Element, content: TipContent, options?: TipOptions) => {
      window.clearTimeout(hideTimer.current);
      if (visibleRef.current) {
        window.clearTimeout(showTimer.current);
        setSnap(false);
        setTip(place(anchor, content));
        return;
      }
      window.clearTimeout(showTimer.current);
      const reveal = () => {
        setSnap(true);
        setTip(place(anchor, content));
        setVisible(true);
      };
      const grouped = performance.now() - lastHiddenAtRef.current < SKIP_DELAY_WINDOW;
      const delay = grouped ? 0 : options?.delay ?? SHOW_DELAY;
      if (delay <= 0) reveal();
      else showTimer.current = window.setTimeout(reveal, delay);
    },
    [place]
  );

  const hide = useCallback(() => {
    window.clearTimeout(showTimer.current);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setVisible(false), HIDE_GRACE);
  }, []);

  // Anything that moves or reinterprets the page kills the tip immediately.
  useEffect(() => {
    if (!visible) return;
    const dismiss = () => {
      window.clearTimeout(showTimer.current);
      window.clearTimeout(hideTimer.current);
      setVisible(false);
    };
    window.addEventListener("scroll", dismiss, { capture: true, passive: true });
    window.addEventListener("resize", dismiss);
    window.addEventListener("pointerdown", dismiss, true);
    // Escape closes it too, without claiming the key (WCAG 1.4.13): an open
    // edit or a menu still hears the same press.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("scroll", dismiss, { capture: true });
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [visible]);

  useEffect(
    () => () => {
      window.clearTimeout(showTimer.current);
      window.clearTimeout(hideTimer.current);
    },
    []
  );

  // Keep the bubble on screen: nudge it horizontally once its true width is
  // known (direct style write — no re-render, no feedback loop).
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble || !tip) return;
    const half = bubble.offsetWidth / 2;
    const clampedX = Math.min(Math.max(tip.x, 8 + half), window.innerWidth - 8 - half);
    const dx = clampedX - tip.x;
    bubble.style.setProperty("--tip-dx", `${dx.toFixed(1)}px`);
  }, [tip]);

  const bind = useCallback(
    (content: TipContent | (() => TipContent | null), options?: TipOptions): TipBinding => {
      // A function may return null: nothing to say in the current state.
      const showFor = (anchor: HTMLElement) => {
        const value = typeof content === "function" ? content() : content;
        if (value) show(anchor, value, options);
      };
      return {
        onPointerEnter: (event) => {
          if (event.pointerType !== "touch") showFor(event.currentTarget);
        },
        onPointerLeave: hide,
        onFocus: (event) => {
          if (focusIsVisible(event.currentTarget)) showFor(event.currentTarget);
        },
        onBlur: hide
      };
    },
    [show, hide]
  );

  const api = useMemo(() => ({ show, hide, bind }), [show, hide, bind]);

  return (
    <TipContext value={api}>
      {children}
      {createPortal(
        <div
          className={`tip${visible ? " is-show" : ""}${snap ? " is-snap" : ""}${tip?.below ? " is-below" : ""}`}
          style={tip ? { transform: `translate3d(${tip.x.toFixed(1)}px, ${tip.y.toFixed(1)}px, 0)` } : undefined}
          aria-hidden="true"
        >
          {tip ? (
            <div ref={bubbleRef} className="tip-bubble">
              {tip.strong ? <b>{tip.strong}</b> : null}
              <span>{tip.text}</span>
            </div>
          ) : null}
        </div>,
        document.body
      )}
    </TipContext>
  );
}
