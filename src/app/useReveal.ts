import { useCallback, useEffect, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import type { OutboxQueue } from "../lib/outboxQueue";
import { EMPTY_FILTERS, memoMatchesFilters, memoMatchesQuery } from "../lib/search";
import { dayKeyOf } from "../lib/stats";
import { memoMatchesStatsDrilldown } from "../lib/statsDrilldown";
import { tagMatches, tagsOf } from "../lib/tags";
import { scrollRevealedSlot } from "./feedFocus";
import { FEED_PAGE } from "./model";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Lens } from "./useLens";
import type { Navigation } from "./useNavigation";
import type { SelectionState } from "./useSelectionState";

interface RevealDeps {
  notebook: Notebook;
  lens: Lens;
  selection: SelectionState;
  dialogs: Dialogs;
  feed: Feed;
  nav: Navigation;
  sendQueue: OutboxQueue;
}

/**
 * Bringing one memo into view, whatever the feed was showing.
 */
export function useReveal({ notebook, lens, selection, dialogs, feed, nav, sendQueue }: RevealDeps) {
  const { syncStateRef } = notebook;
  const { setActiveDay, setActiveTag, setFilters, setStatsDrilldown, setTrashComposition, setTrashQuery, setView, trashComposingRef } = lens;
  const { setSelectMode, setSelected } = selection;
  const { setConfirmBatchDelete } = dialogs;
  const { feedMemos, feedWindowKey, lensRef, renderCap, renderedFeedMemos, setRenderWindow } = feed;
  const { changeFeed, holdForOpenEdit, swapQuery } = nav;

  /**
   * Lifts just the lenses that hide one memo (a just-created one, from its
   * toast), then brings its card into view and moves focus to it once the
   * feed has re-rendered. `missed` runs when no card ends up with focus (the
   * memo is gone, or lands past the rendered window), so the caller can put
   * focus back rather than leave it on <body>.
   *
   * `deep` is for a memo picked from anywhere in the notebook (the Storage
   * view's images): one in Trash is shown there, and one past the rendered
   * window widens it to reach the card, as a restored place deep in the
   * feed does, with the longer wait that rendering takes.
   */
  const revealIdRef = useRef<string | null>(null);
  const revealDeepRef = useRef(false);
  const revealMissRef = useRef<(() => void) | null>(null);
  const revealScrollStopRef = useRef<(() => void) | null>(null);
  const [revealTick, setRevealTick] = useState(0);
  useEffect(() => () => revealScrollStopRef.current?.(), []);
  const revealMemo = useCallback(
    (id: string, missed?: () => void, deep = false) => {
      // (Or a send the server does not have yet.)
      const memo = syncStateRef.current.memos.get(id) ?? sendQueue.get(id)?.memo;
      const trashed = Boolean(memo?.deletedAt);
      if (!memo || (trashed && !deep)) {
        missed?.();
        return;
      }
      const lens = lensRef.current;
      // Trash unmounts an open editor, so it waits for it as its nav item does.
      if (trashed && lens.view !== "trash" && holdForOpenEdit("open Trash", "打开回收站")) {
        missed?.();
        return;
      }
      revealIdRef.current = id;
      revealDeepRef.current = deep;
      revealMissRef.current = missed ?? null;
      setRevealTick((value) => value + 1);
      // Past the rendered window (an oldest-first feed) there is no card to
      // bring in; don't leave a jump armed for whenever paging reaches it.
      window.setTimeout(
        () => {
          if (revealIdRef.current !== id) return;
          revealIdRef.current = null;
          const miss = revealMissRef.current;
          revealMissRef.current = null;
          miss?.();
        },
        deep ? 3000 : 1000
      );
      changeFeed(() => {
        if (trashed) {
          // Trash's own search could hide it; the feed's lenses don't apply there.
          setTrashQuery("");
          setTrashComposition(null);
          trashComposingRef.current = false;
          if (lens.view !== "trash") {
            setStatsDrilldown(null);
            setSelectMode(false);
            setSelected(new Set());
            setConfirmBatchDelete(false);
            setView("trash");
          }
          return;
        }
        if (!memoMatchesQuery(memo, lens.parsedQuery)) swapQuery("");
        const tag = lens.activeTag;
        if (tag && !tagsOf(memo).some((path) => tagMatches(path, tag))) setActiveTag(null);
        if (lens.activeDay && dayKeyOf(memo) !== lens.activeDay) setActiveDay(null);
        if (lens.statsDrilldown && !memoMatchesStatsDrilldown(memo, lens.statsDrilldown)) setStatsDrilldown(null);
        if (!memoMatchesFilters(memo, lens.filters)) setFilters(EMPTY_FILTERS);
        if (lens.view !== "memos") {
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
          setView("memos");
        }
      });
    },
    [changeFeed, sendQueue, swapQuery, holdForOpenEdit]
  );
  const revealWindowRef = useLatest({ feedMemos, renderCap, feedWindowKey });
  useEffect(() => {
    const id = revealIdRef.current;
    if (!id) return;
    if (!renderedFeedMemos.some((memo) => memo.id === id)) {
      if (!revealDeepRef.current) return;
      // A deep pick past the window: render up to its page, then come back here.
      const { feedMemos: list, renderCap: cap, feedWindowKey: key } = revealWindowRef.current;
      const index = list.findIndex((memo) => memo.id === id);
      if (index >= cap) setRenderWindow({ key, cap: (Math.floor(index / FEED_PAGE) + 1) * FEED_PAGE });
      return;
    }
    // A frame later: the swap's own rewind to the top lands first. The card
    // glides to the centre of the viewport through a controlled re-aiming
    // scroll (surviving scroll anchoring and content-visibility layout
    // settling), takes focus with preventScroll so focusing never fights the
    // glide, and lights its ring once so the eye lands right on it.
    const frame = window.requestAnimationFrame(() => {
      if (revealIdRef.current !== id) return;
      revealIdRef.current = null;
      const miss = revealMissRef.current;
      revealMissRef.current = null;
      const slot = Array.from(document.querySelectorAll<HTMLElement>(".memo-slot[data-vt]")).find((node) => node.dataset.vt === `memo-${id}`);
      if (!slot) {
        miss?.();
        return;
      }
      revealScrollStopRef.current?.();
      revealScrollStopRef.current = scrollRevealedSlot(slot);
      const card = slot.querySelector<HTMLElement>(".memo-card");
      if (card) {
        if (!card.hasAttribute("tabindex")) {
          card.setAttribute("tabindex", "-1");
          card.addEventListener("blur", () => card.removeAttribute("tabindex"), { once: true });
        }
        card.focus({ preventScroll: true });
      }
      if (!card || document.activeElement !== card) miss?.();
      slot.dataset.reveal = "";
      window.setTimeout(() => delete slot.dataset.reveal, 1200);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [renderedFeedMemos, revealTick]);

  return { revealMemo };
}
