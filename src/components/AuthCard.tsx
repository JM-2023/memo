import { ArrowRight, Loader2, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { useI18n } from "../lib/i18n";
import { PasscodeField } from "./PasscodeField";

/** A refused entry shakes the card; a repeat refusal restarts the shake. */
function shakeCard(card: HTMLElement | null, reducedMotion: boolean) {
  try {
    navigator.vibrate?.([12, 40, 12]);
  } catch {
    // Haptics are a courtesy.
  }
  if (!card || reducedMotion) return;
  card.classList.remove("shake");
  void card.offsetWidth;
  card.classList.add("shake");
  const clear = (event: AnimationEvent) => {
    if (event.target !== card || event.animationName !== "shake") return;
    card.classList.remove("shake");
    card.removeEventListener("animationend", clear);
  };
  card.addEventListener("animationend", clear);
}

export interface AuthCardState {
  cardRef: RefObject<HTMLElement | null>;
  fieldRef: RefObject<HTMLInputElement | null>;
  busy: boolean;
  busyRef: RefObject<boolean>;
  error: string | null;
  setError: (message: string | null) => void;
  capsLock: boolean;
  setCapsLock: (on: boolean) => void;
  fail: (message: string) => void;
  run: (work: () => Promise<void>, onError: (cause: unknown) => void) => Promise<void>;
}

/** What every step in front of the notebook shares: one thing in flight, one refusal said, one field in focus. */
export function useAuthCard(): AuthCardState {
  const reducedMotion = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  /** Says why, shakes the card and selects the entry, so the next key replaces it. */
  function fail(message: string) {
    setError(message);
    shakeCard(cardRef.current, reducedMotion);
    const field = fieldRef.current;
    if (field) {
      field.focus({ preventScroll: true });
      field.select();
    }
  }

  async function run(work: () => Promise<void>, onError: (cause: unknown) => void) {
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } catch (cause) {
      busyRef.current = false;
      setBusy(false);
      onError(cause);
      return;
    }
    busyRef.current = false;
    setBusy(false);
  }

  return { cardRef, fieldRef, busy, busyRef, error, setError, capsLock, setCapsLock, fail, run };
}

interface AuthCardProps {
  card: AuthCardState;
  title: string;
  /** What the line says at rest; a refusal or Caps Lock takes its place. */
  line: string;
  /** What it says while busy. */
  busyLine?: string;
  /** Keys the words, so a step change slides them in: 1 forward, -1 back, 0 in place. */
  step: string;
  stepDir: number;
  /** The mark glided in from the boot splash, so it doesn't pop in a second time. */
  markCarried?: boolean;
  /** Room for a paragraph, a list or a recovery code under the line. */
  wide?: boolean;
  children?: ReactNode;
}

/** The card in front of the notebook: the mark, a title, one line that says what is going on, and the step's own controls. */
export function AuthCard({ card, title, line, busyLine, step, stepDir, markCarried = false, wide = false, children }: AuthCardProps) {
  const { tr } = useI18n();
  const { busy, error, capsLock } = card;
  const saidBusy = busy && busyLine ? busyLine : null;
  const capsLine = capsLock ? tr("Caps Lock is on.", "大写锁定已打开") : null;
  const lineTone = !saidBusy && error ? " is-error" : !saidBusy && capsLine ? " is-caps" : "";
  // Keyed by step: a step change slides its words in (forward or back); an
  // error, Caps Lock or busy line swaps in place.
  const stepClass = stepDir > 0 ? "auth-step dir-fwd" : stepDir < 0 ? "auth-step dir-back" : "auth-step";
  return (
    <div className={`login-screen${markCarried ? " carries-mark" : ""}`}>
      <section ref={card.cardRef} className={`auth-card${wide ? " is-wide" : ""}`} aria-label={title} aria-busy={busy || undefined}>
        <div className="auth-brand">
          <div className="auth-mark">
            <NotebookPen size={26} aria-hidden="true" />
          </div>
          <h1>
            <span key={step} className={stepClass}>
              {title}
            </span>
          </h1>
          <p
            id="auth-line"
            className={`auth-line${lineTone}`}
            role={error && !saidBusy ? "alert" : "status"}
            aria-live={error && !saidBusy ? "assertive" : "polite"}
            aria-atomic="true"
          >
            <span key={step} className={stepClass}>
              {saidBusy ?? error ?? capsLine ?? line}
            </span>
          </p>
        </div>
        {children}
      </section>
    </div>
  );
}

interface AuthEntryProps {
  card: AuthCardState;
  /** A passcode that exists, one being chosen, or a recovery code. */
  kind: "current" | "new" | "code";
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  /** More steps follow, so the phone keyboard's key says Next. */
  more?: boolean;
}

/** The card's one field with its arrow inside it. */
export function AuthEntry({ card, kind, value, onChange, onSubmit, submitLabel, more = false }: AuthEntryProps) {
  const { tr } = useI18n();
  const isCode = kind === "code";
  const name = isCode ? tr("Recovery code", "恢复码") : tr("Passcode", "密码");
  const { fieldRef } = card;

  // The field is the whole screen's purpose: it takes focus at once, and again
  // where a code's field gives way to a passcode's. (A phone raises its
  // keyboard only where the browser allows it.)
  useEffect(() => {
    fieldRef.current?.focus({ preventScroll: true });
  }, [fieldRef, isCode]);

  return (
    // A password manager submitting the form counts as the arrow.
    <form
      className="auth-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {/* Password-only forms save more reliably with a fixed account name. */}
      {isCode ? null : <input type="text" name="username" autoComplete="username" value="MEMO" readOnly hidden />}
      <PasscodeField
        key={isCode ? "code" : "passcode"}
        ref={card.fieldRef}
        id="auth-passcode"
        name={isCode ? "recovery-code" : "password"}
        large
        startShown={isCode}
        value={value}
        onChange={(next) => {
          onChange(next);
          card.setError(null);
        }}
        autoComplete={isCode ? "off" : kind === "new" ? "new-password" : "current-password"}
        ariaLabel={name}
        placeholder={name}
        enterKeyHint={more ? "next" : "go"}
        invalid={Boolean(card.error)}
        describedBy="auth-line"
        readOnly={card.busy}
        onCapsLock={isCode ? undefined : card.setCapsLock}
        trailing={
          <button
            type="submit"
            className={`pw-submit${card.busy ? " is-busy" : ""}`}
            disabled={card.busy || !value}
            aria-label={submitLabel}
            onMouseDown={(event) => event.preventDefault()}
          >
            <span className="busy-icon" data-busy={card.busy || undefined}>
              <ArrowRight size={18} aria-hidden="true" />
              <Loader2 size={18} className="spin" aria-hidden="true" />
            </span>
          </button>
        }
      />
    </form>
  );
}
