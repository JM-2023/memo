import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createFeedMotion, type FeedIntent } from "../lib/feedMotion";
import type { PurgedMemo } from "../lib/syncState";
import type { Memo, TagMeta } from "../lib/types";

interface FeedMotionDeps {
  applySyncChanges: (changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => void;
}

/**
 * The feed's motion: a change to the memos goes through here so the cards move
 * instead of jumping.
 */
export function useFeedMotion({ applySyncChanges }: FeedMotionDeps) {

  /**
   * The feed's motion layer (lib/feedMotion.ts). Every action that changes
   * the list names its verb here — a lens, a pin, a trash: the layer
   * measures the painted feed, the change commits at once, and the cards
   * move from where the reader saw them — glides for the cards that shift,
   * the verb's own exit for the ones that leave. A send runs here too, inside
   * the view transition that carries its text into the card (landCreated).
   */
  const feedGhostsRef = useRef<HTMLDivElement | null>(null);
  const [feedMotion] = useState(() =>
    createFeedMotion({ feed: () => feedGhostsRef.current?.parentElement ?? null, ghosts: () => feedGhostsRef.current })
  );
  useEffect(() => () => feedMotion.settle(), [feedMotion]);
  // The ghost layer is always the feed's last child: mounting it is the
  // feed's, and the motion layer starts watching for arrivals there.
  const attachFeedGhosts = useCallback(
    (node: HTMLDivElement | null) => {
      feedGhostsRef.current = node;
      feedMotion.observe(node?.parentElement ?? null);
    },
    [feedMotion]
  );
  const moveFeed = useCallback(
    (intent: FeedIntent, ids: Iterable<string>, apply: () => void) => feedMotion.run(intent, ids, () => flushSync(apply)),
    [feedMotion]
  );

  /**
   * Another tab's or device's changes. Until now they landed as a cut: a memo
   * sent from the phone rose in while every card below it jumped, one
   * trashed elsewhere vanished and its gap snapped shut. They ride the same
   * layer — and above the screen they keep the reader's place instead.
   * Sync calls this from its own async work, never mid-render, so the
   * synchronous commit is safe.
   */
  const applyRemoteChanges = useCallback(
    (changed: readonly Memo[], purged: readonly PurgedMemo[], tags: readonly TagMeta[], cursor?: number) => {
      const ids = [...changed.map((memo) => memo.id), ...purged.map((memo) => memo.id)];
      moveFeed("remote", ids, () => applySyncChanges(changed, purged, tags, cursor));
    },
    [applySyncChanges, moveFeed]
  );

  return { applyRemoteChanges, feedMotion, moveFeed, attachFeedGhosts };
}

export type FeedMotion = ReturnType<typeof useFeedMotion>;
