import { useSyncExternalStore } from "react";
import { dateKey } from "../lib/dates";

const today = () => dateKey(new Date());

/** Midnight by the timer, and by the page coming back: a sleeping laptop's timers wake late. */
function onNewDay(changed: () => void): () => void {
  let timer = 0;
  const arm = () => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(() => {
      changed();
      arm();
    }, midnight.getTime() - now.getTime() + 50);
  };
  arm();
  document.addEventListener("visibilitychange", changed);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", changed);
  };
}

/**
 * Today's day key, kept current. A `new Date()` in a component is read once
 * and remembered: React Compiler takes a render for a function of its props.
 */
export function useToday(): string {
  return useSyncExternalStore(onNewDay, today);
}
