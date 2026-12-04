import { Hash, Loader2, Tags, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { boopCard, useBackdropDismiss } from "../hooks/useBackdropDismiss";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { useModalA11y } from "../hooks/useModalA11y";
import { nudgeRefusal, useCloseSignal, useOverlayExit } from "../hooks/useOverlayExit";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { MEMO_TAG_BATCH_CHUNK } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { isValidTagPath } from "../lib/tags";

interface BulkTagDialogProps {
  /** Memos the tag will land on; 0 keeps the sheet inert. */
  selectedCount: number;
  /** "selection" is select mode's batch, "memo" one card's ⋯ menu. */
  scope?: "selection" | "memo";
  knownTags: string[];
  /** Tags the single target already carries — applying one would be a no-op. */
  ownedTags?: string[];
  /**
   * Tags the nearest tagged memos carry (semantic search's vectors, on this
   * device), strongest first: they lead the chips and the empty field's note
   * names them. Empty when there are none to offer.
   */
  recommendedTags?: readonly string[];
  /** Performs the requests but defers the visual commit until the dialog exits. */
  onApply: (tag: string) => Promise<boolean>;
  /** Cancelled after the exit animation. */
  onDismiss: () => void;
  /** Successful request batch, called after the exit animation. */
  onApplied: () => void;
  /** Settled/total while a large selection spans several requests. */
  progress?: { done: number; total: number } | null;
  /** Bumped by Back: leave as Cancel would (held while the tag is going on). */
  closeSignal?: number;
}

const NO_OWNED_TAGS: string[] = [];

function normalizeTag(value: string): string {
  return value.trim().replace(/^#+/, "");
}

/**
 * A focused tag picker, shared by select mode's batch and a single card's ⋯
 * menu. Network work happens while the sheet is present; the parent commits
 * changed cards only after its exit has finished, giving the feed transition a
 * clean second beat instead of animating behind the overlay.
 */
export function BulkTagDialog({
  selectedCount,
  scope = "selection",
  knownTags,
  ownedTags = NO_OWNED_TAGS,
  recommendedTags = NO_OWNED_TAGS,
  onApply,
  onDismiss,
  onApplied,
  progress = null,
  closeSignal
}: BulkTagDialogProps) {
  const { count, formatNumber, tr } = useI18n();
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLLabelElement>(null);
  const dismissRef = useRef(onDismiss);
  const appliedRef = useRef(onApplied);
  dismissRef.current = onDismiss;
  appliedRef.current = onApplied;

  const tag = normalizeTag(value);
  const error = tag && !isValidTagPath(tag) ? tr("Use letters, numbers, _, -, · and / between levels.", "标签可使用文字、数字、_、-、·，层级之间用 /。") : null;
  const exact = knownTags.includes(tag);
  const owned = useMemo(() => new Set(ownedTags), [ownedTags]);
  // A tag the target already carries is worth neither a suggestion nor a
  // request: appending it is a no-op the user would read as a failure.
  const alreadyOwned = Boolean(tag) && owned.has(tag);
  const recommended = useMemo(() => recommendedTags.filter((item) => !owned.has(item)), [recommendedTags, owned]);
  const suggestions = useMemo(() => {
    const query = normalizeTag(value).toLocaleLowerCase();
    const matches = (item: string) => !owned.has(item) && (!query || item.toLocaleLowerCase().includes(query));
    const lead = recommended.filter(matches);
    const leading = new Set(lead);
    return [...lead, ...knownTags.filter((item) => !leading.has(item) && matches(item))].slice(0, 8);
  }, [knownTags, owned, recommended, value]);
  // Typed (or picked) input isn't thrown away by a stray tap on the backdrop,
  // a sheet pulled down or Back; Esc, Cancel and ✕ still close.
  const dirtyRef = useRef(false);
  dirtyRef.current = value.trim().length > 0;
  const overlayRef = useModalA11y<HTMLDivElement>({
    onEscape: requestDismiss,
    escapeDisabled: submitting,
    initialFocusRef: inputRef
  });
  const { closing, closingRef, leave } = useOverlayExit(overlayRef);
  useKeyboardInset(overlayRef);
  const backdrop = useBackdropDismiss(requestDismiss, { resist: () => dirtyRef.current });
  useCloseSignal(closeSignal, requestBack);

  const canSubmit = selectedCount > 0 && Boolean(tag) && !error && !alreadyOwned && !submitting && !closing;
  // Only a selection spanning several requests counts its progress.
  const reserveTotal = progress ? progress.total : scope === "selection" && selectedCount > MEMO_TAG_BATCH_CHUNK ? selectedCount : 0;
  const noteKey = error
    ? "validation-error"
    : applyError
      ? "apply-error"
      : tag
        ? `${alreadyOwned ? "owned" : exact ? "existing" : "new"}:${tag}`
        : "empty";

  function requestDismiss() {
    if (submitting || closingRef.current) return;
    leave(() => dismissRef.current());
  }

  /** Back is a stray dismissal too: a draft (or busy work) stays, and the card says so. */
  function requestBack() {
    if (closingRef.current) return;
    if (dirtyRef.current || submitting) boopCard(overlayRef.current);
    else requestDismiss();
  }

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /** A refused Enter (nothing to add, or a tag it can't take) nudges the field — see PromptDialog. */
  function refuse() {
    if (submitting || closingRef.current) return;
    nudgeRefusal(fieldRef.current, reducedMotion);
  }

  async function submit() {
    if (!canSubmit) {
      refuse();
      return;
    }
    setApplyError(null);
    setSubmitting(true);
    let exitsBusy = false;
    try {
      const settled = await onApply(tag);
      if (settled) {
        // Keep the settled busy presentation through modal-out. Dropping back
        // to the editable form during those final 160ms creates a visible
        // label/button flash and briefly re-enables controls under the exit.
        exitsBusy = true;
        leave(() => appliedRef.current());
      } else {
        setApplyError(tr("Couldn’t add the tag. Check your connection and try again.", "添加标签失败，请检查网络后重试。"));
      }
    } catch {
      setApplyError(tr("Couldn’t add the tag. Check your connection and try again.", "添加标签失败，请检查网络后重试。"));
    } finally {
      if (!exitsBusy) setSubmitting(false);
    }
  }

  return (
    <div
      ref={overlayRef}
      className={`overlay bulk-tag-overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={scope === "memo" ? tr("Add tag to this memo", "为这条笔记添加标签") : tr("Add tag to selected memos", "为所选笔记添加标签")}
      aria-busy={submitting || undefined}
      tabIndex={-1}
      {...backdrop}
    >
      <div className="confirm-card bulk-tag-card" onClick={(event) => event.stopPropagation()}>
        <header className="bulk-tag-head">
          <div>
            <h2>{tr("Add a tag", "添加标签")}</h2>
            <p>
              {scope === "memo"
                ? tr("Apply one tag to this memo.", "为这条笔记添加一个标签。")
                : tr(`Apply one tag to ${count(selectedCount, "memo")}.`, `为已选的 ${count(selectedCount, "memo")} 添加同一个标签。`)}
            </p>
          </div>
          <button type="button" className="icon-button bulk-tag-close" onClick={requestDismiss} disabled={submitting} aria-label={tr("Close", "关闭")}>
            <X size={17} aria-hidden="true" />
          </button>
        </header>

        <form
          className="bulk-tag-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label ref={fieldRef} className={`bulk-tag-field${error || applyError ? " is-error" : ""}`}>
            <Hash size={16} aria-hidden="true" />
            <input
              ref={inputRef}
              aria-label={tr("Tag", "标签")}
              value={value}
              placeholder={tr("project/alpha", "项目/阶段")}
              spellCheck={false}
              autoComplete="off"
              disabled={submitting || closing}
              aria-invalid={Boolean(error || applyError) || undefined}
              onChange={(event) => {
                setValue(event.target.value);
                setApplyError(null);
              }}
              onKeyDown={(event) => {
                // A disabled Add tag skips Enter's implicit submission, so
                // the refusal is answered here.
                if (event.key === "Enter" && !event.nativeEvent.isComposing && !canSubmit) refuse();
              }}
            />
          </label>

          <div className="bulk-tag-note" aria-live="polite">
            {error ? (
              <span key={noteKey} className="is-error" role="alert">
                {error}
              </span>
            ) : applyError ? (
              <span key={noteKey} className="is-error" role="alert">
                {applyError}
              </span>
            ) : alreadyOwned ? (
              // Only reachable with `ownedTags`, which today means memo scope.
              <span key={noteKey}>
                {tr("Already on this memo", "笔记中已有")} · <strong>#{tag}</strong>
              </span>
            ) : tag ? (
              <span key={noteKey}>
                {exact ? tr("Existing tag", "已有标签") : tr("New tag", "新标签")} · <strong>#{tag}</strong>
              </span>
            ) : recommended.length > 0 ? (
              // Said in words, so the chips that lead below need no badge.
              <span key={`${noteKey}:${recommended.join(",")}`}>
                {tr("Similar memos use ", "相似的笔记常用 ")}
                {recommended.map((item, index) => (
                  <Fragment key={item}>
                    {index > 0 ? tr(", ", "、") : null}
                    <strong>#{item}</strong>
                  </Fragment>
                ))}
                {tr(".", "")}
              </span>
            ) : (
              <span key={noteKey}>{tr("Choose an existing tag or type a new one.", "选择已有标签，或输入一个新标签。")}</span>
            )}
          </div>

          <div className={`bulk-tag-suggestions-shell${suggestions.length > 0 ? " is-open" : ""}`} aria-hidden={suggestions.length === 0 || undefined}>
            <div className="bulk-tag-suggestions" role="group" aria-label={tr("Tag suggestions", "标签建议")}>
              {suggestions.map((item, index) => (
                <button
                  key={item}
                  type="button"
                  className={`${item === tag ? "is-active" : ""}${recommended.includes(item) ? " is-recommended" : ""}`.trim() || undefined}
                  style={{ animationDelay: `${Math.min(index, 5) * 0.015}s` }}
                  disabled={submitting || closing}
                  onClick={() => {
                    setValue(item);
                    inputRef.current?.focus();
                  }}
                >
                  #{item}
                </button>
              ))}
            </div>
          </div>

          <footer className="bulk-tag-actions">
            <button type="button" className="ghost-button" onClick={requestDismiss} disabled={submitting}>
              {tr("Cancel", "取消")}
            </button>
            <button type="submit" className={`accent-button bulk-tag-submit${submitting ? " is-busy" : ""}`} disabled={!canSubmit}>
              {/* The icon's cell turns into the spinner — on the same held-back
                  beat as the label (app.css, "busy-swap"). */}
              <span className="busy-icon" data-busy={submitting || undefined} aria-hidden="true">
                <Tags size={15} />
                <Loader2 size={15} className="spin" />
              </span>
              {/* Idle and busy labels share one cell, and a selection that
                  will count its chunks reserves the widest count up front,
                  so the button never grows mid-run and slides Cancel. */}
              <span className="busy-swap">
                <span aria-hidden={submitting || undefined}>{tr("Add tag", "添加标签")}</span>
                <span aria-hidden={!submitting || undefined}>
                  {progress
                    ? tr(`Adding… ${formatNumber(progress.done)}/${formatNumber(progress.total)}`, `添加中… ${formatNumber(progress.done)}/${formatNumber(progress.total)}`)
                    : tr("Adding…", "添加中…")}
                </span>
                {reserveTotal > 0 ? (
                  <span aria-hidden="true">
                    {tr(`Adding… ${formatNumber(reserveTotal)}/${formatNumber(reserveTotal)}`, `添加中… ${formatNumber(reserveTotal)}/${formatNumber(reserveTotal)}`)}
                  </span>
                ) : null}
              </span>
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
