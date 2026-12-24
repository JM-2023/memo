import { useDeferredValue, useMemo, useRef } from "react";
import { filterPreservingId } from "../lib/feedSafety";
import { hasActiveFilters, memoMatchesSearchScope, parseSearchQuery } from "../lib/search";
import { feedQueryForStatsDrilldown } from "../lib/statsDrilldown";
import type { Lens } from "./useLens";
import type { MemoEditing } from "./useMemoEditing";
import type { NotebookViews } from "./useNotebookViews";

interface SearchScopeDeps {
  lens: Lens;
  editing: MemoEditing;
  views: NotebookViews;
}

/**
 * The query as the feed reads it, and the memos the other filters leave it.
 */
export function useSearchScope({ lens, editing, views }: SearchScopeDeps) {
  const { activeDay, activeTag, filters, query, statsDrilldown } = lens;
  const { editingId } = editing;
  const { activeMemos } = views;

  const trimmedQuery = query.trim().toLowerCase();
  // Filtering follows the keystroke at deferred priority: the input never
  // waits for a big feed to re-render.
  const deferredQuery = useDeferredValue(trimmedQuery);
  // Controls that set the search text outright — the clear ×, a saved preset,
  // going home — are not typing, and the deferral actively breaks them: they
  // run inside a change of the feed's motion layer, whose commit must leave
  // the DOM in its final state, and a deferred query lands one render too
  // late for that. The
  // swap glided the tag and the chips into place while the query's share of
  // the change popped in afterwards. Marking the value they set opts that one
  // value out of the deferral; typing (which clears the mark) never does.
  const queryLeapRef = useRef<string | null>(null);
  const feedQuery = feedQueryForStatsDrilldown(
    statsDrilldown,
    trimmedQuery,
    queryLeapRef.current === trimmedQuery ? trimmedQuery : deferredQuery
  );
  // Keywords AND together; "quoted" runs must match as whole phrases.
  const parsedQuery = useMemo(() => parseSearchQuery(feedQuery), [feedQuery]);
  const structuredFiltersOn = hasActiveFilters(filters);
  const filtersActive = activeTag !== null || activeDay !== null || statsDrilldown !== null || trimmedQuery.length > 0 || structuredFiltersOn;

  // Tag, day, stats, and structured filters are one intersection shared by
  // both retrieval paths. Keeping this corpus explicit prevents semantic
  // scoring from doing work outside the current view (and makes Tag + Filter
  // combinations behave exactly like ordinary keyword search).
  const semanticScopeActive = activeTag !== null || activeDay !== null || statsDrilldown !== null || structuredFiltersOn;
  const searchScopeMemos = useMemo(() => {
    if (!semanticScopeActive) return activeMemos;
    return filterPreservingId(activeMemos, editingId, (memo) =>
      memoMatchesSearchScope(memo, { activeTag, activeDay, statsDrilldown, filters })
    );
  }, [activeMemos, activeTag, activeDay, statsDrilldown, filters, editingId, semanticScopeActive]);
  const semanticScopeIds = useMemo(
    () => (semanticScopeActive ? new Set(searchScopeMemos.map((memo) => memo.id)) : null),
    [searchScopeMemos, semanticScopeActive]
  );

  return { feedQuery, semanticScopeIds, parsedQuery, searchScopeMemos, structuredFiltersOn, semanticScopeActive, queryLeapRef, trimmedQuery, filtersActive };
}

export type SearchScope = ReturnType<typeof useSearchScope>;
