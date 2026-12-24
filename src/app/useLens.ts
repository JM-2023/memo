import { useRef, useState } from "react";
import { createNavStore, type NavPlace, type NavStore } from "../lib/navHistory";
import { loadRecentSearches } from "../lib/recentSearches";
import { loadSavedFilters, type SavedFilter } from "../lib/savedFilters";
import { EMPTY_FILTERS, type FeedFilters } from "../lib/search";
import type { StatsDrilldown } from "../lib/statsDrilldown";
import type { SortKey } from "../lib/types";
import { loadSortKey, type View } from "./model";

/**
 * What the feed is showing (view, tag, day, filters, search, order), and the
 * history bookkeeping behind Back.
 */
export function useLens() {

  const [view, setView] = useState<View>("memos");
  const [sortKey, setSortKey] = useState<SortKey>(loadSortKey);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // What the search box shows while an IME is composing. The query itself
  // waits for the composed text: pinyin mid-composition ("chuang'bian") is
  // not what the reader is searching for, and filtering by it flashed an
  // empty feed (and embedded the pinyin) on every Chinese search.
  const [searchComposition, setSearchComposition] = useState<string | null>(null);
  const searchComposingRef = useRef(false);
  // Trash's own keyword search: never carried into the memos feed or back.
  // It waits out an IME composition the same way (see searchComposition).
  const [trashQuery, setTrashQuery] = useState("");
  const [trashComposition, setTrashComposition] = useState<string | null>(null);
  const trashComposingRef = useRef(false);
  // A device preference like theme and language: it survives logout and
  // session expiry (the hook itself only runs in the ready phase).
  const [semanticOn, setSemanticOn] = useState(() => {
    try {
      return localStorage.getItem("memo:semantic-search") === "1";
    } catch {
      return false;
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [filters, setFilters] = useState<FeedFilters>(EMPTY_FILTERS);
  const [statsDrilldown, setStatsDrilldown] = useState<StatsDrilldown | null>(null);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>(loadSavedFilters);
  // Names the current filter combination via PromptDialog.
  const [savingFilter, setSavingFilter] = useState(false);

  // Session history (lib/navHistory): the entry on screen, whether the next
  // lens change adds an entry (a discrete pick) or edits this one in place
  // (typing), and reading places waiting to be restored.
  const navStoreRef = useRef<NavStore | null>(null);
  navStoreRef.current ??= createNavStore();
  const navBootedRef = useRef(false);
  const currentNavIdRef = useRef<string | null>(null);
  const navIntentRef = useRef<"push" | "replace">("replace");
  const pendingPlaceRef = useRef<NavPlace | null>(null);
  const [placeTick, setPlaceTick] = useState(0);
  // Where the reader left All memos, for the ⌂ pill to return to.
  const rootPlaceRef = useRef<NavPlace | null>(null);

  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);

  return {
    navStoreRef, navBootedRef, currentNavIdRef, pendingPlaceRef, rootPlaceRef, setActiveTag, setActiveDay, setQuery, setSearchComposition,
    searchComposingRef, setTrashQuery, setTrashComposition, trashComposingRef, setSearchOpen, setFilters, setStatsDrilldown,
    setSavingFilter, setView, setSavedFilters, setRecentSearches, sortKey, savedFilters, recentSearches, activeTag, query, statsDrilldown,
    filters, activeDay, semanticOn, view, setSemanticOn, trashQuery, searchComposition, trashComposition, navIntentRef, setPlaceTick,
    placeTick, savingFilter, setSortKey, searchOpen
  };
}

export type Lens = ReturnType<typeof useLens>;
