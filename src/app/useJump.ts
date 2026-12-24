import { type RefObject, useCallback, useMemo } from "react";
import { type JumpRow, useSearchJump } from "../components/SearchJump";
import { forgetSearch, rememberSearch } from "../lib/recentSearches";
import { flattenTags } from "../lib/tagJump";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Filtering } from "./useFeedFilters";
import type { Lens } from "./useLens";
import type { Navigation } from "./useNavigation";
import type { NotebookViews } from "./useNotebookViews";
import type { SearchScope } from "./useSearchScope";
import type { SearchText } from "./useSearchText";
import type { SemanticState } from "./useSemanticState";

interface JumpDeps {
  lens: Lens;
  dialogs: Dialogs;
  semantics: SemanticState;
  views: NotebookViews;
  scope: SearchScope;
  feed: Feed;
  words: SearchText;
  nav: Navigation;
  filtering: Filtering;
  pinnedTags: Map<string, string>;
  searchRef: RefObject<HTMLInputElement | null>;
}

/**
 * The search field's quick jumps: tags, saved filters, recent searches.
 */
export function useJump({ lens, dialogs, semantics, views, scope, feed, words, nav, filtering, pinnedTags, searchRef }: JumpDeps) {
  const {
    activeTag, query, recentSearches, savedFilters, searchComposition, semanticOn, setActiveTag, setFilters, setRecentSearches,
    setSemanticOn, setStatsDrilldown, setView, statsDrilldown, view
  } = lens;
  const { jumpOpen, setJumpOpen } = dialogs;
  const { modelBusy, modelOnDevice } = semantics;
  const { tagTree } = views;
  const { feedQuery, trimmedQuery } = scope;
  const { visibleMemos } = feed;
  const { searchText } = words;
  const { changeFeed, swapQuery, typeQuery } = nav;
  const { applySavedFilter } = filtering;

  // ---- The search box's list (components/SearchJump) ----
  const tagEntries = useMemo(() => flattenTags(tagTree), [tagTree]);
  const pinnedEntries = useMemo(() => tagEntries.filter((tag) => pinnedTags.has(tag.path)), [tagEntries, pinnedTags]);
  const rememberRecent = useCallback((text: string) => setRecentSearches((current) => rememberSearch(current, text)), []);
  const coarsePointer = () => typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

  /** A tag picked from the list: its lens, the typed words gone with the list. */
  function jumpToTag(path: string) {
    setJumpOpen(false);
    if (!(view === "memos" && activeTag === path && query === "")) {
      changeFeed(
        () => {
          setActiveTag(path);
          setStatsDrilldown(null);
          setView("memos");
          swapQuery("");
          setFilters((current) => (current.noTags ? { ...current, noTags: false } : current));
        },
        (lens) => ({ ...lens, view: "memos", tag: path, drilldown: null, query: "", filters: lens.filters.noTags ? { ...lens.filters, noTags: false } : lens.filters })
      );
    }
    // After the change, so the box narrows from where the motion found it.
    searchRef.current?.blur();
  }

  function actOnJump(row: JumpRow) {
    switch (row.kind) {
      case "recent":
        setJumpOpen(false);
        rememberRecent(row.text);
        changeFeed(
          () => swapQuery(row.text),
          (lens) => ({ ...lens, query: row.text })
        );
        return;
      case "saved":
        setJumpOpen(false);
        applySavedFilter(row.item);
        searchRef.current?.blur();
        return;
      case "pinned":
        jumpToTag(row.path);
        return;
      case "tag":
        jumpToTag(row.hit.path);
        return;
      case "search":
      case "meaning":
        // The feed already follows the text; this files it as a recent
        // search, and by meaning turns the lens on for it (the Brain's own
        // switch — the ranking lands later and moves the feed itself).
        setJumpOpen(false);
        rememberRecent(row.text);
        if (row.kind === "meaning" && !semanticOn) setSemanticOn(true);
        // On a phone the keyboard goes away, as the Search key always did.
        if (coarsePointer()) searchRef.current?.blur();
        return;
    }
  }

  const searchJump = useSearchJump({
    query: searchText,
    composing: searchComposition !== null,
    open: jumpOpen && view === "memos",
    tags: tagEntries,
    pinned: pinnedEntries,
    saved: savedFilters,
    recent: recentSearches,
    meaningAvailable: !semanticOn && modelOnDevice && !modelBusy,
    // The feed's figure for exactly the typed text; null while a deferred
    // keystroke is still on its way to the feed.
    searchCount: statsDrilldown === null && feedQuery === trimmedQuery ? visibleMemos.length : null,
    onAct: actOnJump,
    onForgetRecent: (text) => setRecentSearches((current) => forgetSearch(current, text)),
    onClearRecents: () => setRecentSearches([]),
    onComplete: (text) => {
      setJumpOpen(true);
      typeQuery(text);
    },
    onOpen: () => setJumpOpen(true),
    onCollapse: () => setJumpOpen(false)
  });

  return { searchJump, rememberRecent };
}
