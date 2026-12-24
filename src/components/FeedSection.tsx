import type { ReactNode, PointerEvent as ReactPointerEvent } from "react";
import { EMPTY_TAGS, SMALL_FEED } from "../app/model";
import type { Dialogs } from "../app/useDialogs";
import type { Feed } from "../app/useFeed";
import type { Filtering } from "../app/useFeedFilters";
import type { FeedMotion } from "../app/useFeedMotion";
import type { Lens } from "../app/useLens";
import type { MemoActions } from "../app/useMemoActions";
import type { MemoEditing } from "../app/useMemoEditing";
import type { Navigation } from "../app/useNavigation";
import type { NotebookViews } from "../app/useNotebookViews";
import type { Records } from "../app/useRecords";
import type { Reviewing } from "../app/useReviewing";
import type { ReviewState } from "../app/useReviewState";
import type { SearchScope } from "../app/useSearchScope";
import type { SearchText } from "../app/useSearchText";
import type { SelectionState } from "../app/useSelectionState";
import type { SemanticState } from "../app/useSemanticState";
import type { TaskFlips } from "../app/useTaskFlips";
import { dateFormat } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { reviewBreakdown, reviewPickOf } from "../lib/review";
import { ReviewBanner, ReviewFinish } from "./DailyReview";
import { FeedEmpty } from "./FeedEmpty";
import { FeedEnd } from "./FeedEnd";
import { FeedFoot } from "./FeedFoot";
import { type FeedHandlers, FeedItem, FeedLead } from "./FeedItem";
import { SelectRingStagger } from "./MemoCard";
import { useTip } from "./Tip";

interface FeedSectionProps {
  records: Records;
  review: ReviewState;
  selection: SelectionState;
  dialogs: Dialogs;
  lens: Lens;
  motion: FeedMotion;
  editing: MemoEditing;
  memoActions: MemoActions;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
  feed: Feed;
  tasks: TaskFlips;
  reviewing: Reviewing;
  nav: Navigation;
  filtering: Filtering;
  words: SearchText;
  composerOccupied: boolean;
  feedHandlers: FeedHandlers;
  armFocusFloor: () => void;
  selectingFeed: boolean;
}

/**
 * The list itself: today's review, search results, Trash or every memo.
 */
export function FeedSection({
  records, review, selection, dialogs, lens, motion, editing, memoActions, views, scope, semantics, feed, tasks, reviewing, nav, filtering,
  words, composerOccupied, feedHandlers, armFocusFloor, selectingFeed
}: FeedSectionProps) {
  const { count, formatNumber, locale, tr } = useI18n();
  const tip = useTip();
  const { bootstrapLoad, loadedMemoCount } = records;
  const { reviewDay } = review;
  const { selected } = selection;
  const { activeDay, activeTag, query, semanticOn, statsDrilldown, view } = lens;
  const { attachFeedGhosts } = motion;
  const { editConflictId, editSeed, editingId, reopenedDraft, savingEdit } = editing;
  const { optimisticMemos } = memoActions;
  const { minDay, sendStates, suggestTags, tagCounts, tagTipRef } = views;
  const { filtersActive, structuredFiltersOn, trimmedQuery } = scope;
  const { semanticStale } = semantics;
  const { feedMemos, feedRef, feedSentinelRef, firstRelatedId, hasMoreFeed, keywordHitIds, pinnedRun, renderedFeedMemos, reviewIds, semanticOnlyIds } = feed;
  const { pendingTaskFlips } = tasks;
  const { reviewSeenCount, reviewSeenIds } = reviewing;
  const { pickDay } = nav;

  // A tag chip's count, on hover (a touch has no hover: its tap is the pick).
  // One pair of listeners on the feed rather than one per chip: the rows are
  // memoized and their chips carry nothing but their path (data-tag).
  function showTagTip(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType === "touch") return;
    const chip = event.target instanceof Element ? event.target.closest<HTMLElement>("button.memo-tag[data-tag]") : null;
    if (!chip || chip === tagTipRef.current) return;
    const total = tagCounts.get(chip.dataset.tag ?? "");
    if (total === undefined) return;
    tagTipRef.current = chip;
    tip.show(chip, { text: count(total, "memo") });
  }
  function hideTagTip(event: ReactPointerEvent<HTMLElement>) {
    const chip = tagTipRef.current;
    if (!chip || (event.relatedTarget instanceof Node && chip.contains(event.relatedTarget))) return;
    tagTipRef.current = null;
    tip.hide();
  }

  // The foot of a list that has all arrived, where it can say something a
  // reader can't see from the cards: how much there is, and since when. A
  // search says its count above the results already, and the Daily review's
  // foot is its own view's to set (it renders <FeedFoot> with its line).
  const listWhole = !bootstrapLoad && !hasMoreFeed && feedMemos.length > 0 && view === "memos";
  const onlyTagLens = activeTag !== null && activeDay === null && statsDrilldown === null && !structuredFiltersOn && trimmedQuery === "";
  let feedFoot: ReactNode = null;
  if (listWhole && !filtersActive && minDay) {
    const [year, month, day] = minDay.split("-").map(Number);
    const since = dateFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(new Date(year, month - 1, day));
    const firstDay = minDay;
    feedFoot = (
      <FeedFoot key="all">
        {tr(`${count(feedMemos.length, "memo")} · since `, `${count(feedMemos.length, "memo")} · 始于 `)}
        <button
          type="button"
          className="feed-foot-date"
          aria-label={tr(`${since}, show that day’s memos`, `${since}，查看当天的笔记`)}
          onClick={() => pickDay(firstDay)}
        >
          {since}
        </button>
      </FeedFoot>
    );
  } else if (listWhole && onlyTagLens) {
    feedFoot = (
      <FeedFoot key={`tag:${activeTag}`}>
        {feedMemos.length === 1
          ? tr(`The only memo in #${activeTag}`, `#${activeTag} 下只有这 1 条`)
          : tr(`All ${formatNumber(feedMemos.length)} in #${activeTag}`, `#${activeTag} 下的 ${formatNumber(feedMemos.length)} 条都在这里`)}
      </FeedFoot>
    );
  }

  return (
    <>
      <section
        ref={feedRef}
        className={`memo-feed${selectingFeed ? " is-select" : ""}${renderedFeedMemos.length <= SMALL_FEED ? " is-small" : ""}`}
        aria-label={view === "trash" ? tr("Trash", "回收站") : view === "review" ? tr("Daily review", "每日回顾") : tr("Memo list", "笔记列表")}
        // Older pages of a cold start are still arriving into this list.
        aria-busy={bootstrapLoad ? true : undefined}
        onPointerOver={showTagTip}
        onPointerOut={hideTagTip}
      >
        {view === "review" && reviewDay && feedMemos.length > 0 ? (
          // The day's masthead: the date, how much of today's set has been
          // revisited and why it came back. Not a slot, so it stays steady
          // while a settings change moves the cards beneath it.
          <ReviewBanner day={reviewDay.day} seen={reviewSeenCount} total={feedMemos.length} breakdown={reviewBreakdown(reviewDay, reviewIds)} />
        ) : null}
        {feedMemos.length === 0 ? (
          <FeedEmpty
            review={review}
            dialogs={dialogs}
            lens={lens}
            views={views}
            semantics={semantics}
            feed={feed}
            reviewing={reviewing}
            filtering={filtering}
            words={words}
            armFocusFloor={armFocusFloor}
          />
        ) : (
          <>
            {pinnedRun > 0 ? <FeedLead kind="pinned" count={pinnedRun} query="" /> : null}
            {renderedFeedMemos.flatMap((memo, index) => {
              const item = (
                <FeedItem
                  key={memo.id}
                  memo={memo}
                  variant={view === "trash" ? "trash" : "normal"}
                  knownTags={editingId === memo.id ? suggestTags : EMPTY_TAGS}
                  editing={editingId === memo.id}
                  savingEdit={editingId === memo.id && savingEdit}
                  editConflict={editingId === memo.id && editConflictId === memo.id}
                  editDraft={editingId === memo.id && reopenedDraft?.memoId === memo.id ? reopenedDraft.draft : null}
                  // An unsent card keeps its own actions through select mode.
                  selecting={selectingFeed && !sendStates.has(memo.id)}
                  selected={selectingFeed && selected.has(memo.id)}
                  canSelect={view === "memos" || view === "trash"}
                  taskFlips={pendingTaskFlips.get(memo.id)}
                  resumeContent={editSeed?.memoId === memo.id ? editSeed.content : undefined}
                  busy={optimisticMemos.has(memo.id)}
                  stale={semanticStale && keywordHitIds !== null && !keywordHitIds.has(memo.id) && memo.id !== editingId}
                  related={semanticOnlyIds?.has(memo.id) ?? false}
                  relatable={semanticOn}
                  pinEnd={pinnedRun > 0 && index === pinnedRun - 1}
                  vtName={`memo-${memo.id}`}
                  handlers={feedHandlers}
                  reviewPick={view === "review" && reviewDay ? reviewPickOf(reviewDay, memo.id) : undefined}
                  reviewSeen={view === "review" && reviewSeenIds.has(memo.id)}
                  sendState={sendStates.get(memo.id)}
                  recallBlocked={composerOccupied && sendStates.has(memo.id)}
                />
              );
              if (pinnedRun > 0 && index === pinnedRun) {
                return [<FeedLead key="lead-rest" kind="rest" count={feedMemos.length - pinnedRun} query="" />, item];
              }
              return memo.id === firstRelatedId
                ? [<FeedLead key="lead-related" kind="related" count={0} query={query.trim()} />, item]
                : [item];
            })}
          </>
        )}
        {hasMoreFeed ? <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" /> : null}
        {/* Today's set, all seen: a quiet word after the last card. */}
        {view === "review" && feedMemos.length > 0 && !hasMoreFeed && reviewSeenCount >= feedMemos.length ? <ReviewFinish count={feedMemos.length} /> : null}
        {/* The list ran out, but a cold start is still loading older
            pages: its last card is not the notebook's oldest. Kept mounted
            with null once done so its fold exit plays out. */}
        <FeedEnd
          state={
            bootstrapLoad && !hasMoreFeed && feedMemos.length > 0 && view !== "review"
              ? { loaded: loadedMemoCount, total: bootstrapLoad.total, failed: bootstrapLoad.failed }
              : null
          }
        />
        <SelectRingStagger active={selectingFeed} feedRef={feedRef} />
        {/* Exit ghosts (lib/feedMotion.ts): cards that just left the list
            play their exit here, outside React's tree. Always empty to React. */}
        <div ref={attachFeedGhosts} className="feed-ghosts" aria-hidden="true" />
      </section>

      {feedFoot}
    </>
  );
}
