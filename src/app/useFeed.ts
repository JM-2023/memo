import { startTransition, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import { useSearchHighlight } from "../hooks/useSearchHighlight";
import { advanceFeedWindow, type FeedWindow, feedWindowCap, filterPreservingId } from "../lib/feedSafety";
import { withOptimistic } from "../lib/optimisticMemos";
import { hybridSearchScore, memoMatchesQuery, parseSearchQuery, queryIsEmpty } from "../lib/search";
import { searchNeedles } from "../lib/searchHighlight";
import { selectionWithinVisibleIds } from "../lib/selection";
import type { Memo } from "../lib/types";
import { FEED_PAGE, SORT_COMPARATORS } from "./model";
import type { Lens } from "./useLens";
import type { MemoActions } from "./useMemoActions";
import type { MemoEditing } from "./useMemoEditing";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { ReviewState } from "./useReviewState";
import type { SearchScope } from "./useSearchScope";
import type { SelectionState } from "./useSelectionState";
import type { SemanticState } from "./useSemanticState";

interface FeedDeps {
  records: Records;
  lens: Lens;
  review: ReviewState;
  editing: MemoEditing;
  memoActions: MemoActions;
  selection: SelectionState;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
}

/**
 * The feed's rows: which memos, in which order, how many are rendered, and which
 * of them only meaning found.
 */
export function useFeed({ records, lens, review, editing, memoActions, selection, views, scope, semantics }: FeedDeps) {
  const { syncState } = records;
  const { activeDay, activeTag, filters, semanticOn, sortKey, statsDrilldown, trashQuery, view } = lens;
  const { reviewDay, reviewHiddenSet } = review;
  const { editingId } = editing;
  const { optimisticMemos } = memoActions;
  const { selected } = selection;
  const { sendStates, trashedMemos } = views;
  const { feedQuery, parsedQuery, searchScopeMemos } = scope;
  const { semanticResults, semanticStale } = semantics;

  // The live feed lenses, for async work that lands later (checkbox toggle
  // batches read this at commit time instead of a render-stale capture).
  const feedContextRef = useLatest({ view, filters, statsDrilldown, sortKey, parsedQuery });
  // The lenses as of the latest render, for a toast action that runs later.
  const lensRef = useLatest({ view, activeTag, activeDay, statsDrilldown, filters, parsedQuery });

  const visibleMemos = useMemo(() => {
    let list = searchScopeMemos;
    if (semanticResults) {
      // Hybrid retrieval is a union: an exact keyword/phrase match can never
      // disappear behind the semantic threshold, and meaning adds results
      // that share no literal text. The keyword tier stays first; semantic
      // score ranks within it and then ranks semantic-only matches. A stale
      // ranking (the previous query's) orders the same way, so keyword hits
      // keep their places and its semantic-only rows stay put, dimmed, until
      // the new ranking replaces them in one move.
      const hybridScores = new Map<string, number>();
      list = filterPreservingId(list, editingId, (memo) => {
        const score = hybridSearchScore(memoMatchesQuery(memo, parsedQuery), semanticResults.get(memo.id));
        if (score === null) return false;
        hybridScores.set(memo.id, score);
        return true;
      });
      const compare = SORT_COMPARATORS[sortKey];
      return [...list].sort((a, b) => {
        const scoreDelta = (hybridScores.get(b.id) ?? -1) - (hybridScores.get(a.id) ?? -1);
        if (scoreDelta !== 0) return scoreDelta;
        if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
        return compare(a, b);
      });
    }
    if (!queryIsEmpty(parsedQuery)) {
      list = filterPreservingId(list, editingId, (memo) => memoMatchesQuery(memo, parsedQuery));
    }
    const compare = SORT_COMPARATORS[sortKey];
    return [...list].sort((a, b) => {
      if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
      return compare(a, b);
    });
  }, [searchScopeMemos, parsedQuery, semanticResults, editingId, sortKey]);

  // The day's frozen batch, resolved against live truth: edits show through
  // (ids point at whatever the memo says now), deletions drop out, and the
  // draw order itself never reshuffles mid-day. A memo set aside with "Not
  // again" leaves it at once, and comes back to its place if that is undone.
  const reviewMemos = useMemo(() => {
    if (!reviewDay) return [];
    const list: Memo[] = [];
    for (const id of reviewDay.ids) {
      if (reviewHiddenSet.has(id)) continue;
      const stored = syncState.memos.get(id);
      const memo = stored ? withOptimistic(stored, optimisticMemos) : null;
      if (memo && !memo.deletedAt) list.push(memo);
    }
    return list;
  }, [reviewDay, syncState.memos, optimisticMemos, reviewHiddenSet]);
  const reviewIds = useMemo(() => reviewMemos.map((memo) => memo.id), [reviewMemos]);

  // Trash search is keywords only — no semantic tier, no facets — over the
  // trashed memos alone, in their deletion order.
  const trashSearch = useDeferredValue(trashQuery.trim().toLowerCase());
  const trashFeedMemos = useMemo(() => {
    const parsed = parseSearchQuery(trashSearch);
    return queryIsEmpty(parsed) ? trashedMemos : trashedMemos.filter((memo) => memoMatchesQuery(memo, parsed));
  }, [trashedMemos, trashSearch]);

  const feedMemos = view === "trash" ? trashFeedMemos : view === "review" ? reviewMemos : visibleMemos;
  // What select mode can pick: an unsent memo has nothing a batch could act on yet.
  const visibleFeedIds = useMemo(() => feedMemos.filter((memo) => !sendStates.has(memo.id)).map((memo) => memo.id), [feedMemos, sendStates]);
  const visibleSelected = useMemo(() => selectionWithinVisibleIds(selected, visibleFeedIds), [selected, visibleFeedIds]);

  // The feed renders in pages: the first FEED_PAGE rows immediately, more as
  // the sentinel scrolls near. Keeps first paint and filter swaps flat no
  // matter how many memos exist.
  // Object identity is the generation token: revisiting an earlier query must
  // still start a fresh window rather than reviving that query's old cap.
  // The lenses are what open a new list — semantic search by being switched
  // on or off, NOT by re-ranking. Keying on the ranked map itself made every
  // re-rank a new generation, and a re-rank needs no reason of its own: an
  // edit anywhere reconciles the index, which re-runs the query and hands
  // back an identically ordered but freshly built map. A reader 200 rows into
  // their results watched the feed truncate to one page under them and the
  // browser clamp their scroll into whatever was left.
  const feedQueryKey = view === "trash" ? `trash:${trashSearch}` : feedQuery;
  // (The key holds the lenses, though only its identity is read: an empty one
  // is the same object forever to React Compiler.)
  const feedWindowKey = useMemo(
    () => ({ view, activeTag, activeDay, statsDrilldown, feedQueryKey, filters, sortKey, semanticOn }),
    [view, activeTag, activeDay, statsDrilldown, feedQueryKey, filters, sortKey, semanticOn]
  );
  const [renderWindow, setRenderWindow] = useState<FeedWindow<object>>({ key: {}, cap: FEED_PAGE });
  // Resolve a stale generation synchronously during render. An effect would
  // reconcile the previous, potentially huge window once before shrinking it.
  const renderCap = feedWindowCap(renderWindow, feedWindowKey, FEED_PAGE);
  const renderedFeedMemos = useMemo(() => {
    const rendered = feedMemos.slice(0, renderCap);
    if (!editingId || rendered.some((memo) => memo.id === editingId)) return rendered;
    const editingMemo = feedMemos.find((memo) => memo.id === editingId);
    return editingMemo ? [...rendered, editingMemo] : rendered;
  }, [feedMemos, renderCap, editingId]);
  const hasMoreFeed = feedMemos.length > renderCap;

  // Search feedback. The literal keyword hits are what get highlighted and
  // counted as found; with semantic search on, the rest of the list is what
  // meaning added. Memo text is lowercased once per snapshot (search.ts), so
  // a second pass over the result list costs little.
  const searching = view === "memos" && !queryIsEmpty(parsedQuery);
  // Trash's keyword search answers the same way: a count line, its hits
  // marked in the cards, the settled count read out. Every result there is
  // a literal hit.
  const trashParsedQuery = useMemo(() => parseSearchQuery(trashSearch), [trashSearch]);
  const trashSearching = view === "trash" && !queryIsEmpty(trashParsedQuery);
  const trashHitIds = useMemo(() => (trashSearching ? new Set(trashFeedMemos.map((memo) => memo.id)) : null), [trashSearching, trashFeedMemos]);
  const keywordHitIds = useMemo(() => {
    if (!searching) return null;
    const ids = new Set<string>();
    for (const memo of visibleMemos) if (memoMatchesQuery(memo, parsedQuery)) ids.add(memo.id);
    return ids;
  }, [searching, visibleMemos, parsedQuery]);
  // Held stale, the semantic-only rows answer the previous text: they are
  // no one's "related" count until this query's ranking lands.
  const relatedCount = useMemo(
    () =>
      keywordHitIds && semanticResults && !semanticStale
        ? visibleMemos.filter((memo) => !keywordHitIds.has(memo.id) && semanticResults.has(memo.id)).length
        : 0,
    [keywordHitIds, semanticResults, semanticStale, visibleMemos]
  );
  // What meaning alone found carries a badge, and its run (after every
  // keyword hit) opens under a line saying so. A stale ranking's rows keep
  // both: they hold their places, dimmed, until the new answer lands.
  const semanticOnlyIds = useMemo(() => {
    if (!keywordHitIds || !semanticResults) return null;
    const ids = new Set<string>();
    for (const memo of visibleMemos) if (!keywordHitIds.has(memo.id) && semanticResults.has(memo.id)) ids.add(memo.id);
    return ids;
  }, [keywordHitIds, semanticResults, visibleMemos]);
  const firstRelatedId = useMemo(
    () => (semanticOnlyIds?.size ? visibleMemos.find((memo) => semanticOnlyIds.has(memo.id))?.id ?? null : null),
    [semanticOnlyIds, visibleMemos]
  );
  // Pins lead the list wherever it keeps the reader's order — not while
  // meaning ranks a search, nor in Trash or a review's draw. Their run gets
  // a line and a beat after it, when there is a rest of the list to part.
  const pinsFloat = view === "memos" && !semanticResults;
  const pinnedRun = useMemo(() => {
    if (!pinsFloat) return 0;
    let run = 0;
    while (run < feedMemos.length && feedMemos[run].pinnedAt) run += 1;
    return run < feedMemos.length ? run : 0;
  }, [pinsFloat, feedMemos]);
  const searchNeedleList = useMemo(
    () => (searching ? searchNeedles(parsedQuery) : trashSearching ? searchNeedles(trashParsedQuery) : []),
    [searching, parsedQuery, trashSearching, trashParsedQuery]
  );
  const feedRef = useRef<HTMLElement | null>(null);
  useSearchHighlight(feedRef, searchNeedleList, searching ? keywordHitIds : trashHitIds);

  // Typing opens a new result list, and a new list starts at the top — the
  // same rule every other lens follows through changeFeed. Search reached the
  // feed straight from the input instead (moving the feed on every keystroke
  // would be worse than not moving it at all), so it was the one lens that
  // left the reader's old offset in place: the shorter document clamped it,
  // and they landed partway down results they had never scrolled through.
  // Before paint, so the new list is never painted at the stale offset first.
  const feedQueryScrollRef = useRef(feedQueryKey);
  useLayoutEffect(() => {
    if (feedQueryScrollRef.current === feedQueryKey) return;
    feedQueryScrollRef.current = feedQueryKey;
    window.scrollTo(0, 0);
  }, [feedQueryKey]);

  const feedSentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!hasMoreFeed) return;
    const node = feedSentinelRef.current;
    if (!node) return;
    // Re-created after every cap bump so a still-visible sentinel re-fires.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          // The appended page is pure lookahead (the sentinel fires ~1200px
          // early), so it renders as a transition: clicks and keystrokes
          // interrupt the 80-row reconcile instead of waiting behind it.
          startTransition(() => setRenderWindow((current) => advanceFeedWindow(current, feedWindowKey, FEED_PAGE)));
        }
      },
      { rootMargin: "1200px 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feedWindowKey, hasMoreFeed, renderCap]);

  return {
    reviewIds, visibleSelected, feedRef, searching, feedMemos, keywordHitIds, relatedCount, trashSearching, trashFeedMemos,
    setRenderWindow, renderCap, hasMoreFeed, feedWindowKey, lensRef, renderedFeedMemos, visibleFeedIds, feedContextRef, visibleMemos,
    pinnedRun, semanticOnlyIds, firstRelatedId, feedSentinelRef
  };
}

export type Feed = ReturnType<typeof useFeed>;
