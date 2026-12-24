import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { RollingCount, RollingText } from "../components/RollingText";
import { FACET_ROWS } from "../components/SearchFilter";
import { memoMatchesQuery } from "../lib/search";
import { statsDrilldownLabel } from "../lib/statsDrilldown";
import type { Feed } from "./useFeed";
import type { Filtering } from "./useFeedFilters";
import type { Lens } from "./useLens";
import type { Navigation } from "./useNavigation";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { SearchScope } from "./useSearchScope";
import type { SemanticState } from "./useSemanticState";
import { useI18n } from "../lib/i18n";

interface SearchTextDeps {
  records: Records;
  lens: Lens;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
  feed: Feed;
  nav: Navigation;
  filtering: Filtering;
}

/**
 * Everything the page says about a search or an emptied feed.
 */
export function useSearchText({ records, lens, views, scope, semantics, feed, nav, filtering }: SearchTextDeps) {
  const { count, formatNumber, locale, tr } = useI18n();
  const { bootstrapLoad, loadedMemoCount } = records;
  const { activeDay, activeTag, filters, query, searchComposition, semanticOn, statsDrilldown, trashComposition, trashQuery, view } = lens;
  const { activeMemos } = views;
  const { parsedQuery, semanticScopeActive, structuredFiltersOn } = scope;
  const { semanticPending } = semantics;
  const { feedMemos, keywordHitIds, relatedCount, searching, trashFeedMemos, trashSearching } = feed;
  const { showAll } = nav;
  const { clearRefinements } = filtering;

  // A tag, day, stats bar or filter quietly narrows what the query searches;
  // the result line and the empty state say so instead of implying the whole
  // notebook was searched.
  const otherScopeOn = activeDay !== null || statsDrilldown !== null || structuredFiltersOn;
  const searchScopeText = !semanticScopeActive
    ? null
    : activeTag
      ? otherScopeOn
        ? tr(`in #${activeTag} with filters`, `在 #${activeTag} 的筛选范围内`)
        : tr(`in #${activeTag}`, `在 #${activeTag} 中`)
      : tr("within the current filters", "在当前筛选范围内");
  // Matches the scope hides, offered when the scoped search comes up empty.
  const outsideHitCount = useMemo(() => {
    if (!searching || !semanticScopeActive || feedMemos.length > 0) return 0;
    let total = 0;
    for (const memo of activeMemos) if (memoMatchesQuery(memo, parsedQuery)) total += 1;
    return total;
  }, [searching, semanticScopeActive, feedMemos.length, activeMemos, parsedQuery]);
  const foundCount = (keywordHitIds?.size ?? 0) + relatedCount;
  const searchSummary = !searching
    ? ""
    : `${
        searchScopeText
          ? tr(`Found ${count(foundCount, "memo")} ${searchScopeText}`, `${searchScopeText}找到 ${count(foundCount, "memo")}`)
          : tr(`Found ${count(foundCount, "memo")}`, `找到 ${count(foundCount, "memo")}`)
      }${relatedCount > 0 ? tr(` · ${relatedCount} related by meaning`, ` · 其中 ${relatedCount} 条意思相近`) : ""}`;
  // While meaning is still on its way the count is about to grow, so the
  // line says so in words — and its figures roll when the answer lands
  // instead of snapping from "3" to "7 · 4 related".
  const searchPendingNote = semanticPending ? tr(" · looking for related…", " · 正在查找相关…") : "";
  const searchSummaryLine = !searching ? null : (
    <>
      {tr("Found ", `${searchScopeText ?? ""}找到 `)}
      <RollingCount value={foundCount} unit="memo" />
      {tr(searchScopeText ? ` ${searchScopeText}` : "", "")}
      {relatedCount > 0 ? (
        <>
          {tr(" · ", " · 其中 ")}
          <RollingText value={relatedCount} />
          {tr(" related by meaning", " 条意思相近")}
        </>
      ) : null}
      {searchPendingNote ? <span className="search-summary-pending">{searchPendingNote}</span> : null}
    </>
  );
  const trashSummary = trashSearching
    ? tr(`Found ${formatNumber(trashFeedMemos.length)} in Trash`, `回收站中找到 ${formatNumber(trashFeedMemos.length)} 条`)
    : "";
  const trashSummaryLine = !trashSearching ? null : (
    <>
      {tr("Found ", "回收站中找到 ")}
      <RollingText value={trashFeedMemos.length} />
      {tr(" in Trash", " 条")}
    </>
  );
  const searchEmptyTitle = searchScopeText
    ? tr(`No matching memos ${searchScopeText}`, `${searchScopeText}没有找到相关笔记`)
    : tr("No matching memos", "没有找到相关笔记");
  // The summary stays mounted through Trash and All memos so it can fold
  // in under the search box and back out; folding, it keeps its last line.
  const summaryShown = (searching || trashSearching) && feedMemos.length > 0;
  const summaryLineRef = useRef<ReactNode>(null);
  if (summaryShown) summaryLineRef.current = searching ? searchSummaryLine : trashSummaryLine;
  // A feed emptied by its lenses, with no search up: the title names them
  // (a day keeps its year: the trail's chip drops it, but the feed spans
  // years), and one press lifts them. The tag stays — it is where the reader
  // is, not what narrowed the list; alone, the way out is All memos.
  const lensEmpty = ((): { title: string; body: string; action: string; onAction: () => void; home?: boolean } | null => {
    if (view !== "memos" || searching) return null;
    const fullDay = (key: string) => statsDrilldownLabel({ kind: "day", day: key }, locale);
    const facets = FACET_ROWS.filter((row) => filters[row.key]);
    const { dateFrom, dateTo } = filters;
    const ranged = dateFrom !== null || dateTo !== null;
    const lenses = (activeDay ? 1 : 0) + (ranged ? 1 : 0) + (statsDrilldown ? 1 : 0) + facets.length;
    if (lenses === 0) {
      if (!activeTag) return null;
      return {
        title: tr(`No memos in #${activeTag}`, `#${activeTag} 下没有笔记`),
        body: tr("Head back to all your memos.", "回到全部笔记看看"),
        action: tr("Show all memos", "显示全部笔记"),
        // Called on a press, long after the callbacks below are declared.
        onAction: () => showAll(),
        home: true
      };
    }
    const body =
      lenses > 1
        ? activeTag
          ? tr(`Clear them to see everything in #${activeTag}.`, `清除后显示 #${activeTag} 下的全部笔记`)
          : tr("Clear them to see all your memos.", "清除后显示全部笔记")
        : activeTag
          ? tr(`Clear it to see everything in #${activeTag}.`, `清除后显示 #${activeTag} 下的全部笔记`)
          : tr("Clear it to see all your memos.", "清除后显示全部笔记");
    const lift = { body, onAction: () => clearRefinements() };
    if (lenses > 1) return { ...lift, title: tr("No memos match these filters", "没有符合这些筛选条件的笔记"), action: tr("Clear filters", "清除筛选") };
    if (activeDay) return { ...lift, title: tr(`No memos on ${fullDay(activeDay)}`, `${fullDay(activeDay)} 没有笔记`), action: tr("Clear date", "清除日期") };
    if (statsDrilldown) {
      const label = statsDrilldownLabel(statsDrilldown, locale);
      return { ...lift, title: tr(`No memos for ${label}`, `${label} 没有笔记`), action: tr("Clear statistics filter", "清除统计筛选") };
    }
    if (ranged) {
      const [lo, hi] = dateFrom !== null && dateTo !== null && dateTo < dateFrom ? [dateTo, dateFrom] : [dateFrom, dateTo];
      const title =
        lo !== null && hi !== null
          ? lo === hi
            ? tr(`No memos on ${fullDay(lo)}`, `${fullDay(lo)} 没有笔记`)
            : tr(`No memos from ${fullDay(lo)} to ${fullDay(hi)}`, `${fullDay(lo)} 至 ${fullDay(hi)} 没有笔记`)
          : lo !== null
            ? tr(`No memos since ${fullDay(lo)}`, `${fullDay(lo)} 以来没有笔记`)
            : tr(`No memos up to ${fullDay(hi!)}`, `${fullDay(hi!)} 及之前没有笔记`);
      return { ...lift, title, action: tr("Clear date range", "清除日期范围") };
    }
    const row = facets[0];
    return {
      ...lift,
      title: row.key === "noTags" ? tr("No untagged memos", "没有无标签的笔记") : tr(`No memos ${row.en.toLowerCase()}`, `没有${row.zh}的笔记`),
      action: tr(`Clear “${row.en}”`, `清除「${row.zh}」`)
    };
  })();
  // A cold start renders its first page while older ones load behind it.
  // Until they are all in, an empty list must not speak for the whole
  // notebook — "Trash is empty", "No memos in #tag" and its way out: it says
  // the load is under way and how far it has got, as the meaning search's
  // pending line does, and offers no exit from a list that may yet fill. A
  // day's review is drawn from what is loaded (drawReviewDay) and keeps its
  // own words.
  const coldLoadEmpty = ((): { title: string; body: string } | null => {
    if (!bootstrapLoad || view === "review") return null;
    const loaded = formatNumber(loadedMemoCount);
    const soFar =
      bootstrapLoad.total === null
        ? tr(`${loaded} loaded so far`, `已载入 ${loaded} 条`)
        : tr(`${loaded} of ${formatNumber(bootstrapLoad.total)} loaded so far`, `已载入 ${loaded} / ${formatNumber(bootstrapLoad.total)} 条`);
    return {
      title: tr("Still loading your memos…", "仍在载入笔记…"),
      body: view === "trash" ? tr(`${soFar}, and none are in Trash yet.`, `${soFar}，回收站里暂时还没有`) : tr(`${soFar}, and none match yet.`, `${soFar}，暂时还没有相关笔记`)
    };
  })();
  // What the polite live region reads: the settled answer, not every
  // keystroke's (or the "still looking" state's) intermediate one.
  const searchSettled =
    searching && !semanticPending
      ? feedMemos.length === 0
        ? coldLoadEmpty?.title ?? searchEmptyTitle
        : searchSummary
      : trashSearching
        ? trashFeedMemos.length === 0
          ? coldLoadEmpty?.title ?? tr("No matching memos in Trash", "回收站里没有相关笔记")
          : trashSummary
        : "";
  const [searchAnnouncement, setSearchAnnouncement] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchAnnouncement(searchSettled), searchSettled ? 400 : 0);
    return () => window.clearTimeout(timer);
  }, [searchSettled]);
  const searchText = searchComposition ?? query;
  const trashText = trashComposition ?? trashQuery;
  const searchPlaceholder = activeTag
    ? semanticOn
      ? tr(`Search #${activeTag} by meaning`, `按意思搜索 #${activeTag}`)
      : tr(`Search #${activeTag}`, `搜索 #${activeTag}`)
    : semanticOn
      ? tr("Search by meaning", "按意思搜索")
      : tr("Search memos", "搜索笔记");
  const searchSyntaxHint = tr("Space separates keywords (all must match); “quotes” match an exact phrase.", "空格分隔多个关键词（须全部命中）；“引号”匹配完整短语。");

  return {
    searchText, searchPlaceholder, searchSyntaxHint, searchAnnouncement, trashText, summaryShown, searchSummary, searchPendingNote,
    trashSummary, summaryLineRef, coldLoadEmpty, searchScopeText, outsideHitCount, searchEmptyTitle, lensEmpty
  };
}

export type SearchText = ReturnType<typeof useSearchText>;
