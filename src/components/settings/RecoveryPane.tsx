import { Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { nudgeRefusal } from "../../hooks/useOverlayExit";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { ApiError, AuthRequiredError, prepareRecoveryCode, type NewRecoveryCode } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { PasscodeField } from "../PasscodeField";
import { RecoveryCode } from "../RecoveryCode";
import { PaneHead, useSettingsPane } from "./SettingsShell";

interface RecoveryPaneProps {
  /** Back to Security. */
  onBack: () => void;
  /** The new code has taken the old one's place. */
  onRenewed?: () => void;
  onAuthLost: () => void;
}

/**
 * A fresh recovery code. The one in use can't be shown again (nothing keeps
 * it), so this makes another. It is shown before it takes over: were it the
 * other way round, a lost answer would leave the owner with a dead code and
 * no sight of the live one.
 */
export function RecoveryPane({ onBack, onRenewed, onAuthLost }: RecoveryPaneProps) {
  const { errorMessage, tr } = useI18n();
  const reducedMotion = useReducedMotion();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState<NewRecoveryCode | null>(null);
  /** The switch was asked for and no answer came: either code may be the live one. */
  const [unsure, setUnsure] = useState(false);
  const mountedRef = useRef(true);
  const leadId = useId();
  const fieldId = useId();
  const noteId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);

  useSettingsPane({
    locked: busy,
    // Leaving with the new code on screen takes one of its own buttons.
    holds: () => next !== null,
    step: () => {
      onBack();
      return true;
    }
  });

  useEffect(() => {
    mountedRef.current = true;
    fieldRef.current?.focus({ preventScroll: true });
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (next) doneButtonRef.current?.focus();
  }, [next]);

  async function submit() {
    if (busy) return;
    const refuse = (message: string | null) => {
      setError(message);
      fieldRef.current?.focus();
      fieldRef.current?.select();
      nudgeRefusal(fieldRef.current?.closest<HTMLElement>(".pw-field") ?? null, reducedMotion);
    };
    if (!passcode) {
      refuse(null);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const prepared = await prepareRecoveryCode(passcode);
      if (!mountedRef.current) return;
      setPasscode("");
      setNext(prepared);
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        onAuthLost();
        return;
      }
      if (!mountedRef.current) return;
      refuse(
        cause instanceof ApiError && cause.code === "WRONG_CURRENT_PASSCODE"
          ? tr("That’s not the current passcode.", "当前密码不正确")
          : errorMessage(cause, "Couldn’t make a new code. Try again.", "无法生成新的恢复码，请重试")
      );
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  /** The code is saved: put it in the old one's place. */
  async function activate() {
    if (!next || busy) return;
    setError(null);
    setBusy(true);
    try {
      await next.activate();
      onRenewed?.();
      if (mountedRef.current) onBack();
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        onAuthLost();
        return;
      }
      if (!mountedRef.current) return;
      if (!(cause instanceof ApiError) || cause.status === 0 || cause.status === 408 || cause.status >= 500) setUnsure(true);
      setError(errorMessage(cause, "Couldn’t switch to the new code. Try again.", "无法启用新的恢复码，请重试"));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <>
      <PaneHead
        title={next ? tr("Your new recovery code", "新的恢复码") : tr("New recovery code", "更换恢复码")}
        onBack={next ? undefined : onBack}
        backLabel={tr("Back to Security", "返回安全")}
        backDisabled={busy}
      />
      <div className="settings-body scroll-edges">
        <div className="passcode-card">
          <p id={leadId}>
            {next
              ? tr("Save it now; it won’t be shown again. The old code stops working once you confirm.", "请现在保存，之后不会再显示。确认后，旧的恢复码随即失效。")
              : tr(
                  "The recovery code opens your memos if you forget the passcode. A new one replaces the one you saved.",
                  "忘记密码时，恢复码可以打开你的笔记。生成新的之后，原来保存的那个会失效。"
                )}
          </p>
          {next ? (
            <>
              <RecoveryCode code={next.code} />
              <p className={`passcode-note${error ? " is-error" : ""}`} aria-live="polite">
                {error ? <span key={error}>{error}</span> : null}
              </p>
              {unsure ? (
                <p className="passcode-note">
                  <span>{tr("Keep both codes until this goes through: either one may be the one that works.", "成功之前请同时保留新旧两个恢复码，任何一个都可能是有效的。")}</span>
                </p>
              ) : null}
              <div className="confirm-actions">
                <button type="button" className="ghost-button" onClick={onBack} disabled={busy}>
                  {unsure ? tr("Close", "关闭") : tr("Keep the old code", "保留旧码")}
                </button>
                <button ref={doneButtonRef} type="button" className={`accent-button${busy ? " is-busy" : ""}`} disabled={busy} onClick={() => void activate()}>
                  {tr("I’ve saved it", "我已保存好")}
                </button>
              </div>
            </>
          ) : (
            <form
              className="passcode-form"
              aria-describedby={leadId}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <input type="text" name="username" autoComplete="username" value="MEMO" readOnly hidden />
              <div className="passcode-row">
                <label htmlFor={fieldId}>{tr("Passcode", "密码")}</label>
                <PasscodeField
                  ref={fieldRef}
                  id={fieldId}
                  name="current-password"
                  value={passcode}
                  onChange={(value) => {
                    setPasscode(value);
                    setError(null);
                  }}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  invalid={error !== null}
                  describedBy={noteId}
                  readOnly={busy}
                />
                <p id={noteId} className={`passcode-note${error ? " is-error" : ""}`} aria-live="polite">
                  {error ? <span key={error}>{error}</span> : null}
                </p>
              </div>
              <div className="confirm-actions">
                <button type="button" className="ghost-button" onClick={onBack} disabled={busy}>
                  {tr("Cancel", "取消")}
                </button>
                <button type="submit" className={`accent-button${busy ? " is-busy" : ""}`} disabled={busy}>
                  <span className="busy-swap">
                    <span aria-hidden={busy || undefined}>{tr("Make a new code", "生成新恢复码")}</span>
                    <span aria-hidden={!busy || undefined}>
                      <Loader2 size={14} className="spin busy-spinner" aria-hidden="true" />
                      {tr("Checking…", "正在核对…")}
                    </span>
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
