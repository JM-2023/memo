import { Home, Search, SlidersHorizontal, X } from "lucide-react";
import type { Dialogs } from "../app/useDialogs";
import type { Feed } from "../app/useFeed";
import type { Filtering } from "../app/useFeedFilters";
import type { Lens } from "../app/useLens";
import type { NotebookViews } from "../app/useNotebookViews";
import type { Reviewing } from "../app/useReviewing";
import type { ReviewState } from "../app/useReviewState";
import type { SearchText } from "../app/useSearchText";
import type { SemanticState } from "../app/useSemanticState";
import { useI18n } from "../lib/i18n";

interface FeedEmptyProps {
  review: ReviewState;
  dialogs: Dialogs;
  lens: Lens;
  views: NotebookViews;
  semantics: SemanticState;
  feed: Feed;
  reviewing: Reviewing;
  filtering: Filtering;
  words: SearchText;
  armFocusFloor: () => void;
}

/**
 * An empty list says why it is empty, and offers the way out when there is one.
 */
export function FeedEmpty({ review, dialogs, lens, views, semantics, feed, reviewing, filtering, words, armFocusFloor }: FeedEmptyProps) {
  const { count, tr } = useI18n();
  const { reviewDay } = review;
  const { setSettings } = dialogs;
  const { semanticOn, view } = lens;
  const { activeMemos, trashedMemos } = views;
  const { semanticPending } = semantics;
  const { searching } = feed;
  const { reviewDealtToday } = reviewing;
  const { clearSearch, searchAllMemos } = filtering;
  const { coldLoadEmpty, lensEmpty, outsideHitCount, searchEmptyTitle, searchScopeText } = words;

  return (
    <div className="feed-empty">
      {coldLoadEmpty ? (
        <>
          <p className="feed-empty-title">{coldLoadEmpty.title}</p>
          <p>{coldLoadEmpty.body}</p>
        </>
      ) : view === "trash" && trashedMemos.length > 0 ? (
        <>
          <p className="feed-empty-title">{tr("No matching memos in Trash", "回收站里没有相关笔记")}</p>
          <p>{tr("Try a different search.", "换个关键词试试")}</p>
        </>
      ) : view === "trash" ? (
        <>
          <p className="feed-empty-title">{tr("Trash is empty", "回收站是空的")}</p>
          <p>{tr("Deleted memos appear here before you restore or permanently delete them.", "删除的笔记会先到这里，可以恢复或彻底删除")}</p>
        </>
      ) : view === "review" && activeMemos.length === 0 ? (
        // No memos at all: no scope or range would draw more.
        <>
          <p className="feed-empty-title">{tr("Nothing to review yet", "还没有可回顾的笔记")}</p>
          <p>{tr("Write a few memos and some will come back here each day.", "写下几条笔记后，每天都会有几条回到这里")}</p>
        </>
      ) : view === "review" && reviewDealtToday && reviewDay && reviewDay.ids.length > 0 ? (
        // Today was dealt, and every card has since left the list —
        // set aside with "Not again", or deleted. The settings are not
        // at fault, so there is no range to widen: today is simply
        // done, and tomorrow deals again.
        <>
          <p className="feed-empty-title">{tr("Nothing left from today’s set", "今天的这一组已经清空")}</p>
          <p>{tr("A new set tomorrow", "明天再抽新的一组")}</p>
        </>
      ) : view === "review" ? (
        <>
          <p className="feed-empty-title">{tr("Nothing to review today", "今天没有可回顾的笔记")}</p>
          <p>{tr("Widen the scope or time range to draw more memos.", "试试放宽回顾范围或时间范围")}</p>
          <button type="button" className="ghost-button feed-empty-action" onClick={() => setSettings({ section: "review" })}>
            <SlidersHorizontal size={15} aria-hidden="true" />
            {tr("Daily review settings", "每日回顾设置")}
          </button>
        </>
      ) : semanticPending ? (
        <>
          <p className="feed-empty-title">{tr("Searching by meaning…", "正在按意思搜索…")}</p>
          <p>{tr("No memo uses those words. Looking for ones that mean the same thing.", "没有笔记用到这些词，正在找意思相近的")}</p>
        </>
      ) : activeMemos.length === 0 ? (
        <>
          <p className="feed-empty-title">{tr("👋 Capture your first thought", "👋 记下第一条想法吧")}</p>
          <p>{tr("Write something above and organize it with #tags.", "在上面的输入框写点什么，用 #标签 整理它们")}</p>
        </>
      ) : searching && searchScopeText && (outsideHitCount > 0 || semanticOn) ? (
        <>
          <p className="feed-empty-title">{searchEmptyTitle}</p>
          <p>
            {outsideHitCount > 0
              ? tr(
                  `${count(outsideHitCount, "memo")} outside this view ${outsideHitCount === 1 ? "matches" : "match"}.`,
                  `范围外有 ${count(outsideHitCount, "memo")}匹配`
                )
              : tr("Memos outside this view may still match by meaning.", "范围外的笔记可能有意思相近的")}
          </p>
          <button
            type="button"
            className="ghost-button feed-empty-action"
            onClick={() => {
              armFocusFloor();
              searchAllMemos();
            }}
          >
            <Search size={15} aria-hidden="true" />
            {tr("Search all memos", "在全部笔记中搜索")}
          </button>
        </>
      ) : lensEmpty ? (
        <>
          <p className="feed-empty-title">{lensEmpty.title}</p>
          <p>{lensEmpty.body}</p>
          <button
            type="button"
            className="ghost-button feed-empty-action"
            onClick={() => {
              armFocusFloor();
              lensEmpty.onAction();
            }}
          >
            {lensEmpty.home ? <Home size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
            {lensEmpty.action}
          </button>
        </>
      ) : (
        <>
          <p className="feed-empty-title">{searching ? searchEmptyTitle : tr("No matching memos", "没有找到相关笔记")}</p>
          <p>{tr("Try a different search or filter.", "换个筛选条件试试")}</p>
          {/* The way out every other empty list has: the search box's
              own ×, which brings back the list the search was typed
              over, at its reading place. */}
          {searching ? (
            <button
              type="button"
              className="ghost-button feed-empty-action"
              onClick={() => {
                armFocusFloor();
                clearSearch();
              }}
            >
              <X size={15} aria-hidden="true" />
              {tr("Clear search", "清空搜索")}
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}
