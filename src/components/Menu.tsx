import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLayer } from "../hooks/useLayer";
import { afterExit, continueFrom, paintedFrameOf, type PaintedFrame } from "../hooks/useOverlayExit";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { sheetMode, SHEET_QUERY, useSheet } from "../hooks/useSheet";
import { EXIT_MS, T_EXIT, T_FAST } from "../lib/motion";

/** ARIA wiring for the trigger button — spread it onto the button. */
export interface MenuTriggerProps {
  id: string;
  "aria-haspopup": "menu" | "dialog";
  "aria-expanded": boolean;
  "aria-controls": string | undefined;
}

interface MenuProps {
  /**
   * Renders the trigger button; `open` lets it style its active state, and
   * `triggerProps` carries the popup/expanded/controls wiring (plus the id
   * the panel is labelled by) so callers don't each re-derive it.
   */
  trigger: (open: boolean, triggerProps: MenuTriggerProps) => ReactNode;
  /** Menu body; call `close()` from item handlers. */
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  className?: string;
  /**
   * "menu" (default) is a menuitem list: arrow-key roving focus, Tab closes.
   * "panel" is a small non-modal dialog for mixed controls (toggles, date
   * inputs): Tab moves naturally, arrow keys stay with the focused control.
   * Both share the same surface, phases and dismissal behavior.
   */
  kind?: "menu" | "panel";
  /** Accessible name for the panel — required with kind="panel". */
  panelLabel?: string;
  /** Extra class on the floating panel itself — the only way to style a
      portaled panel, which renders outside `.menu-root`. */
  panelClassName?: string;
  /**
   * Render the panel in a body portal with fixed positioning — needed when
   * the trigger lives inside an overflow container (the sidebar tag list)
   * that would otherwise clip an absolutely-positioned panel. Flips upward
   * near the bottom edge; any scroll closes it.
   */
  portal?: boolean;
  /**
   * Opens the menu from outside: bump the number and the panel opens as if
   * its trigger had been clicked (a filter chip handing the reader back to
   * the panel it came from). 0 / undefined never opens.
   */
  openSignal?: number;
  /**
   * Where an openSignal open puts focus (a selector inside the panel): the
   * control the outside caller stands for, scrolled into the panel's view.
   * Falls back to the usual first control when nothing matches.
   */
  openSignalFocus?: string;
  /**
   * Viewport coordinates for an openSignal open (e.g. a card's context menu).
   * When set, the panel portals to document.body at this point and clamps
   * inside the visible viewport below any sticky topbar instead of anchoring
   * on the trigger button (which may be scrolled off-screen).
   */
  openSignalAnchor?: { x: number; y: number } | null;
}

interface PortalPos {
  /** Downward panels pin `top`; upward ones pin `bottom` so the panel stays
      glued to the trigger even when its content (e.g. a delete-confirm swap)
      changes height. */
  top?: number;
  bottom?: number;
  left: number;
  up: boolean;
  originX: "left" | "right";
}

/** Type-ahead keeps its letters this long between presses. */
const TYPEAHEAD_RESET_MS = 500;
/** Opened again this soon after closing, the rows are simply there: they were just read. */
const REOPEN_INSTANT_MS = 1000;
/** menu-out's duration (app.css, .action-menu.is-closing: --t-fast) — change the two together. */
const MENU_OUT_MS = T_FAST;
/**
 * The exit's length where the engine can't report it: menu-out plus the same
 * frame of slack EXIT_MS adds to the shared --t-exit, so the panel unmounts
 * after its last frame, never on it.
 */
const MENU_EXIT_MS = MENU_OUT_MS + (EXIT_MS - T_EXIT);

function itemLabel(item: HTMLElement): string {
  return (item.textContent || item.getAttribute("aria-label") || "").trim().toLocaleLowerCase();
}

function isTextEntry(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

const PAGE_FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])"
].join(",");

/** The most a panel may be given when it cannot fit: the room, but never a sliver. */
function fitRoom(room: number): number {
  return Math.max(120, Math.floor(room));
}

/**
 * The phone's version of the surface: the same panel as a bottom sheet, over
 * the dialogs' scrim and with their gestures (useSheet) — a tap on the scrim
 * or a pull down closes it. Its own component so that the touch guard a sheet
 * needs stands only while one is up, not for every closed menu on the page.
 */
function MenuSheet({ closing, onDismiss, children }: { closing: boolean; onDismiss: () => void; children: ReactNode }) {
  const backdrop = useSheet(onDismiss);
  return (
    <div className={`overlay menu-overlay${closing ? " is-closing" : ""}`} {...backdrop}>
      {children}
    </div>
  );
}

/**
 * Popover action menu (opaque floating surface). Owns open state, closes on
 * outside pointer-down and Escape, and animates in via .action-menu CSS.
 * Closing holds the panel one beat in a "closing" phase so it can play the
 * reverse morph before unmounting. On a phone the panel is a bottom sheet
 * instead of a popover, wherever it was opened from.
 */
export function Menu({ trigger, children, align = "right", className, panelClassName, portal = false, kind = "menu", panelLabel, openSignal, openSignalFocus, openSignalAnchor }: MenuProps) {
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  // No row cascade (.is-instant): the keyboard wants the rows now, and a
  // menu reopened within a beat of closing has nothing new to introduce.
  const [instant, setInstant] = useState(false);
  const closedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const [pos, setPos] = useState<PortalPos | null>(null);
  // Explicit viewport coordinates for a context-menu open: portals the panel
  // away from an off-screen trigger while staying cleared for trigger clicks.
  const [pointAnchor, setPointAnchor] = useState<{ x: number; y: number } | null>(null);
  // Decided as it opens, not subscribed to: a card per memo holds a menu, and
  // only the open one has a presentation to choose.
  const [sheet, setSheet] = useState(false);
  const portaled = !sheet && (portal || pointAnchor !== null);
  // In-flow (non-portal) panels open downward unless that would run past the
  // viewport bottom while the space above has room — see the flip effect.
  const [flipUp, setFlipUp] = useState(false);
  // When the panel is taller than the room on either side (a phone held
  // sideways), it slides up over its trigger to use the screen's full height,
  // and scrolls if even that is short, instead of running off-screen.
  // `top` is in-flow only: the panel's offset from its root.
  const [fit, setFit] = useState<{ top?: number; maxHeight: number | null } | null>(null);
  const reducedMotion = useReducedMotion();
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const panelId = `${baseId}-panel`;
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const focusEdgeRef = useRef<"first" | "last">("first");
  const restoreTriggerRef = useRef(false);
  // A menu opened at a point (right-click, Shift+F10) remembers what held
  // focus as it opened: its trigger may be scrolled out of sight by then.
  const openerRef = useRef<HTMLElement | null>(null);
  const typeaheadRef = useRef({ text: "", timer: 0 });
  const framePendingRef = useRef<PaintedFrame | null>(null);
  const open = phase === "open";

  function triggerElement() {
    return rootRef.current?.querySelector<HTMLElement>(".menu-trigger-slot > button, .menu-trigger-slot [tabindex]:not([tabindex='-1'])") ?? null;
  }

  /** Whether the reader can see `el`: laid out, inside the viewport and clear of the sticky topbar. */
  function inSight(el: HTMLElement): boolean {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const ceiling = Math.max(0, document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0);
    return rect.top >= ceiling && rect.bottom <= window.innerHeight;
  }

  /**
   * Where focus goes home to as the menu closes: its trigger — unless the
   * menu opened at a point and the trigger is out of sight (a long card's ⋯
   * scrolled off above), where focus returns to what held it at the open,
   * as a platform context menu leaves focus where it was. Focus restored to
   * an unseen ⋯ would send the next Tab off from there.
   */
  function homeElement(): HTMLElement | null {
    const trigger = triggerElement();
    const opener = openerRef.current;
    if (!opener || (trigger && inSight(trigger))) return trigger;
    const usable =
      opener.isConnected &&
      !opener.closest("[inert]") &&
      !panelRef.current?.contains(opener) &&
      !(opener instanceof HTMLButtonElement && opener.disabled);
    return usable ? opener : trigger;
  }

  function menuItems() {
    return [...(panelRef.current?.querySelectorAll<HTMLElement>("[role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox']") ?? [])].filter(
      (item) => !item.hasAttribute("disabled") && item.getAttribute("aria-disabled") !== "true"
    );
  }

  function focusAfterTrigger(backward: boolean) {
    const triggerNode = homeElement();
    if (!triggerNode) return;
    const candidates = [...document.querySelectorAll<HTMLElement>(PAGE_FOCUSABLE)].filter(
      (element) =>
        !panelRef.current?.contains(element) &&
        !element.inert &&
        element.getAttribute("aria-hidden") !== "true" &&
        element.getClientRects().length > 0
    );
    const index = candidates.indexOf(triggerNode);
    const target = index < 0 ? triggerNode : candidates[index + (backward ? -1 : 1)] ?? triggerNode;
    target.focus({ preventScroll: true });
  }

  function requestClose(restoreTrigger = false) {
    restoreTriggerRef.current = restoreTrigger;
    // Closed mid-entrance (a quick second click): the exit leaves from the
    // frame on screen, not from the fully open panel.
    if (phase === "open") {
      framePendingRef.current = paintedFrameOf(panelRef.current);
      closedAtRef.current = performance.now();
    }
    setPhase((value) => (value === "open" ? "closing" : value));
  }

  /**
   * Item handlers' close: focus goes back to the trigger now, not after the
   * exit beat. An item that opens a dialog mounts it in this same commit, and
   * the dialog makes the page inert before a delayed restore could land — it
   * would remember the departing item as its opener and drop focus to <body>
   * on close.
   */
  function closeFromItem() {
    const active = document.activeElement;
    if (active === document.body || (active instanceof Node && panelRef.current?.contains(active))) {
      homeElement()?.focus({ preventScroll: true });
    }
    requestClose(false);
  }

  function requestOpen(edge: "first" | "last" = "first", focusSelector: string | null = null, fromKeyboard = false) {
    focusEdgeRef.current = edge;
    focusTargetRef.current = focusSelector;
    restoreTriggerRef.current = false;
    setInstant(fromKeyboard || performance.now() - closedAtRef.current < REOPEN_INSTANT_MS);
    // Re-opened mid-exit: remember the frame on screen, so the entrance
    // carries on from it instead of restarting from transparent.
    framePendingRef.current = paintedFrameOf(panelRef.current);
    setSheet(sheetMode());
    setPhase("open");
  }

  // On the layer stack while open: Back closes the menu (or panel) the way
  // Escape does, focus back on its trigger, instead of changing the view
  // behind it. A closing panel has already left the stack.
  useLayer(open, () => requestClose(true));

  // Only a bump after mount opens: a menu that (re)mounts while the counter
  // already stands at 3 was not asked to open — the view it lives in was.
  const seenOpenSignalRef = useRef(openSignal);
  const focusTargetRef = useRef<string | null>(null);
  useEffect(() => {
    if (openSignal === seenOpenSignalRef.current) return;
    seenOpenSignalRef.current = openSignal;
    if (openSignal) {
      setPointAnchor(openSignalAnchor ?? null);
      // Opened fresh at a point: note what holds focus before the panel
      // takes it (a second right-click on an open menu keeps the first).
      if (phase !== "open") {
        const active = document.activeElement;
        openerRef.current = openSignalAnchor && active instanceof HTMLElement && active !== document.body ? active : null;
      }
      // Already open (a second chip's edit half, or a second right-click):
      // move to its control or new anchor instead of re-entering.
      if (phase === "open") {
        if (openSignalFocus) focusSignalTarget(openSignalFocus);
      } else {
        requestOpen("first", openSignalFocus ?? null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one open per bump
  }, [openSignal]);

  /** Focus the signal's target, scrolling it into the panel's own view. */
  function focusSignalTarget(selector: string | null): boolean {
    const panel = panelRef.current;
    const target = selector && panel ? panel.querySelector<HTMLElement>(selector) : null;
    if (!panel || !target) return false;
    target.focus({ preventScroll: true });
    const panelRect = panel.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (rect.bottom > panelRect.bottom) panel.scrollTop += rect.bottom - panelRect.bottom + 8;
    else if (rect.top < panelRect.top) panel.scrollTop -= panelRect.top - rect.top + 8;
    return true;
  }

  // The class flip (open ↔ closing) swaps the panel's CSS animation; carry
  // the new one on from the frame that was painted. Before paint, so the
  // swapped-in animation's own first frame never shows.
  useLayoutEffect(() => {
    const from = framePendingRef.current;
    framePendingRef.current = null;
    if (phase !== "closed") continueFrom(panelRef.current, from, reducedMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per phase change
  }, [phase]);

  // The exit ends when the panel's own exit animation does (a dissolve
  // under reduced motion); a re-open in the meantime cancels the hand-over.
  useEffect(() => {
    if (phase !== "closing") return;
    return afterExit([panelRef.current], reducedMotion ? 0 : MENU_EXIT_MS, () => setPhase("closed"));
  }, [phase, reducedMotion]);

  useLayoutEffect(() => {
    if (!open) return;
    // Name the panel after its trigger. Triggers that spread `triggerProps`
    // already carry the id; older call sites get it assigned here.
    const triggerNode = triggerElement();
    if (!panelLabel && triggerNode && panelRef.current) {
      if (!triggerNode.id) triggerNode.id = triggerId;
      panelRef.current.setAttribute("aria-labelledby", triggerNode.id);
    }
    const focusTarget = focusTargetRef.current;
    focusTargetRef.current = null;
    if (focusSignalTarget(focusTarget)) return;
    if (kind === "panel") {
      panelRef.current?.querySelector<HTMLElement>(PAGE_FOCUSABLE)?.focus({ preventScroll: true });
      return;
    }
    const items = menuItems();
    const target = focusEdgeRef.current === "last" ? items.at(-1) : items[0];
    target?.focus({ preventScroll: true });
  }, [open, kind]);

  // Some action menus replace their focused destructive item with an inline
  // confirm/cancel branch. Removing that DOM node sends focus to <body>; put
  // it back on the first item in the new branch (and again when cancelling)
  // so the next Tab does not close the menu before confirmation is reachable.
  // A branch confirming something irreversible marks its Cancel with
  // data-menu-autofocus: a reflexive second Enter then backs out instead of
  // destroying. Panels get the same floor: a saved filter deleted from its
  // own row, or a control that turns disabled under focus, would otherwise
  // strand focus on <body> with the panel still open (its first usable
  // control takes it instead).
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const observer = new MutationObserver(() => {
      const active = document.activeElement;
      const stranded = !(active instanceof HTMLElement) || active === document.body || !active.isConnected || (panel.contains(active) && active.matches(":disabled"));
      if (!stranded) return;
      const preferred = panel.querySelector<HTMLElement>("[data-menu-autofocus]");
      const fallback = kind === "menu" ? menuItems()[0] : panel.querySelector<HTMLElement>(PAGE_FOCUSABLE);
      (preferred ?? fallback)?.focus({ preventScroll: true });
    });
    observer.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => observer.disconnect();
  }, [open, kind]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    function onPointerDown(event: PointerEvent) {
      // A sheet's scrim covers the page and closes it itself (MenuSheet).
      if (sheet) return;
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      requestClose(false);
    }
    // The pointer moves focus with it, so the row under the mouse and the
    // keyboard's row are always the same one — one highlight, not two.
    function onPointerMove(event: PointerEvent) {
      if (kind === "panel" || event.pointerType === "touch") return;
      const item = event.target instanceof Element ? event.target.closest<HTMLElement>("[role='menuitem'], [role='menuitemradio'], [role='menuitemcheckbox']") : null;
      if (!item || item === document.activeElement || !menuItems().includes(item)) return;
      item.focus({ preventScroll: true });
    }
    /** First-letter type-ahead: the next row whose label starts with what was typed. */
    function typeahead(event: KeyboardEvent, items: HTMLElement[], activeIndex: number): HTMLElement | undefined {
      if (event.key.length !== 1 || event.key === " " || event.ctrlKey || event.metaKey || event.altKey || isTextEntry(event.target)) return undefined;
      const state = typeaheadRef.current;
      window.clearTimeout(state.timer);
      state.text += event.key.toLocaleLowerCase();
      state.timer = window.setTimeout(() => {
        state.text = "";
      }, TYPEAHEAD_RESET_MS);
      // One letter pressed again cycles through the rows it starts; a longer
      // run keeps matching from the current row.
      const repeated = [...state.text].every((char) => char === state.text[0]);
      const query = repeated ? state.text[0] : state.text;
      const start = repeated ? activeIndex + 1 : Math.max(0, activeIndex);
      for (let step = 0; step < items.length; step += 1) {
        const item = items[(start + step) % items.length];
        if (itemLabel(item).startsWith(query)) return item;
      }
      return undefined;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Only an Escape pressed in the menu (or with nothing focused, as a
        // click on the panel's own text leaves it) is the menu's: one
        // pressed in the composer or the search box is theirs.
        const target = event.target as Node;
        if (target !== document.body && !rootRef.current?.contains(target) && !panelRef.current?.contains(target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        requestClose(true);
        return;
      }
      // Panels keep native keyboarding: Tab walks the controls in order and
      // arrows stay with whatever is focused (date-input segments need them).
      if (kind === "panel") return;
      if (event.key === "Tab") {
        event.preventDefault();
        requestClose(false);
        focusAfterTrigger(event.shiftKey);
        return;
      }
      const items = menuItems();
      if (items.length === 0) return;
      const activeIndex = items.indexOf(document.activeElement as HTMLElement);
      let target: HTMLElement | undefined;
      if (event.key === "ArrowDown") target = activeIndex < 0 ? items[0] : items[(activeIndex + 1) % items.length];
      else if (event.key === "ArrowUp") target = activeIndex < 0 ? items.at(-1) : items[(activeIndex - 1 + items.length) % items.length];
      else if (event.key === "Home") target = items[0];
      else if (event.key === "End") target = items.at(-1);
      else target = typeahead(event, items, activeIndex);
      if (target) {
        event.preventDefault();
        target.focus();
      }
    }
    // A panel keeps native Tab, so focus can walk out of it: once it lands
    // outside, the panel has been left — it closes where focus went, without
    // pulling it back to the trigger. (No relatedTarget: focus went nowhere,
    // or the window lost it; the panel stays.)
    function onFocusOut(event: FocusEvent) {
      const next = event.relatedTarget;
      if (!(next instanceof Node) || rootRef.current?.contains(next) || panelRef.current?.contains(next)) return;
      requestClose(false);
    }
    const root = rootRef.current;
    window.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey, true);
    panel?.addEventListener("pointermove", onPointerMove);
    if (kind === "panel") {
      root?.addEventListener("focusout", onFocusOut);
      // A portaled panel sits outside the root, so it reports on its own.
      if (panel && !root?.contains(panel)) panel.addEventListener("focusout", onFocusOut);
    }
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey, true);
      panel?.removeEventListener("pointermove", onPointerMove);
      root?.removeEventListener("focusout", onFocusOut);
      panel?.removeEventListener("focusout", onFocusOut);
      window.clearTimeout(typeaheadRef.current.timer);
      typeaheadRef.current.text = "";
    };
  }, [open, kind, sheet]);

  // Portal mode (explicit `portal` or a context-menu `pointAnchor`): measure,
  // then place before paint so the panel never flashes at a wrong position.
  useLayoutEffect(() => {
    if (!open || !portaled) return;
    const anchor = rootRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const panelWidth = panel.offsetWidth;
    const panelHeight = panel.offsetHeight;
    if (pointAnchor) {
      const band = !anchor.closest(".topbar, .overlay, .sidebar") ? document.querySelector(".topbar") : null;
      const ceiling = band ? Math.max(0, band.getBoundingClientRect().bottom) : 0;
      const minTop = ceiling + 8;
      const maxBottom = window.innerHeight - 8;
      const spaceBelow = maxBottom - pointAnchor.y;
      const spaceAbove = pointAnchor.y - minTop;
      const room = maxBottom - minTop;
      const up = pointAnchor.y + panelHeight > maxBottom && spaceAbove > spaceBelow && panelHeight <= room;
      const top = up ? undefined : Math.max(minTop, Math.min(pointAnchor.y, maxBottom - panelHeight));
      const bottom = up ? window.innerHeight - Math.min(maxBottom, Math.max(minTop + panelHeight, pointAnchor.y)) : undefined;
      setFit(panelHeight > room ? { maxHeight: fitRoom(room) } : null);
      const flipLeft = pointAnchor.x + panelWidth > window.innerWidth - 8 && pointAnchor.x - panelWidth >= 8;
      const rawLeft = flipLeft ? pointAnchor.x - panelWidth : pointAnchor.x;
      setPos({
        top,
        bottom,
        left: Math.max(8, Math.min(rawLeft, window.innerWidth - 8 - panelWidth)),
        up,
        originX: flipLeft ? "right" : "left"
      });
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const below = window.innerHeight - 8 - (rect.bottom + 6);
    const above = rect.top - 6 - 8;
    const up = panelHeight > below && panelHeight <= above;
    // Fits neither side: down, lifted over the trigger as far as it needs.
    const height = Math.min(panelHeight, window.innerHeight - 16);
    const top = up ? undefined : panelHeight > below ? Math.max(8, window.innerHeight - 8 - height) : rect.bottom + 6;
    setFit(height < panelHeight ? { maxHeight: fitRoom(height) } : null);
    const rawLeft = align === "right" ? rect.right - panelWidth : rect.left;
    setPos({
      top,
      bottom: up ? window.innerHeight - rect.top + 6 : undefined,
      left: Math.min(Math.max(rawLeft, 8), window.innerWidth - 8 - panelWidth),
      up,
      originX: align === "right" ? "right" : "left"
    });
  }, [open, portaled, align, pointAnchor]);

  // In-flow mode: same before-paint measurement, but the answer is only a
  // direction. The panel stays inside .menu-root (so scrolling keeps it open
  // and glued to its card); near the bottom edge it opens upward instead of
  // hanging its last items — often Delete — below the fold. The room above
  // ends at the sticky topbar's bottom edge, not the viewport's top: a card
  // menu sits under the band (app.css, .memo-slot's lift), so an upward panel
  // measured to the viewport top would open behind it.
  useLayoutEffect(() => {
    if (!open || portaled || sheet) return;
    const anchor = rootRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const rect = anchor.getBoundingClientRect();
    const panelHeight = panel.offsetHeight;
    const viewportHeight = window.innerHeight;
    // Only for menus in the page under the band (a card's, the composer's):
    // the band's own menus and anything in an overlay stand above it.
    const band = anchor.closest(".main-column") && !anchor.closest(".topbar, .overlay") ? document.querySelector(".topbar") : null;
    const ceiling = band ? Math.max(0, band.getBoundingClientRect().bottom) : 0;
    const spaceBelow = viewportHeight - 8 - (rect.bottom + 6);
    const spaceAbove = rect.top - 6 - 8 - ceiling;
    const up = panelHeight > spaceBelow && panelHeight <= spaceAbove;
    setFlipUp(up);
    if (up || panelHeight <= spaceBelow) {
      setFit(null);
      return;
    }
    // Fits neither side: opens down, lifted over its own trigger far enough
    // to end at the viewport's bottom, and never above the band.
    const height = Math.min(panelHeight, viewportHeight - 8 - (ceiling + 8));
    const panelTop = Math.max(ceiling + 8, viewportHeight - 8 - height);
    setFit({ top: Math.round(panelTop - rect.top), maxHeight: height < panelHeight ? fitRoom(height) : null });
  }, [open, portaled, sheet]);

  // Turned sideways (or a window widened) past the width sheets are for: the
  // presentation no longer fits the screen, so the menu lets go of it.
  useEffect(() => {
    if (!open || !sheet) return;
    const phone = window.matchMedia(SHEET_QUERY);
    const close = () => requestClose(false);
    phone.addEventListener("change", close);
    return () => phone.removeEventListener("change", close);
  }, [open, sheet]);

  useEffect(() => {
    if (!open || !portaled) return;
    const close = () => requestClose(false);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [open, portaled]);

  useEffect(() => {
    if (phase !== "closed") return;
    setPos(null);
    setPointAnchor(null);
    setFlipUp(false);
    setFit(null);
    if (restoreTriggerRef.current) homeElement()?.focus({ preventScroll: true });
    restoreTriggerRef.current = false;
    openerRef.current = null;
  }, [phase]);

  // right: "auto" neutralises the class-based `.align-right { right: 0 }` —
  // combined with the inline fixed `left` it would otherwise double-constrain
  // the panel and stretch it to a viewport-spanning width.
  const fitStyle: CSSProperties | undefined = fit
    ? {
        ...(fit.top !== undefined ? { top: fit.top } : null),
        ...(fit.maxHeight !== null ? { maxHeight: fit.maxHeight, overflowY: "auto", overscrollBehavior: "contain" } : null)
      }
    : undefined;
  const panelStyle: CSSProperties | undefined = portaled
    ? pos
      ? {
          position: "fixed",
          top: pos.up ? "auto" : pos.top,
          bottom: pos.up ? pos.bottom : "auto",
          left: pos.left,
          right: "auto",
          transformOrigin: `${pos.up ? "bottom" : "top"} ${pos.originX}`,
          ...fitStyle
        }
      : { position: "fixed", top: -9999, left: -9999, right: "auto", visibility: "hidden" }
    : fitStyle;

  const panel =
    phase !== "closed" ? (
      <div
        ref={panelRef}
        id={panelId}
        className={`action-menu align-${align}${sheet ? " is-sheet" : ""}${portaled ? " is-portal" : ""}${flipUp ? " is-up" : ""}${instant ? " is-instant" : ""}${phase === "closing" ? " is-closing" : ""}${panelClassName ? ` ${panelClassName}` : ""}`}
        style={panelStyle}
        role={kind === "panel" ? "dialog" : "menu"}
        aria-label={panelLabel}
        aria-orientation={kind === "panel" ? undefined : "vertical"}
      >
        {children(closeFromItem)}
      </div>
    ) : null;

  return (
    <div ref={rootRef} className={`menu-root${open ? " is-open" : ""}${className ? ` ${className}` : ""}`}>
      <div
        className="menu-trigger-slot"
        // A click with no presses behind it (detail 0) is Enter or Space.
        onClick={(event) => {
          if (open) {
            requestClose(true);
            return;
          }
          setPointAnchor(null);
          openerRef.current = null;
          requestOpen("first", null, event.detail === 0);
        }}
        onKeyDown={(event) => {
          if (kind === "panel" || open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          setPointAnchor(null);
          openerRef.current = null;
          requestOpen(event.key === "ArrowUp" ? "last" : "first", null, true);
        }}
      >
        {trigger(open, {
          id: triggerId,
          "aria-haspopup": kind === "panel" ? "dialog" : "menu",
          "aria-expanded": open,
          "aria-controls": phase !== "closed" ? panelId : undefined
        })}
      </div>
      {!panel ? null : sheet ? (
        createPortal(
          <MenuSheet closing={phase === "closing"} onDismiss={() => requestClose(true)}>
            {panel}
          </MenuSheet>,
          document.body
        )
      ) : portaled ? (
        createPortal(panel, document.body)
      ) : (
        panel
      )}
    </div>
  );
}
