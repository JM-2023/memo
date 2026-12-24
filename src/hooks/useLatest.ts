import { useInsertionEffect, useRef, type RefObject } from "react";

/**
 * A ref that always holds the committed render's value, for callbacks that
 * outlive the render they were made in (a listener, a timer, a promise).
 * Written as the render commits — before any layout effect, in this component
 * or its children, can read it — never while rendering: React may throw a
 * render away, and React Compiler skips a component that writes refs in one.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useInsertionEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * The same, into a ref made earlier in the render: for a callback that has to
 * exist before the value it will reach for (two parts that call each other).
 */
export function useLatestInto<T>(ref: RefObject<T>, value: T): void {
  useInsertionEffect(() => {
    ref.current = value;
  });
}
