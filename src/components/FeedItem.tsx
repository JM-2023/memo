import { Pin } from "lucide-react";
import { memo as reactMemo, type ReactNode } from "react";
import type { ToastAction } from "../app/toasts";
import { useI18n } from "../lib/i18n";
import type { SendState } from "../lib/outbox";
import type { ReviewPick } from "../lib/review";
import type { LightboxItem, Memo } from "../lib/types";
import { ReviewActions, ReviewContext, ReviewSeenMark } from "./DailyReview";
import type { EditDraft, EditHandle, EditorSubmission } from "./Editor";
import { MemoCard } from "./MemoCard";
import { RollingText } from "./RollingText";

/** A line heading a run of cards: the pinned ones, the rest after them, or what meaning alone found. */
export type FeedLeadKind = "pinned" | "rest" | "related";

export interface MemoSlotProps {
  /** The card's key, `memo-<id>`, written to data-vt. */
  vtName: string | undefined;
  /** A semantic-only row held from the previous query's ranking (data-stale). */
  stale?: boolean;
  /** The last pinned card: the unpinned ones start a beat further down. */
  pinEnd?: boolean;
  children: ReactNode;
}

/**
 * Feed slot. It plays no motion of its own: the feed's motion layer
 * (lib/feedMotion.ts) watches the feed and gives a slot its entrance when it
 * mounts outside a change that moves it some other way.
 *
 * data-vt holds the card's key — `memo-<id>` — by which the motion layer,
 * the reading place (navHistory) and search highlights find the slot. A
 * send's morph names the landed slot inline, for that morph only
 * (landCreated).
 */
export function MemoSlot({ vtName, stale, pinEnd, children }: MemoSlotProps) {
  return (
    <div className="memo-slot" data-vt={vtName} data-stale={stale ? "" : undefined} data-pin-end={pinEnd ? "" : undefined}>
      {children}
    </div>
  );
}

/**
 * The line heading a run of cards — "Pinned · 2" and, after the pins,
 * "Others · 40"; or where meaning's finds begin — as a feed row of its own,
 * before the run's first card. Both pin runs are named, so the beat between
 * them reads as two groups, not as a card gone missing. It is not
 * that card's: pinning one from the middle of the list slides the card in
 * under a heading that stays put while its figure rolls, rather than the
 * heading vanishing with the old first card and arriving with the new one.
 * The motion layer moves it with the cards (lib/chromeMotion.ts, the row
 * model). A real heading: a screen reader's way between the runs. The
 * page's own headings start at the dialogs' h2, so these are h2 as well.
 */
export function FeedLead({ kind, count, query }: { kind: FeedLeadKind; count: number; query: string }) {
  const { formatNumber, tr } = useI18n();
  if (kind === "related") {
    return (
      <h2 className="feed-lead is-related">
        <span className="feed-lead-text">{tr(`Related by meaning — these don’t contain “${query}”`, `下面是意思相近、但没有出现「${query}」的`)}</span>
        <span className="feed-lead-rule" aria-hidden="true" />
      </h2>
    );
  }
  if (kind === "rest") {
    return (
      <h2 className="feed-lead is-rest">
        <span className="feed-lead-text">
          <span className="sr-only">{tr(`Others · ${formatNumber(count)}`, `其余 · ${formatNumber(count)}`)}</span>
          <span aria-hidden="true">
            {tr("Others · ", "其余 · ")}
            <RollingText value={count} />
          </span>
        </span>
      </h2>
    );
  }
  return (
    <h2 className="feed-lead is-pinned">
      <Pin size={12} aria-hidden="true" />
      <span className="feed-lead-text">
        {/* The figure rolls; the heading is read from a plain copy. */}
        <span className="sr-only">{tr(`Pinned · ${formatNumber(count)}`, `已置顶 · ${formatNumber(count)}`)}</span>
        <span aria-hidden="true">
          {tr("Pinned · ", "已置顶 · ")}
          <RollingText value={count} />
        </span>
      </span>
    </h2>
  );
}

export interface FeedHandlers {
  startEdit: (id: string) => void;
  cancelEdit: (draft: EditDraft | null) => void;
  saveEdit: (memo: Memo, data: EditorSubmission) => Promise<boolean>;
  acceptEditConflict: (id: string) => void;
  togglePin: (memo: Memo) => void;
  addTag: (memo: Memo) => void;
  copy: (memo: Memo) => void;
  share: (memo: Memo) => void;
  trash: (memo: Memo) => void;
  restore: (memo: Memo) => void;
  purge: (memo: Memo) => void;
  pickTag: (path: string) => void;
  openImage: (items: LightboxItem[], index: number) => void;
  /** `extend`: a shift-click, which takes the range from the last pick. */
  toggleSelect: (memo: Memo, extend?: boolean) => void;
  /** Enter select mode from one card's ⋯ menu, that card already picked. */
  selectFrom: (memo: Memo) => void;
  toggleTask: (memo: Memo, lineKey: number, checked: boolean) => void;
  /** The open edit's text after each change, held in memory for a re-login. */
  editDraftChange: (memoId: string, content: string) => void;
  /** The open edit's handle (Editor, onHandle), given as it opens and taken back as it goes. */
  editHandle: (memoId: string, handle: EditHandle, open: boolean) => void;
  /** A toast the inline editor raises on its own (an image removed, with Undo). */
  notice: (text: string, action?: ToastAction) => void;
  /** Daily review's "Not again": out of today's list, never drawn again here. */
  hideFromReview: (memo: Memo) => void;
  /** The memos closest in meaning to this one (Related memos). */
  related: (memo: Memo) => void;
  /** An unsent memo's own actions (the outbox): back into the composer, again, away. */
  takeBack: (memo: Memo) => void;
  retrySend: (memo: Memo) => void;
  discardUnsent: (memo: Memo) => void;
}

export interface FeedItemProps {
  memo: Memo;
  variant: "normal" | "trash";
  knownTags: string[];
  editing: boolean;
  savingEdit: boolean;
  editConflict: boolean;
  /** A discarded edit being reopened by its toast's Undo. */
  editDraft: EditDraft | null;
  selecting: boolean;
  selected: boolean;
  /** The view has a select mode (memos, Trash) — offers ⋯ › Select. */
  canSelect: boolean;
  /** This memo's optimistic checkbox states (in-flight toggles), if any. */
  taskFlips: ReadonlyMap<number, boolean> | undefined;
  /** Text a held edit resumes with after a re-login. */
  resumeContent: string | undefined;
  /** A pin / trash / restore of this memo is in flight. */
  busy: boolean;
  /** Only here by the previous query's (stale) semantic ranking. */
  stale: boolean;
  /** Found by meaning alone: none of the query's words are in it. */
  related: boolean;
  /** Semantic search is on, so ⋯ (and a review card's row) offer Related memos. */
  relatable: boolean;
  /** The last pinned card (MemoSlot). */
  pinEnd: boolean;
  vtName: string | undefined;
  handlers: FeedHandlers;
  /** Daily review only: why the memo came back today. */
  reviewPick?: ReviewPick;
  /** Daily review only: the reader has seen this card today. */
  reviewSeen?: boolean;
  /** Still on its way to the server (the outbox). */
  sendState: SendState | undefined;
  /** An unsent memo the composer's draft keeps from going back into it. */
  recallBlocked: boolean;
}

/**
 * One memoized feed row. With `handlers` and `knownTags` held stable by App,
 * unrelated state changes (search keystrokes, toasts, dialogs, heartbeat
 * syncs) skip the entire feed — only rows whose memo or flags changed
 * re-render.
 */
export const FeedItem = reactMemo(function FeedItem({ memo, variant, knownTags, editing, savingEdit, editConflict, editDraft, selecting, selected, canSelect, taskFlips, resumeContent, busy, stale, related, relatable, pinEnd, vtName, handlers, reviewPick, reviewSeen, sendState, recallBlocked }: FeedItemProps) {
  // Only a memo with words has a vector to compare; one still on its way
  // to the server has none yet, and Trash is not searched.
  const showRelated = relatable && variant === "normal" && !sendState && memo.content.trim() !== "" ? () => handlers.related(memo) : undefined;
  return (
    <MemoSlot vtName={vtName} stale={stale} pinEnd={pinEnd}>
      <MemoCard
        memo={memo}
        variant={variant}
        knownTags={knownTags}
        editing={editing}
        savingEdit={savingEdit}
        editConflict={editConflict}
        editDraft={editDraft}
        selecting={selecting}
        selected={selected}
        related={related}
        pendingTaskFlips={taskFlips}
        resumeContent={resumeContent}
        onEditDraftChange={editing ? (content) => handlers.editDraftChange(memo.id, content) : undefined}
        onEditHandle={(handle, open) => handlers.editHandle(memo.id, handle, open)}
        onEditNotice={handlers.notice}
        busy={busy}
        onToggleSelect={(extend) => handlers.toggleSelect(memo, extend)}
        // An unsent card can't be picked: a long press on it must not
        // start (or restart) select mode with it.
        onSelect={canSelect && !sendState ? () => handlers.selectFrom(memo) : undefined}
        onStartEdit={() => handlers.startEdit(memo.id)}
        onCancelEdit={handlers.cancelEdit}
        onSaveEdit={(data) => handlers.saveEdit(memo, data)}
        onAcceptEditConflict={() => handlers.acceptEditConflict(memo.id)}
        onTogglePin={() => handlers.togglePin(memo)}
        onAddTag={() => handlers.addTag(memo)}
        onShowRelated={showRelated}
        onCopy={() => handlers.copy(memo)}
        onShare={() => handlers.share(memo)}
        onDelete={() => handlers.trash(memo)}
        onRestore={() => handlers.restore(memo)}
        onPurge={() => handlers.purge(memo)}
        onPickTag={handlers.pickTag}
        onOpenImage={handlers.openImage}
        onToggleTask={(lineKey, checked) => handlers.toggleTask(memo, lineKey, checked)}
        stampPrefix={reviewPick ? <ReviewContext pick={reviewPick} createdAt={memo.createdAt} /> : undefined}
        headMark={reviewPick ? <ReviewSeenMark seen={Boolean(reviewSeen)} /> : undefined}
        reviewActions={
          reviewPick
            ? ({ live, edit }) => (
                <ReviewActions
                  live={live}
                  createdAt={memo.createdAt}
                  pinned={Boolean(memo.pinnedAt)}
                  busy={busy}
                  onHide={() => handlers.hideFromReview(memo)}
                  onTogglePin={() => handlers.togglePin(memo)}
                  onEdit={edit}
                  onRelated={showRelated}
                />
              )
            : undefined
        }
        sendState={sendState}
        recallBlocked={recallBlocked}
        onTakeBack={() => handlers.takeBack(memo)}
        onRetrySend={() => handlers.retrySend(memo)}
        onDiscardUnsent={() => handlers.discardUnsent(memo)}
      />
    </MemoSlot>
  );
});
