import { useCallback, useMemo, useRef } from "react";
import { useLatestInto } from "../hooks/useLatest";
import type { SavedFilter } from "../lib/savedFilters";
import { EMPTY_FILTERS, type FacetKey, type FeedFilters, filtersEqual } from "../lib/search";
import type { StatsDrilldown } from "../lib/statsDrilldown";
import { tagMatches } from "../lib/tags";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Lens } from "./useLens";
import type { Navigation } from "./useNavigation";
import type { NotebookViews } from "./useNotebookViews";
import type { SearchScope } from "./useSearchScope";
import type { SelectionState } from "./useSelectionState";
import { useI18n } from "../lib/i18n";

interface FeedFiltersDeps {
  lens: Lens;
  selection: SelectionState;
  dialogs: Dialogs;
  notebook: Notebook;
  views: NotebookViews;
  scope: SearchScope;
  nav: Navigation;
}

/**
 * The filters around the search: facets, dates, drilldowns and saved sets.
 */
export function useFeedFilters({ lens, selection, dialogs, notebook, views, scope, nav }: FeedFiltersDeps) {
  const { tr } = useI18n();
  const {
    activeDay, activeTag, filters, navIntentRef, query, savedFilters, setActiveDay, setActiveTag, setFilters, setSavedFilters,
    setStatsDrilldown, setView, statsDrilldown
  } = lens;
  const { setSelectMode, setSelected } = selection;
  const { setConfirmBatchDelete, setStatsOpen } = dialogs;
  const { showToast } = notebook;
  const { knownTags } = views;
  const { trimmedQuery } = scope;
  const { changeFeed, navLensRef, noteLeavingPlace, swapQuery } = nav;

  /** Widens a scoped search to the whole notebook, keeping the query. */
  const searchAllMemos = useCallback(() => {
    changeFeed(
      () => {
        setActiveTag(null);
        setActiveDay(null);
        setStatsDrilldown(null);
        setFilters(EMPTY_FILTERS);
      },
      (lens) => ({ ...lens, tag: null, day: null, drilldown: null, filters: EMPTY_FILTERS })
    );
  }, [changeFeed]);

  /**
   * Lifts the search, as the home pill restores a list: one press, and the
   * list the search was typed over glides back — to the card it was left at.
   * The search box's ×, its Esc and an empty result's way out all run it.
   */
  const clearSearch = useCallback(() => {
    changeFeed(
      () => swapQuery(""),
      (lens) => ({ ...lens, query: "" })
    );
  }, [changeFeed, swapQuery]);

  /** Facet on/off is a discrete choice — it rides the same feed morph as a
      tag or sort change, whether it comes from the panel or a chip's ×. */
  const toggleFacet = useCallback(
    (key: FacetKey) => {
      changeFeed(
        () => setFilters((current) => ({ ...current, [key]: !current[key] })),
        (lens) => ({ ...lens, filters: { ...lens.filters, [key]: !lens.filters[key] } })
      );
    },
    [changeFeed]
  );

  /**
   * The empty feed's way out of the lenses that emptied it: every
   * refinement chip at once (day, statistics bar, date range, facets), the
   * tag kept — it is where the reader is, not what narrowed it.
   */
  const clearRefinements = useCallback(() => {
    changeFeed(
      () => {
        setActiveDay(null);
        setStatsDrilldown(null);
        setFilters(EMPTY_FILTERS);
      },
      (lens) => ({ ...lens, day: null, drilldown: null, filters: EMPTY_FILTERS })
    );
  }, [changeFeed]);

  // The calendar's first tap (an open "since") updates in place rather than
  // morphing. Starting a range is a Back step; closing it (below) is not.
  const patchDateRange = useCallback(
    (patch: Partial<Pick<FeedFilters, "dateFrom" | "dateTo">>) => {
      const { filters: current } = navLensRef.current;
      if (current.dateFrom === null && current.dateTo === null) {
        noteLeavingPlace();
        navIntentRef.current = "push";
      }
      setFilters((value) => ({ ...value, ...patch }));
      // One date lens at a time: a range replaces a heatmap day.
      if (patch.dateFrom || patch.dateTo) setActiveDay(null);
    },
    [noteLeavingPlace]
  );

  /** A quick range lands whole, so it morphs like a facet does. */
  const applyPresetRange = useCallback(
    (from: string, to: string) => {
      // The calendar's second tap closes the open range its first tap made:
      // one pick, one Back step.
      const { filters: current } = navLensRef.current;
      const closing = current.dateFrom !== null && current.dateTo === null;
      changeFeed(
        () => {
          if (closing) navIntentRef.current = "replace";
          setFilters((value) => ({ ...value, dateFrom: from, dateTo: to }));
          setActiveDay(null);
        },
        (lens) => ({ ...lens, day: null, filters: { ...lens.filters, dateFrom: from, dateTo: to } })
      );
    },
    [changeFeed]
  );

  const clearDateRange = useCallback(() => {
    changeFeed(
      () => setFilters((current) => ({ ...current, dateFrom: null, dateTo: null })),
      (lens) => ({ ...lens, filters: { ...lens.filters, dateFrom: null, dateTo: null } })
    );
  }, [changeFeed]);

  const clearStatsDrilldown = useCallback(() => {
    changeFeed(
      () => setStatsDrilldown(null),
      (lens) => ({ ...lens, drilldown: null })
    );
  }, [changeFeed]);

  const openStatsDrilldown = useCallback(
    (drilldown: StatsDrilldown) => {
      changeFeed(
        () => {
          setStatsOpen(false);
          setStatsDrilldown(drilldown);
          setActiveTag(null);
          setActiveDay(null);
          swapQuery("");
          setFilters(EMPTY_FILTERS);
          setView("memos");
          setSelectMode(false);
          setSelected(new Set());
          setConfirmBatchDelete(false);
        },
        (lens) => ({ ...lens, view: "memos", drilldown, tag: null, day: null, query: "", filters: EMPTY_FILTERS })
      );
    },
    [changeFeed, swapQuery]
  );

  /** The checked preset as of the latest render (set below its memo). */
  const activeSavedIdRef = useRef<string | null>(null);

  /**
   * A preset restores the whole feed context in one morph. Pressed again
   * while it is the one in force (its row is checked), it lifts what it
   * set, as a second press on a tag, a day or a facet does: back to All
   * memos, at the card the reader left it at.
   */
  const applySavedFilter = useCallback(
    (item: SavedFilter) => {
      if (item.id === activeSavedIdRef.current) {
        changeFeed(
          () => {
            setActiveTag(null);
            setActiveDay(null);
            setStatsDrilldown(null);
            swapQuery("");
            setFilters(EMPTY_FILTERS);
          },
          (lens) => ({ ...lens, view: "memos", tag: null, day: null, drilldown: null, query: "", filters: EMPTY_FILTERS })
        );
        return;
      }
      // A preset aimed at a tag that is gone (renamed or removed on another
      // device) would be cleared by the missing-tag effect the moment it
      // applied — silently widening the lens to every memo. Say so instead.
      const tag = item.tag;
      if (tag && !knownTags.some((known) => tagMatches(known, tag))) {
        showToast(tr(`Couldn’t apply “${item.name}”: #${tag} no longer exists`, `无法应用「${item.name}」：#${tag} 已不存在`), "error");
        return;
      }
      changeFeed(
        () => {
          setView("memos");
          setActiveTag(item.tag);
          setActiveDay(item.day);
          setStatsDrilldown(null);
          swapQuery(item.query);
          setFilters(item.filters);
        },
        (lens) => ({ ...lens, view: "memos", tag: item.tag, day: item.day, drilldown: null, query: item.query, filters: item.filters })
      );
    },
    [changeFeed, swapQuery, knownTags, showToast, tr]
  );

  const deleteSavedFilter = useCallback(
    (item: SavedFilter) => {
      // Undo puts the preset back where it stood, not at the end of the list.
      const index = savedFilters.findIndex((entry) => entry.id === item.id);
      setSavedFilters((current) => current.filter((entry) => entry.id !== item.id));
      showToast(tr(`Deleted “${item.name}”`, `已删除「${item.name}」`), "info", {
        action: {
          label: tr("Undo", "撤销"),
          run: () =>
            setSavedFilters((current) => {
              if (current.some((entry) => entry.id === item.id)) return current;
              const next = [...current];
              next.splice(index < 0 ? next.length : Math.min(index, next.length), 0, item);
              return next;
            })
        }
      });
    },
    [savedFilters, showToast, tr]
  );

  /** True: the dialog plays its exit, then onDone closes it. */
  function handleSaveFilterConfirmed(name: string): boolean {
    const snapshot = { name, query: query.trim(), tag: activeTag, day: activeDay, filters };
    setSavedFilters((current) => {
      const existing = current.find((entry) => entry.name === name);
      if (existing) return current.map((entry) => (entry.id === existing.id ? { ...snapshot, id: existing.id } : entry));
      return [...current, { ...snapshot, id: crypto.randomUUID() }];
    });
    showToast(tr(`Saved “${name}”`, `已保存「${name}」`));
    return true;
  }

  // The preset whose snapshot equals the live feed state — its row gets the
  // check mark, mirroring the sort menu's radio language.
  const activeSavedId = useMemo(() => {
    if (statsDrilldown) return null;
    const match = savedFilters.find(
      (item) =>
        item.tag === activeTag &&
        item.day === activeDay &&
        item.query.trim().toLowerCase() === trimmedQuery &&
        filtersEqual(item.filters, filters)
    );
    return match?.id ?? null;
  }, [savedFilters, activeTag, activeDay, statsDrilldown, trimmedQuery, filters]);
  useLatestInto(activeSavedIdRef, activeSavedId);

  return {
    clearRefinements, applySavedFilter, clearStatsDrilldown, clearDateRange, toggleFacet, clearSearch, activeSavedId, patchDateRange,
    applyPresetRange, deleteSavedFilter, searchAllMemos, openStatsDrilldown, handleSaveFilterConfirmed
  };
}

export type Filtering = ReturnType<typeof useFeedFilters>;
