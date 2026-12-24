import { useCallback, useMemo, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import {
  buildReviewDay, loadReviewDay, loadReviewHidden, loadReviewSeen, loadReviewSettings, persistReviewDay, type ReviewDay, type ReviewSeen,
  type ReviewSettings
} from "../lib/review";
import type { Memo } from "../lib/types";
import type { Records } from "./useRecords";

interface ReviewStateDeps {
  records: Records;
}

/**
 * Daily review: its settings, today's hand, and what was seen or hidden.
 */
export function useReviewState({ records }: ReviewStateDeps) {
  const { bootstrapJobRef } = records;

  // Daily review: settings and the day's frozen batch are workspace
  // furniture (localStorage, like the sort key) — see lib/review.ts. The
  // batch is drawn lazily, on the first visit to the review view of a local
  // day, never ahead of time and never on the server.
  const [reviewSettings, setReviewSettings] = useState<ReviewSettings>(loadReviewSettings);
  const [reviewDay, setReviewDay] = useState<ReviewDay | null>(loadReviewDay);
  // Beside the batch, in the same per-device storage: the cards of the day
  // already seen, and the memos set aside with "Not again" — ids only. The
  // set-aside ones never enter a draw; today's list drops them at render.
  const [reviewSeen, setReviewSeen] = useState<ReviewSeen>(loadReviewSeen);
  const reviewSeenRef = useLatest(reviewSeen);
  const [reviewHidden, setReviewHidden] = useState<readonly string[]>(loadReviewHidden);
  const reviewHiddenSet = useMemo<ReadonlySet<string>>(() => new Set(reviewHidden), [reviewHidden]);
  const reviewHiddenRef = useLatest(reviewHiddenSet);
  // A batch drawn while a cold start is still loading older pages comes from
  // a partial pool. It serves this visit but is never saved, and the first
  // visit after loading finishes draws the real one (and saves that), so the
  // same day + settings + notebook still deal the same batch on any device.
  const provisionalReviewRef = useRef<ReviewDay | null>(null);
  const drawReviewDay = useCallback((pool: readonly Memo[], settings: ReviewSettings): ReviewDay => {
    const next = buildReviewDay(pool, settings, new Date(), reviewHiddenRef.current);
    if (bootstrapJobRef.current) {
      provisionalReviewRef.current = next;
    } else {
      provisionalReviewRef.current = null;
      persistReviewDay(next);
    }
    return next;
  }, []);

  return {
    setReviewSettings, setReviewDay, setReviewSeen, setReviewHidden, reviewDay, reviewHiddenSet, reviewSeen, reviewSeenRef, reviewSettings,
    reviewHidden, provisionalReviewRef, drawReviewDay, reviewHiddenRef
  };
}

export type ReviewState = ReturnType<typeof useReviewState>;
