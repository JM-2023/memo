import { Eye, EyeOff } from "lucide-react";
import { forwardRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "../lib/i18n";
import { PASSCODE_MAX } from "../lib/passcodeRules";
import { useTip } from "./Tip";

interface PasscodeFieldProps {
  id?: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  /** What a password manager should offer: the saved passcode, or to save a new one. */
  autoComplete: "current-password" | "new-password" | "off";
  /** The accessible name, where no <label> names the field. */
  ariaLabel?: string;
  placeholder?: string;
  enterKeyHint?: "go" | "next" | "done";
  invalid?: boolean;
  describedBy?: string;
  readOnly?: boolean;
  /** The sign-in screen's field: taller, with room for its submit inside. */
  large?: boolean;
  /** Readable from the start: a recovery code is copied from paper, not remembered. */
  startShown?: boolean;
  /** Sits inside the field after the show/hide toggle (the sign-in arrow). */
  trailing?: ReactNode;
  /** Caps Lock as this field's last key event saw it; false once it loses focus. */
  onCapsLock?: (on: boolean) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
}

/**
 * One passcode field, as every form that asks for one uses it: a real password input (so password managers fill and save it),
 * with a show/hide toggle. The toggle keeps focus in the field when pressed,
 * so the caret stays and a phone keyboard stays up.
 */
export const PasscodeField = forwardRef<HTMLInputElement, PasscodeFieldProps>(function PasscodeField(
  {
    id,
    name,
    value,
    onChange,
    autoComplete,
    ariaLabel,
    placeholder,
    enterKeyHint,
    invalid,
    describedBy,
    readOnly,
    large,
    startShown = false,
    trailing,
    onCapsLock,
    onBlur
  },
  ref
) {
  const { tr } = useI18n();
  const tip = useTip();
  const [shown, setShown] = useState(startShown);

  function readCaps(event: KeyboardEvent<HTMLInputElement>) {
    if (onCapsLock && typeof event.getModifierState === "function") onCapsLock(event.getModifierState("CapsLock"));
  }

  return (
    <div className={`pw-field${large ? " is-large" : ""}`} data-invalid={invalid || undefined}>
      <input
        ref={ref}
        id={id}
        name={name}
        className="pw-input"
        type={shown ? "text" : "password"}
        value={value}
        maxLength={PASSCODE_MAX}
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint={enterKeyHint}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={readCaps}
        onKeyUp={readCaps}
        onBlur={(event) => {
          onCapsLock?.(false);
          onBlur?.(event);
        }}
      />
      <button
        type="button"
        className="pw-reveal"
        aria-label={tr("Show passcode", "显示密码")}
        aria-pressed={shown}
        aria-controls={id}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setShown((value) => !value)}
        {...tip.bind(() => ({ text: shown ? tr("Hide passcode", "隐藏密码") : tr("Show passcode", "显示密码") }))}
      >
        {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
      {trailing}
    </div>
  );
});
