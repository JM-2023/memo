import { Loader2, X } from "lucide-react";
import { useId, useMemo, useRef } from "react";
import { useBackdropDismiss } from "../hooks/useBackdropDismiss";
import { useModalA11y } from "../hooks/useModalA11y";
import { useCloseSignal, useOverlayExit } from "../hooks/useOverlayExit";
import type { SemanticSearchStatus } from "../hooks/useSemanticSearch";
import { dateFormat } from "../lib/dates";
import { NEARLY_SAME_SCORE } from "../lib/duplicates";
import { useI18n } from "../lib/i18n";
import { memoExcerpt, memoLabelLead } from "../lib/selection";
import { nearestMemos, RELATED_FLOOR, RELATED_LIMIT, type MemoVectors } from "../lib/semanticNeighbors";
import type { Memo } from "../lib/types";

interface RelatedMemosDialogProps {
  source: Memo;
  /** Per-memo vectors of the live index; null while it is not open. */
  vectors: MemoVectors | null;
  status: SemanticSearchStatus;
  /** The notebook as synced; only memos still here and out of Trash are offered. */
  memos: ReadonlyMap<string, Memo>;
  /** Brings a memo's card into view (after this dialog has gone). */
  onOpenMemo: (id: string) => void;
  /** The semantic search panel, for an engine that has stopped or is off. */
  onOpenSettings: () => void;
  onClose: () => void;
  /** Bumped by Back: leave as the ✕ would. */
  closeSignal?: number;
}

/**
 * The memos closest in meaning to one memo, from the vectors semantic search
 * already keeps on this device — no model run, no request. Opened from a
 * card's ⋯ (or a Daily review card's own row); picking one closes the sheet
 * and brings that memo's card into view.
 */
export function RelatedMemosDialog({ source, vectors, status, memos, onOpenMemo, onOpenSettings, onClose, closeSignal }: RelatedMemosDialogProps) {
  const { locale, tr } = useI18n();
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const callbacksRef = useRef({ onClose, onOpenMemo, onOpenSettings });
  callbacksRef.current = { onClose, onOpenMemo, onOpenSettings };
  const overlayRef = useModalA11y<HTMLDivElement>({ onEscape: requestClose, initialFocusRef: closeButtonRef });
  const { closing, closingRef, leave } = useOverlayExit(overlayRef);
  const backdrop = useBackdropDismiss(requestClose);
  useCloseSignal(closeSignal, requestClose);

  function requestClose() {
    if (closingRef.current) return;
    leave(() => callbacksRef.current.onClose());
  }

  const neighbors = useMemo(() => {
    if (!vectors) return null;
    return nearestMemos(vectors, source.id, {
      limit: RELATED_LIMIT,
      floor: RELATED_FLOOR,
      accept: (id) => {
        const memo = memos.get(id);
        return Boolean(memo && !memo.deletedAt);
      }
    });
  }, [vectors, source.id, memos]);

  const lead = memoLabelLead(source.content);
  const dayFormat = dateFormat(locale, { year: "numeric", month: "short", day: "numeric" });

  function waiting(text: string) {
    return (
      <p className="related-state" role="status">
        <Loader2 size={15} className="spin" aria-hidden="true" />
        <span>{text}</span>
      </p>
    );
  }

  function settingsLine(text: string) {
    return (
      <div className="related-state">
        <p role="status">{text}</p>
        <button type="button" className="ghost-button" onClick={() => leave(() => callbacksRef.current.onOpenSettings())}>
          {tr("Open semantic search", "打开语义搜索")}
        </button>
      </div>
    );
  }

  let body;
  if (status === "error") {
    body = settingsLine(tr("Semantic search has stopped, so related memos can’t be found right now.", "语义搜索已停止，暂时找不到相关笔记。"));
  } else if (status === "off" || status === "model-missing") {
    body = settingsLine(tr("Related memos come from semantic search. Turn it on to see them.", "相关笔记来自语义搜索，开启后即可查看。"));
  } else if (!vectors) {
    body = waiting(tr("Opening the search index…", "正在打开搜索索引…"));
  } else if (!neighbors) {
    body = waiting(
      status === "indexing"
        ? tr("Still reading your notebook. This memo hasn’t been read yet.", "仍在读取笔记，这条还没读到。")
        : tr("This memo hasn’t been read yet. It will be in a moment.", "这条笔记还没读到，稍等片刻。")
    );
  } else if (neighbors.length === 0) {
    body = (
      <p className="related-state" role="status">
        {tr("Nothing close in meaning yet.", "还没有意思相近的笔记。")}
      </p>
    );
  } else {
    body = (
      <ul className="related-list">
        {neighbors.map((neighbor, index) => {
          const memo = memos.get(neighbor.id)!;
          const day = dayFormat.format(new Date(memo.createdAt));
          return (
            <li key={neighbor.id} style={{ animationDelay: `${Math.min(index, 5) * 0.03}s` }}>
              <button type="button" className="related-row" onClick={() => leave(() => callbacksRef.current.onOpenMemo(neighbor.id))}>
                <span className="related-excerpt">{memoExcerpt(memo.content)}</span>
                <span className="related-meta">
                  <time dateTime={memo.createdAt}>{day}</time>
                  {neighbor.score >= NEARLY_SAME_SCORE ? <span className="related-same">{tr("Nearly the same", "几乎相同")}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div
      ref={overlayRef}
      className={`overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      {...backdrop}
    >
      <div className="confirm-card related-card" onClick={(event) => event.stopPropagation()}>
        <header className="bulk-tag-head related-head">
          <div>
            <h2 id={titleId}>{tr("Related memos", "相关笔记")}</h2>
            <p>{lead ? tr(`Close in meaning to “${lead}”`, `与“${lead}”意思相近`) : tr("Close in meaning to this memo", "与这条笔记意思相近")}</p>
          </div>
          <button ref={closeButtonRef} type="button" className="icon-button bulk-tag-close" onClick={requestClose} aria-label={tr("Close", "关闭")}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <div className="related-body scroll-edges">{body}</div>
      </div>
    </div>
  );
}
