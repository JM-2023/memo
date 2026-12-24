import { useState } from "react";
import { useLatest } from "./useLatest";

/**
 * A set of event handlers whose identities never change, each call reaching
 * the latest render's closure. For handing App's handlers to memoized
 * children: a feed of cards re-renders for its data, not because a closure
 * was made anew. (Not for effects — useEffectEvent is theirs.) The keys are
 * the first render's.
 */
export function useStableHandlers<T extends { [K in keyof T]: (...args: never[]) => unknown }>(handlers: T): T {
  const latest = useLatest(handlers);
  const [stable] = useState(() => {
    const out: Partial<T> = {};
    for (const key of Object.keys(handlers) as (keyof T)[]) {
      out[key] = ((...args: never[]) => latest.current[key](...args)) as T[keyof T];
    }
    return out as T;
  });
  return stable;
}
