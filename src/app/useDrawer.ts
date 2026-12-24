import { useEffect, useMemo, useRef, useState } from "react";
import { useDrawerEdgeSwipe } from "../hooks/useDrawerEdgeSwipe";
import { useDrawerSwipe } from "../hooks/useDrawerSwipe";
import { useModalA11y } from "../hooks/useModalA11y";
import { EXIT_MS, T_FAST } from "../lib/motion";
import type { Session } from "./useSession";

interface DrawerDeps {
  session: Session;
}

/**
 * The sidebar as a drawer on narrow screens: opened by its button or an edge
 * swipe, closed by a pull, the backdrop, Esc or Back.
 */
export function useDrawer({ session }: DrawerDeps) {
  const { phase } = session;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerClosing, setDrawerClosing] = useState(false);

  const drawerCloseTimerRef = useRef(0);
  const drawerCallbackFrameRef = useRef(0);
  const drawerAfterCloseRef = useRef<Array<() => void>>([]);
  const drawerBackdropRef = useRef<HTMLDivElement>(null);

  // Opening the drawer lands on where the reader is — the marked nav row,
  // the tag in force, the heatmap day — not on the account menu at its top.
  // Read when the drawer opens (a getter), so it is the row of that moment.
  const drawerPlaceRef = useMemo(
    () => ({
      get current(): HTMLElement | null {
        const drawer = document.getElementById("app-sidebar");
        const place =
          drawer?.querySelector<HTMLElement>(".sidebar-nav [aria-current='page'], .tag-label[aria-pressed='true']") ??
          drawer?.querySelector<HTMLElement>(".heat-cell[aria-pressed='true']") ??
          drawer?.querySelector<HTMLElement>(".sidebar-nav .nav-item") ??
          null;
        place?.scrollIntoView?.({ block: "nearest" });
        return place;
      }
    }),
    []
  );
  const drawerRef = useModalA11y<HTMLElement>({
    enabled: drawerOpen,
    onEscape: () => closeDrawer(),
    initialFocusRef: drawerPlaceRef,
    allowOutsideSelector: "[role='menu']",
    isolateExemptSelector: ".drawer-backdrop"
  });

  function closeDrawer(afterClose?: () => void) {
    if (!drawerOpen) {
      afterClose?.();
      return;
    }
    if (afterClose) drawerAfterCloseRef.current.push(afterClose);
    if (drawerClosing) return;
    setDrawerClosing(true);
    window.clearTimeout(drawerCloseTimerRef.current);
    // Under reduced motion the drawer fades out on --t-fast instead of
    // sliding on --t-exit (app.css); either way it is gone when this fires.
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? T_FAST : EXIT_MS;
    drawerCloseTimerRef.current = window.setTimeout(finishDrawerClose, delay);
  }

  /** The drawer's last beat: gone, and whatever waited for it runs. */
  function finishDrawerClose() {
    window.clearTimeout(drawerCloseTimerRef.current);
    setDrawerOpen(false);
    setDrawerClosing(false);
    if (drawerAfterCloseRef.current.length > 0) {
      window.cancelAnimationFrame(drawerCallbackFrameRef.current);
      drawerCallbackFrameRef.current = window.requestAnimationFrame(() => {
        const callbacks = drawerAfterCloseRef.current.splice(0);
        for (const callback of callbacks) callback();
      });
    }
  }

  // The drawer exists only below 900px. Widened past it (an iPad turned to
  // landscape), the sidebar is back in the layout and the drawer has nothing
  // left to cover — it goes at once, taking its modal lock, inert page and
  // focus trap with it, instead of trapping Tab behind a hidden toggle.
  useEffect(() => {
    if (!drawerOpen || typeof window.matchMedia !== "function") return;
    const narrow = window.matchMedia("(max-width: 900px)");
    const onChange = () => {
      if (!narrow.matches) finishDrawerClose();
    };
    narrow.addEventListener?.("change", onChange);
    return () => narrow.removeEventListener?.("change", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finishDrawerClose only touches setters and refs
  }, [drawerOpen]);

  // A leftward swipe on the open drawer closes it (touch only); installed to
  // the home screen, a swipe in from the left edge opens it.
  useDrawerSwipe(drawerRef, drawerBackdropRef, drawerOpen, () => closeDrawer());
  useDrawerEdgeSwipe(drawerRef, drawerBackdropRef, drawerOpen, phase === "ready", () => setDrawerOpen(true));

  useEffect(
    () => () => {
      window.clearTimeout(drawerCloseTimerRef.current);
      window.cancelAnimationFrame(drawerCallbackFrameRef.current);
      drawerAfterCloseRef.current = [];
    },
    []
  );

  return {
    drawerCloseTimerRef, drawerCallbackFrameRef, drawerAfterCloseRef, setDrawerOpen, setDrawerClosing, drawerOpen, closeDrawer,
    drawerClosing, drawerRef, drawerBackdropRef
  };
}

export type Drawer = ReturnType<typeof useDrawer>;
