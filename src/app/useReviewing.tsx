import { useCallback, useMemo } from "react";
import { reviewFinishTitle } from "../components/DailyReview";
import { useLatest } from "../hooks/useLatest";
import { useReviewSeen } from "../hooks/useReviewSeen";
import { announce } from "../lib/liveAnnouncer";
import {
  clearReviewDay, eligibleReviewMemos, loadReviewSeen, persistReviewDay, persistReviewHidden, persistReviewSeen, persistReviewSettings,
  type ReviewDay, reviewDayValid, reviewFingerprint, type ReviewSettings, withReviewSeen
} from "../lib/review";
import type { Memo } from "../lib/types";
import { holdFeedFocus } from "./feedFocus";
import { NO_REVIEW_IDS } from "./model";
import type { Notebook } from "./notebook";
import type { Dialogs } from "./useDialogs";
import type { Feed } from "./useFeed";
import type { Lens } from "./useLens";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { ReviewState } from "./useReviewState";
import type { Session } from "./useSession";
import { useI18n } from "../lib/i18n";

interface ReviewingDeps {
  session: Session;
  records: Records;
  lens: Lens;
  review: ReviewState;
  dialogs: Dialogs;
  notebook: Notebook;
  views: NotebookViews;
  feed: Feed;
}

/**
 * Daily review as it is being read: what counts as seen, how far along it is,
 * and how its settings change today's hand.
 */
export function useReviewing({ session, records, lens, review, dialogs, notebook, views, feed }: ReviewingDeps) {
  const { formatNumber, tr } = useI18n();
  const { phase } = session;
  const { syncState } = records;
  const { view } = lens;
  const {
    drawReviewDay, reviewDay, reviewHidden, reviewHiddenRef, reviewHiddenSet, reviewSeen, reviewSeenRef, reviewSettings, setReviewDay,
    setReviewHidden, setReviewSeen, setReviewSettings
  } = review;
  const { setSettings } = dialogs;
  const { moveFeed, showToast } = notebook;
  const { activeMemos } = views;
  const { feedRef, reviewIds } = feed;

  const reviewIdsRef = useLatest(reviewIds);
  // Seen is kept by day, so a re-deal mid-day keeps what was already read.
  const reviewSeenIds = useMemo<ReadonlySet<string>>(
    () => new Set(reviewDay && reviewSeen.day === reviewDay.day ? reviewSeen.ids : []),
    [reviewDay, reviewSeen]
  );
  const reviewSeenCount = useMemo(() => reviewIds.filter((id) => reviewSeenIds.has(id)).length, [reviewIds, reviewSeenIds]);

  // Daily review's quiet progress: a card read on screen (or opened, pinned,
  // edited) counts as seen for the day; once the whole set is, the feed says
  // so after its last card — the one time it is spoken, too.
  const reviewDayRef = useLatest(reviewDay);
  const markReviewSeen = useCallback(
    (id: string) => {
      const day = reviewDayRef.current?.day;
      if (!day) return;
      const current = reviewSeenRef.current;
      // Another tab of this device may have seen cards meanwhile.
      let next = current;
      const stored = loadReviewSeen();
      if (stored.day === day) for (const seenId of stored.ids) next = withReviewSeen(next, day, seenId);
      next = withReviewSeen(next, day, id);
      if (next === current) return;
      const ids = reviewIdsRef.current;
      const doneBefore = current.day === day && ids.every((reviewId) => current.ids.includes(reviewId));
      reviewSeenRef.current = next;
      persistReviewSeen(next);
      setReviewSeen(next);
      if (!doneBefore && ids.length > 0 && ids.every((reviewId) => next.ids.includes(reviewId))) {
        const title = reviewFinishTitle(ids.length, tr, formatNumber);
        announce(tr(`${title}. A new set tomorrow`, `${title}。明天再抽新的一组`));
      }
    },
    [formatNumber, tr]
  );
  useReviewSeen(feedRef, view === "review" && phase === "ready" ? reviewIds : NO_REVIEW_IDS, reviewSeenIds, markReviewSeen);

  // The sidebar row's mark: a dot while today's set still has cards to see —
  // including a set not dealt yet, if there is anything to deal — and
  // nothing once it is done; in the review itself, how far it has got.
  const reviewDealtToday = reviewDayValid(reviewDay, reviewSettings);
  const reviewNeedsDeal = !reviewDealtToday || reviewDay.ids.length === 0;
  const reviewCanDeal = useMemo(
    () => reviewNeedsDeal && eligibleReviewMemos(activeMemos, reviewSettings, new Date(), reviewHiddenSet).length > 0,
    [reviewNeedsDeal, activeMemos, reviewSettings, reviewHiddenSet]
  );
  const reviewPending = reviewCanDeal || (reviewDealtToday && reviewSeenCount < reviewIds.length);
  const reviewTotal = reviewIds.length;
  const reviewNavMark = useMemo(() => {
    if (view === "review") {
      if (!reviewDealtToday || reviewTotal === 0) return null;
      return (
        <span className="nav-count review-nav-count">
          <span aria-hidden="true">{`${formatNumber(reviewSeenCount)}/${formatNumber(reviewTotal)}`}</span>
          <span className="sr-only">{tr(`${reviewSeenCount} of ${reviewTotal} revisited`, `已回顾 ${reviewSeenCount} / ${reviewTotal}`)}</span>
        </span>
      );
    }
    return reviewPending ? <span className="nav-review-dot" role="img" aria-label={tr("Not revisited yet today", "今天还没看")} /> : null;
  }, [view, reviewDealtToday, reviewTotal, reviewSeenCount, reviewPending, formatNumber, tr]);
  // What the settings dialog offers to bring back: set-aside memos that still exist.
  const reviewHiddenCount = useMemo(
    () => reviewHidden.filter((id) => syncState.memos.get(id)?.deletedAt === null).length,
    [reviewHidden, syncState.memos]
  );

  function handleSaveReviewSettings(next: ReviewSettings) {
    setSettings(null);
    showToast(tr("Saved daily review settings", "已保存每日回顾设置"));
    adoptReviewSettings(next);
  }

  /**
   * Keep the review scope on the tags it named after a sidebar rename or
   * removal. A rename leaves the same memos eligible, so today's batch is
   * carried over under the new fingerprint instead of being redrawn mid-day.
   */
  function followTagChangeInReview(next: ReviewSettings, sameMemos: boolean) {
    if (next === reviewSettings) return;
    if (sameMemos && reviewDayValid(reviewDay, reviewSettings)) {
      const carried = { ...reviewDay, fingerprint: reviewFingerprint(next) };
      persistReviewDay(carried);
      setReviewDay(carried);
      adoptReviewSettings(next, carried);
    } else {
      adoptReviewSettings(next);
    }
  }

  function adoptReviewSettings(next: ReviewSettings, currentDay: ReviewDay | null = reviewDay) {
    setReviewSettings(next);
    persistReviewSettings(next);
    if (reviewDayValid(currentDay, next)) return;
    if (view === "review") {
      // Redraw immediately — after the dialog's exit has painted, so the
      // feed's move to the new batch reads as its own beat.
      const nextDay = drawReviewDay(activeMemos, next);
      window.requestAnimationFrame(() => moveFeed("lens", [], () => setReviewDay(nextDay)));
    } else {
      // Invalidate; the next visit draws under the new settings.
      clearReviewDay();
      setReviewDay(null);
    }
  }

  /**
   * Daily review's "Not again": the memo leaves today's list with the
   * trash's exit and is never drawn again on this device. Nothing is
   * deleted, so the toast's Undo simply lets it back into its place.
   */
  function hideFromReview(memo: Memo) {
    const current = reviewHiddenRef.current;
    if (current.has(memo.id)) return;
    const next = [...current, memo.id];
    const refocus = holdFeedFocus(memo.id);
    const departed = moveFeed("trash", [memo.id], () => {
      persistReviewHidden(next);
      setReviewHidden(next);
    }).departed.get(memo.id);
    refocus(departed);
    showToast(tr("This memo won’t come back in Daily review", "这条笔记不会再出现在每日回顾"), "info", {
      action: { label: tr("Undo", "撤销"), run: () => unhideFromReview([memo.id]) }
    });
  }

  /** Let set-aside memos be drawn again; any in today's list return to their places. */
  function unhideFromReview(ids: readonly string[]) {
    const drop = new Set(ids);
    const current = [...reviewHiddenRef.current];
    const next = current.filter((id) => !drop.has(id));
    if (next.length === current.length) return;
    moveFeed("restore", ids, () => {
      persistReviewHidden(next);
      setReviewHidden(next);
    });
  }

  return {
    hideFromReview, followTagChangeInReview, reviewNavMark, reviewSeenCount, reviewDealtToday, reviewSeenIds, handleSaveReviewSettings,
    reviewHiddenCount, unhideFromReview
  };
}

export type Reviewing = ReturnType<typeof useReviewing>;
