import { useCallback, useLayoutEffect, useMemo } from "react";
import { flushSync } from "react-dom";
import { useLatest, useLatestInto } from "../hooks/useLatest";
import { captureFeedPlace, isRootLens, lensesEqual, type NavLens, type NavPlace, restoreFeedPlace } from "../lib/navHistory";
import { EMPTY_FILTERS, hasActiveFilters } from "../lib/search";
import { FEED_PAGE } from "./model";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Drawer } from "./useDrawer";
import type { Feed } from "./useFeed";
import type { FeedMotion } from "./useFeedMotion";
import type { Lens } from "./useLens";
import type { MemoEditing } from "./useMemoEditing";
import type { SearchScope } from "./useSearchScope";
import type { SelectionState } from "./useSelectionState";
import type { SemanticState } from "./useSemanticState";
import { useI18n } from "../lib/i18n";

interface NavigationDeps {
  lens: Lens;
  editing: MemoEditing;
  selection: SelectionState;
  dialogs: Dialogs;
  drawer: Drawer;
  notebook: Notebook;
  motion: FeedMotion;
  scope: SearchScope;
  semantics: SemanticState;
  feed: Feed;
}

/**
 * Moving the feed from one place to another. Each change carries its own motion,
 * its own history entry, and the reader's offset.
 */
export function useNavigation({ lens, editing, selection, dialogs, drawer, notebook, motion, scope, semantics, feed }: NavigationDeps) {
  const { tr } = useI18n();
  const {
    activeDay, activeTag, currentNavIdRef, filters, navIntentRef, navStoreRef, pendingPlaceRef, placeTick, query, rootPlaceRef,
    searchComposingRef, setActiveDay, setActiveTag, setFilters, setPlaceTick, setQuery, setSearchComposition, setStatsDrilldown, setView,
    statsDrilldown, view
  } = lens;
  const { editingId } = editing;
  const { setSelectMode, setSelected } = selection;
  const { setConfirmBatchDelete } = dialogs;
  const { drawerOpen } = drawer;
  const { showToast } = notebook;
  const { feedMotion } = motion;
  const { queryLeapRef } = scope;
  const { publishSemanticRef } = semantics;
  const { feedWindowKey, hasMoreFeed, renderCap, setRenderWindow } = feed;

  /**
   * A new list for the feed, moved by the feed's motion layer: shared cards
   * glide to their new places, departures sink, arrivals rise. A cut while
   * the phone drawer is open (its own closing slide is the motion).
   *
   * `rewind` separates the two kinds of reorder. A new result list (a filter,
   * a tag, the sort key) starts over: back to page one, back to the top —
   * the scroll reset is part of the change, so the cards move from where
   * the reader saw them to where they will. A re-ranking of the list the
   * reader is already in (semantic scores landing) keeps both their page and
   * their place — collapsing the window under them would drop them somewhere
   * else entirely.
   */
  const swapFeed = useCallback(
    (apply: () => void, { rewind, morph = true }: { rewind: boolean; morph?: boolean }) => {
      feedMotion.run(
        "lens",
        [],
        () => {
          try {
            flushSync(() => {
              if (rewind) setRenderWindow((current) => ({ ...current, cap: FEED_PAGE }));
              apply();
            });
          } finally {
            // The swap's lens change has been recorded (or there was none).
            navIntentRef.current = "replace";
          }
          if (rewind) window.scrollTo(0, 0);
        },
        // `morph: false` is a swap the browser already animated (a Back swipe
        // with its own slide): moving the feed on top would show it twice.
        { motion: drawerOpen || !morph ? "none" : "auto" }
      );
    },
    [drawerOpen, feedMotion]
  );

  const navLens = useMemo<NavLens>(
    () => ({ view, tag: activeTag, day: activeDay, drilldown: statsDrilldown, filters, query }),
    [view, activeTag, activeDay, statsDrilldown, filters, query]
  );
  const navLensRef = useLatest(navLens);

  /** Measure the reading place before the feed changes under the reader. */
  const noteLeavingPlace = useCallback(() => {
    const place = captureFeedPlace(FEED_PAGE);
    const id = currentNavIdRef.current;
    if (id) navStoreRef.current?.setPlace(id, place);
    if (isRootLens(navLensRef.current)) rootPlaceRef.current = place;
  }, []);

  /**
   * A lens the reader has been in before (Back/Forward, the ⌂ pill): the
   * same morph, but landing on the card they left rather than the top. The
   * restore itself runs in the layout effect below, once the list exists.
   */
  const returnToFeed = useCallback(
    (apply: () => void, place: NavPlace | null, intent: "push" | "replace", morph = true) => {
      swapFeed(
        () => {
          navIntentRef.current = intent;
          pendingPlaceRef.current = place;
          apply();
          setPlaceTick((tick) => tick + 1);
        },
        { rewind: place === null, morph }
      );
    },
    [swapFeed]
  );

  /**
   * The reading place a move to `target` should land on, if it is a lens
   * the reader has just left: All memos (where ⌂ goes back to), or the entry
   * under this one in Back — the tag a search was typed in, the list a chip
   * narrowed. Any other lens is a new list, and starts at the top.
   */
  const returnPlaceFor = useCallback((target: NavLens): NavPlace | null => {
    if (lensesEqual(target, navLensRef.current)) return null;
    if (isRootLens(target)) return rootPlaceRef.current;
    const id = currentNavIdRef.current;
    const below = id ? navStoreRef.current?.below(id) : null;
    return below && lensesEqual(below.lens, target) ? below.place : null;
  }, []);

  /**
   * A discrete lens change: a new result list, and a new Back step. The
   * one path every control takes — tag rows, heatmap days, chips and their
   * ×, crumbs, the search's × and Esc, presets, Trash, Daily review — so they
   * all behave alike. `to` names the lens the change leads to (from the one
   * on screen); one the reader has just left lands back on the card they
   * left it at, the way Back and ⌂ do, instead of rewinding to the top.
   */
  const changeFeed = useCallback(
    (apply: () => void, to?: (lens: NavLens) => NavLens) => {
      noteLeavingPlace();
      const place = to ? returnPlaceFor(to(navLensRef.current)) : null;
      if (place) {
        returnToFeed(apply, place, "push");
        return;
      }
      swapFeed(() => {
        navIntentRef.current = "push";
        apply();
      }, { rewind: true });
    },
    [swapFeed, noteLeavingPlace, returnPlaceFor, returnToFeed]
  );

  // Declared after the query-scroll effect above so a restored place wins
  // over its scroll-to-top. A place deep in the feed first widens the render
  // window (a synchronous re-render, still before paint) so its card exists.
  useLayoutEffect(() => {
    const place = pendingPlaceRef.current;
    if (!place) return;
    if (renderCap < place.cap && hasMoreFeed) {
      setRenderWindow({ key: feedWindowKey, cap: place.cap });
      return;
    }
    pendingPlaceRef.current = null;
    restoreFeedPlace(place);
  }, [placeTick, feedWindowKey, renderCap, hasMoreFeed]);

  // The wiring promised above the useSemanticSearch call.
  useLatestInto(publishSemanticRef, (commit) => swapFeed(commit, { rewind: false }));

  /** Search text set by a control: lands with the swap that animates it. */
  const swapQuery = useCallback((next: string) => {
    queryLeapRef.current = next.trim().toLowerCase();
    searchComposingRef.current = false;
    setSearchComposition(null);
    setQuery(next);
  }, []);
  /** Search text set by the keyboard: stays on the deferred path. */
  const typeQuery = useCallback(
    (next: string) => {
      queryLeapRef.current = null;
      setSearchComposition(null);
      // The keystroke that starts a search leaves the lens it was typed in:
      // one Back step per search (Back clears it again), and the place left
      // behind (All memos' too, for ⌂) is measured now. Later keystrokes
      // edit that entry in place.
      const current = navLensRef.current;
      if (next.trim() !== "" && current.query.trim() === "") {
        noteLeavingPlace();
        navIntentRef.current = "push";
      } else if (next.trim() === "" && current.query.trim() !== "") {
        // Typed back to nothing: the list the search was typed over returns,
        // at the card it was left at (measured by the first keystroke) — as
        // the × and Esc bring it back. The emptied query skips the deferral
        // so the list and its place land in one commit.
        const place = returnPlaceFor({ ...current, query: "" });
        if (place) {
          queryLeapRef.current = "";
          pendingPlaceRef.current = place;
          setPlaceTick((tick) => tick + 1);
        }
      }
      setQuery(next);
    },
    [noteLeavingPlace, returnPlaceFor]
  );

  /**
   * The lenses — tag, day, search, facets, sort, presets — change freely
   * while a memo is being edited: the feed keeps the editing row mounted
   * through every swap (filterPreservingId, renderedFeedMemos), so nothing is
   * lost. Only the views that would unmount the editor — Trash, Daily review,
   * select mode — wait for it, and they say so as a note, not an error: the
   * open editor is where the reader's attention goes back.
   */
  const holdForOpenEdit = useCallback(
    (destinationEn: string, destinationZh: string) => {
      if (!editingId) return false;
      showToast(tr(`Save or cancel the memo you’re editing, then ${destinationEn}.`, `先保存或取消正在编辑的笔记，再${destinationZh}`));
      const area = document.querySelector<HTMLTextAreaElement>(".editor-edit textarea");
      if (area) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        area.scrollIntoView?.({ block: "center", behavior: reduced ? "auto" : "smooth" });
        area.focus({ preventScroll: true });
      }
      return true;
    },
    [editingId, showToast, tr]
  );

  const pickTag = useCallback(
    (path: string | null) => {
      if (view === "memos" && activeTag === path) {
        return;
      }
      changeFeed(
        () => {
          setActiveTag(path);
          setStatsDrilldown(null);
          setView("memos");
          // Inside a tag every memo carries it, so "No tags" would only ever
          // answer with an empty feed; the chip folds away with the move.
          if (path) setFilters((current) => (current.noTags ? { ...current, noTags: false } : current));
        },
        (lens) => ({
          ...lens,
          view: "memos",
          tag: path,
          drilldown: null,
          filters: path && lens.filters.noTags ? { ...lens.filters, noTags: false } : lens.filters
        })
      );
    },
    [view, activeTag, changeFeed]
  );

  const pickDay = useCallback(
    (key: string | null) => {
      if (view === "memos" && activeDay === key) {
        return;
      }
      changeFeed(
        () => {
          setActiveDay(key);
          // One date lens at a time: a heatmap day replaces a date range
          // (their intersection was a second chip and, mostly, an empty feed).
          if (key) setFilters((current) => (current.dateFrom !== null || current.dateTo !== null ? { ...current, dateFrom: null, dateTo: null } : current));
          setStatsDrilldown(null);
          setView("memos");
        },
        (lens) => ({
          ...lens,
          view: "memos",
          day: key,
          drilldown: null,
          filters: key ? { ...lens.filters, dateFrom: null, dateTo: null } : lens.filters
        })
      );
    },
    [view, activeDay, changeFeed]
  );

  const showAll = useCallback(() => {
    if (view === "memos" && activeTag === null && activeDay === null && statsDrilldown === null && query.length === 0 && !hasActiveFilters(filters)) {
      return;
    }
    // Home is a lens the reader has been in: back to the card they left
    // All memos at, not to the top of a reset window.
    noteLeavingPlace();
    returnToFeed(
      () => {
        setActiveTag(null);
        setActiveDay(null);
        setStatsDrilldown(null);
        swapQuery("");
        setFilters(EMPTY_FILTERS);
        // A selection belongs to the view it was made in.
        if (view !== "memos") {
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
        }
        setView("memos");
      },
      rootPlaceRef.current,
      "push"
    );
  }, [view, activeTag, activeDay, statsDrilldown, query, filters, noteLeavingPlace, returnToFeed, swapQuery]);

  return { showAll, holdForOpenEdit, changeFeed, swapQuery, navLensRef, noteLeavingPlace, navLens, returnToFeed, pickTag, pickDay, typeQuery };
}

export type Navigation = ReturnType<typeof useNavigation>;
