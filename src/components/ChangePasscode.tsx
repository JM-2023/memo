import { Check, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { boopCard, useBackdropDismiss } from "../hooks/useBackdropDismiss";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { useModalA11y } from "../hooks/useModalA11y";
import { nudgeRefusal, useCloseSignal, useOverlayExit } from "../hooks/useOverlayExit";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { ApiError, AuthRequiredError, changePassword, verifyPasscode } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { DONE_HOLD_MS } from "../lib/motion";
import { passcodeIssueText, passcodeRuleText } from "../lib/passcodeCopy";
import { passcodeIssue } from "../lib/passcodeRules";
import { PasscodeField } from "./PasscodeField";

interface ChangePasscodeProps {
  onClose: () => void;
  onDone: () => void;
  onAuthLost: () => void;
  /** Bumped by Back: leave as Cancel would (held while busy or while anything is typed). */
  closeSignal?: number;
}

type Field = "current" | "next" | "confirm";
const FIELDS: Field[] = ["current", "next", "confirm"];

type Values = Record<Field, string>;
type Flags = Record<Field, boolean>;

interface Note {
  text: string;
  tone: "error" | "ok" | "caps";
}

const EMPTY: Values = { current: "", next: "", confirm: "" };
const UNTOUCHED: Flags = { current: false, next: false, confirm: false };
const ALL_TOUCHED: Flags = { current: true, next: true, confirm: true };

const isWrongCurrent = (cause: unknown) => cause instanceof ApiError && cause.code === "WRONG_CURRENT_PASSCODE";

/**
 * Change passcode, as one form: current, new, and the new one again. Every
 * field is a real password input, so a password manager recognises the form
 * and offers to update what it saved. The current passcode is checked as
 * soon as the reader moves on from it, so a typo is caught before the new
 * one has been typed twice; the change itself checks it again.
 */
export function ChangePasscode({ onClose, onDone, onAuthLost, closeSignal }: ChangePasscodeProps) {
  const { errorMessage, tr } = useI18n();
  const reducedMotion = useReducedMotion();
  const [values, setValues] = useState<Values>(EMPTY);
  // A field is judged once the reader has left it (or pressed Change): a
  // half-typed new passcode is not "too short" yet.
  const [touched, setTouched] = useState<Flags>(UNTOUCHED);
  // The current passcode the server refused; the note goes once it is edited.
  const [refusedCurrent, setRefusedCurrent] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [capsIn, setCapsIn] = useState<Field | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const busyLook = busy || done;

  const titleId = useId();
  const leadId = useId();
  const baseId = useId();
  const fieldRefs: Record<Field, RefObject<HTMLInputElement | null>> = {
    current: useRef<HTMLInputElement>(null),
    next: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null)
  };
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const busyRef = useRef(false);
  const checkedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const doneTimerRef = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const authLostRef = useRef(onAuthLost);
  authLostRef.current = onAuthLost;
  const dirtyRef = useRef(false);
  dirtyRef.current = FIELDS.some((field) => values[field] !== "");

  const overlayRef = useModalA11y<HTMLDivElement>({
    onEscape: requestClose,
    escapeDisabled: busyLook,
    initialFocusRef: fieldRefs.current
  });
  const { closing, closingRef, leave } = useOverlayExit(overlayRef);
  useKeyboardInset(overlayRef);
  // Typed passcodes aren't thrown away by a stray tap on the backdrop, a
  // sheet pulled down or Back; Esc, Cancel still go.
  const backdrop = useBackdropDismiss(requestClose, { resist: () => dirtyRef.current });
  useCloseSignal(closeSignal, requestBack);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  function requestClose() {
    if (busyRef.current || closingRef.current) return;
    leave(() => closeRef.current());
  }

  function requestBack() {
    if (closingRef.current) return;
    if (dirtyRef.current || busyRef.current) boopCard(overlayRef.current);
    else requestClose();
  }

  function noteFor(field: Field, judged: Flags): Note | null {
    const { current, next, confirm } = values;
    if (field === "current") {
      if (refusedCurrent !== null && current === refusedCurrent) {
        return { text: tr("That’s not the current passcode.", "当前密码不正确"), tone: "error" };
      }
      return null;
    }
    if (field === "next") {
      const issue = next ? passcodeIssue(next) : null;
      // A space or a character outside the rule is wrong however much
      // follows, so it is said at once; length waits for the reader.
      if (issue === "PASSCODE_SPACE" || issue === "PASSCODE_CHARACTER") return { text: passcodeIssueText(issue, tr), tone: "error" };
      if (judged.next && issue) return { text: passcodeIssueText(issue, tr), tone: "error" };
      if (judged.next && next && next === current) {
        return { text: tr("That’s the current passcode. Choose a different one.", "这是当前密码，请换一个新密码"), tone: "error" };
      }
      return null;
    }
    if (!confirm || !next) return null;
    if (confirm === next) return { text: tr("The passcodes match.", "两次输入一致"), tone: "ok" };
    if (judged.confirm || confirm.length >= next.length) return { text: tr("The passcodes don’t match.", "两次输入不一致"), tone: "error" };
    return null;
  }

  function focusField(field: Field, refuse: boolean) {
    const input = fieldRefs[field].current;
    if (!input) return;
    input.focus();
    input.select();
    if (refuse) nudgeRefusal(input.closest<HTMLElement>(".pw-field"), reducedMotion);
  }

  /** Leaving the current field checks it, quietly unless it is wrong. */
  function checkCurrent() {
    const candidate = valuesRef.current.current;
    if (!candidate || busyRef.current || candidate === checkedRef.current) return;
    checkedRef.current = candidate;
    verifyPasscode(candidate).then(
      () => undefined,
      (cause: unknown) => {
        if (!mountedRef.current || busyRef.current) return;
        if (cause instanceof AuthRequiredError) {
          authLostRef.current();
          return;
        }
        if (isWrongCurrent(cause)) {
          if (valuesRef.current.current === candidate) setRefusedCurrent(candidate);
          return;
        }
        // Unreachable or failed: nothing is said now; Change checks it again.
        checkedRef.current = null;
      }
    );
  }

  async function submit() {
    if (busyRef.current || closingRef.current) return;
    setFormError(null);
    // Enter in a field moves on to the next empty one before anything is
    // judged; a press that skipped a field is refused there.
    const active = document.activeElement;
    const activeIndex = FIELDS.findIndex((field) => fieldRefs[field].current === active);
    const empty = FIELDS.find((field) => !values[field]);
    if (empty) {
      focusField(empty, activeIndex < 0 || FIELDS.indexOf(empty) <= activeIndex);
      return;
    }
    setTouched(ALL_TOUCHED);
    const wrong = FIELDS.find((field) => noteFor(field, ALL_TOUCHED)?.tone === "error");
    if (wrong) {
      focusField(wrong, true);
      return;
    }

    const { current, next } = values;
    busyRef.current = true;
    setBusy(true);
    let leaving = false;
    try {
      await changePassword(current, next);
      leaving = true;
      if (!mountedRef.current) return;
      // The button says it went through for a beat, then the dialog leaves.
      setDone(true);
      doneTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) leave(() => doneRef.current());
      }, DONE_HOLD_MS);
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        onAuthLost();
        return;
      }
      if (!mountedRef.current) return;
      if (isWrongCurrent(cause)) {
        setRefusedCurrent(current);
        checkedRef.current = current;
        window.setTimeout(() => focusField("current", true));
      } else {
        setFormError(errorMessage(cause, "Couldn’t change the passcode. Try again.", "修改失败，请重试"));
      }
    } finally {
      if (!leaving) {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  function setField(field: Field, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }));
    setFormError(null);
  }

  const labels: Record<Field, string> = {
    current: tr("Current passcode", "当前密码"),
    next: tr("New passcode", "新密码"),
    confirm: tr("New passcode again", "确认新密码")
  };
  const names: Record<Field, string> = { current: "current-password", next: "new-password", confirm: "confirm-password" };

  return (
    <div
      ref={overlayRef}
      className={`overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={leadId}
      aria-busy={busyLook || undefined}
      tabIndex={-1}
      {...backdrop}
    >
      <div className="confirm-card passcode-card" onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{tr("Change passcode", "修改密码")}</h2>
        <p id={leadId} className={formError ? "is-error" : undefined} role={formError ? "alert" : undefined}>
          {formError ?? tr("Your other signed-in devices will ask for the new passcode.", "修改后，其他已登录的设备需要输入新密码。")}
        </p>
        <form
          className="passcode-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {/* Password-only forms save more reliably with a fixed account name. */}
          <input type="text" name="username" autoComplete="username" value="MEMO" readOnly hidden />
          {FIELDS.map((field) => {
            const id = `${baseId}-${field}`;
            const noteId = `${id}-note`;
            const hintId = `${id}-hint`;
            const judged = noteFor(field, touched);
            const note = capsIn === field && judged?.tone !== "error" ? { text: tr("Caps Lock is on.", "大写锁定已打开"), tone: "caps" as const } : judged;
            return (
              <div key={field} className="passcode-row">
                {field === "next" ? (
                  // The rule stands under its label from the start, so every
                  // note row below a field opens empty and the three groups
                  // keep one rhythm.
                  <div className="passcode-label">
                    <label htmlFor={id}>{labels[field]}</label>
                    <p id={hintId} className="passcode-hint">
                      {passcodeRuleText(tr)}
                    </p>
                  </div>
                ) : (
                  <label htmlFor={id}>{labels[field]}</label>
                )}
                <PasscodeField
                  ref={fieldRefs[field]}
                  id={id}
                  name={names[field]}
                  value={values[field]}
                  onChange={(value) => setField(field, value)}
                  autoComplete={field === "current" ? "current-password" : "new-password"}
                  enterKeyHint={field === "confirm" ? "done" : "next"}
                  invalid={judged?.tone === "error"}
                  describedBy={field === "next" ? `${hintId} ${noteId}` : noteId}
                  readOnly={busyLook}
                  onCapsLock={(on) => setCapsIn((shown) => (on ? field : shown === field ? null : shown))}
                  onBlur={() => {
                    if (values[field]) setTouched((previous) => (previous[field] ? previous : { ...previous, [field]: true }));
                    if (field === "current") checkCurrent();
                  }}
                />
                {/* Always there, so a note arriving or leaving never moves
                    the fields below it. */}
                <p id={noteId} className={`passcode-note${note ? ` is-${note.tone}` : ""}`} aria-live="polite">
                  {note ? (
                    <span key={`${note.tone}:${note.text}`}>
                      {note.tone === "ok" ? <Check size={13} aria-hidden="true" /> : null}
                      {note.text}
                    </span>
                  ) : null}
                </p>
              </div>
            );
          })}
          <div className="confirm-actions">
            <button type="button" className="ghost-button" onClick={requestClose} disabled={busyLook}>
              {tr("Cancel", "取消")}
            </button>
            <button type="submit" className={`accent-button${busyLook ? " is-busy" : ""}`} disabled={busyLook}>
              <span className="busy-swap" data-done={done || undefined}>
                <span aria-hidden={busyLook || undefined}>{tr("Change passcode", "修改密码")}</span>
                <span aria-hidden={!busyLook || done || undefined}>
                  <Loader2 size={14} className="spin busy-spinner" aria-hidden="true" />
                  {tr("Changing…", "正在修改…")}
                </span>
                <span aria-hidden={!done || undefined}>
                  <Check size={14} className="busy-spinner" aria-hidden="true" />
                  {tr("Changed", "已修改")}
                </span>
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
