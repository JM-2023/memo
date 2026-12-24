import { useCallback, useLayoutEffect, useRef } from "react";
import type { Navigation } from "./useNavigation";

interface FocusFloorDeps {
  nav: Navigation;
}

/**
 * Where focus goes when the control under the press is gone.
 */
export function useFocusFloor({ nav }: FocusFloorDeps) {
  const { navLens } = nav;

  // The same floor for the controls a lens change removes from under the
  // press: ⌂, an ancestor crumb (it becomes the pill), a chip's ×, the
  // Trash/Review ⌂, the empty feed's way out. Armed on the press with what
  // has focus; once the new lens commits, a focus left on <body> lands on
  // the chip now in the removed one's slot (so × after × clears the trail
  // in turn), else on the location pill. Expires so a press that changed
  // nothing can't steer a later, unrelated lens change.
  const focusFloorRef = useRef<{ from: Element; chip: number; at: number } | null>(null);
  const armFocusFloor = useCallback(() => {
    const from = document.activeElement;
    if (!from || from === document.body) return;
    const chips = [...document.querySelectorAll(".topbar .filter-chip")];
    focusFloorRef.current = { from, chip: chips.findIndex((chip) => chip.contains(from)), at: performance.now() };
  }, []);
  useLayoutEffect(() => {
    const floor = focusFloorRef.current;
    focusFloorRef.current = null;
    if (!floor || floor.from.isConnected || performance.now() - floor.at > 1500) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const chips = [...document.querySelectorAll<HTMLElement>(".topbar .filter-chip")];
    const chip = floor.chip >= 0 && chips.length > 0 ? chips[Math.min(floor.chip, chips.length - 1)] : null;
    const target = chip
      ? chip.matches("button")
        ? chip
        : chip.querySelector<HTMLElement>("button.filter-chip-x")
      : document.querySelector<HTMLElement>(".topbar .loc-trigger");
    target?.focus({ preventScroll: true });
  }, [navLens]);

  return { armFocusFloor };
}
