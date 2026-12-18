import { ArrowRight, Loader2, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { useI18n } from "../lib/i18n";
import { passcodeIssueText, passcodeRuleText } from "../lib/passcodeCopy";
import { passcodeIssue } from "../lib/passcodeRules";
import { PasscodeField } from "./PasscodeField";
import { DEMO_MODE, DEMO_PASSCODE } from "../lib/demo";

interface LoginScreenProps {
  needsSetup: boolean;
  /** False on a public host, where the first passcode comes from the deployment. */
  setupAllowed?: boolean;
  /**
   * The mark glided in from the boot splash (a view transition, App's
   * runInitialBoot), so the card's own mark doesn't pop in a second time.
   */
  markCarried?: boolean;
  onLogin: (passcode: string) => Promise<void>;
  onSetup: (passcode: string) => Promise<void>;
}

type SetupStep = "enter" | "confirm";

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

/**
 * Passcode gate. Login asks once; first-run setup asks twice (enter, then
 * confirm) in the same field. Nothing behind the gate is fetched until a
 * session cookie exists.
 */
export function LoginScreen({ needsSetup, setupAllowed = true, markCarried = false, onLogin, onSetup }: LoginScreenProps) {
  const { errorMessage, tr } = useI18n();
  const reducedMotion = useReducedMotion();
  // The public demo's passcode is no secret: it is filled in and said.
  const [value, setValue] = useState(DEMO_MODE && !needsSetup ? DEMO_PASSCODE : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [step, setStep] = useState<SetupStep>("enter");
  const [stepDir, setStepDir] = useState(0);
  const [firstPasscode, setFirstPasscode] = useState("");
  const cardRef = useRef<HTMLElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    // The field is the whole screen's purpose: it takes focus at once. (A
    // phone raises its keyboard only where the browser allows it.)
    fieldRef.current?.focus({ preventScroll: true });
  }, []);

  function goTo(next: SetupStep) {
    setStep(next);
    setStepDir(next === "confirm" ? 1 : -1);
    setValue("");
  }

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

  function submit() {
    if (busyRef.current || !value) return;
    setError(null);
    if (!needsSetup) {
      void run(
        () => onLogin(value),
        (cause) => fail(errorMessage(cause, "Couldn’t sign in. Try again.", "登录失败，请重试"))
      );
      return;
    }
    if (step === "enter") {
      const issue = passcodeIssue(value);
      if (issue) {
        fail(passcodeIssueText(issue, tr));
        return;
      }
      setFirstPasscode(value);
      goTo("confirm");
      return;
    }
    if (value !== firstPasscode) {
      setFirstPasscode("");
      goTo("enter");
      fail(tr("The passcodes didn’t match. Start again.", "两次输入不一致，请重新设置"));
      return;
    }
    void run(
      () => onSetup(value),
      (cause) => {
        setFirstPasscode("");
        goTo("enter");
        fail(errorMessage(cause, "Couldn’t set the passcode. Try again.", "设置失败，请重试"));
      }
    );
  }

  const title = needsSetup ? (step === "enter" ? tr("Create an access passcode", "创建访问密码") : tr("Enter it again to confirm", "再次输入确认")) : "MEMO";
  // While the passcode is checked and the first page loads, say so.
  const busyLine = busy ? (needsSetup ? tr("Saving your passcode…", "正在保存密码…") : tr("Unlocking…", "正在解锁…")) : null;
  const restLine = needsSetup
    ? step === "enter"
      ? passcodeRuleText(tr)
      : tr("Enter the same passcode one more time.", "请再输入一次刚才的密码")
    : DEMO_MODE
      ? tr(`Demo notebook — the passcode is “${DEMO_PASSCODE}”.`, `演示笔记本，密码是“${DEMO_PASSCODE}”。`)
      : tr("Enter your passcode to unlock your memos.", "输入密码解锁你的笔记");
  const capsLine = capsLock ? tr("Caps Lock is on.", "大写锁定已打开") : null;
  const subtitle = busyLine ?? error ?? capsLine ?? restLine;
  const lineTone = !busyLine && error ? " is-error" : !busyLine && capsLine ? " is-caps" : "";
  const submitLabel = needsSetup
    ? step === "enter"
      ? tr("Next", "下一步")
      : tr("Create passcode", "创建密码")
    : tr("Unlock", "解锁");

  // Keyed by step: a step change slides its words in (forward or back); an
  // error, Caps Lock or busy line swaps in place.
  const stepClass = stepDir > 0 ? "auth-step dir-fwd" : stepDir < 0 ? "auth-step dir-back" : "auth-step";
  const screenClass = `login-screen${markCarried ? " carries-mark" : ""}`;

  if (needsSetup && !setupAllowed) {
    // No field: setup on a public host can only fail, so say where the
    // passcode comes from instead.
    return (
      <div className={screenClass}>
        <section className="auth-card setup-blocked" aria-labelledby="setup-blocked-title">
          <div className="auth-brand">
            <div className="auth-mark">
              <NotebookPen size={26} aria-hidden="true" />
            </div>
            <h1 id="setup-blocked-title">{tr("Set the passcode at deploy time", "在部署时设置密码")}</h1>
            <p>
              {tr(
                "This MEMO is on a public address, so its first passcode can’t be created here.",
                "这个 MEMO 部署在公网地址上，不能在这里创建首个密码。"
              )}
            </p>
          </div>
          <ol className="setup-steps">
            <li>
              {tr("Hash a passcode:", "生成密码哈希：")} <code>
                npm run hash-password -- <span>"&lt;passcode&gt;"</span>
              </code>
            </li>
            <li>
              {tr("Store the output:", "保存输出结果：")} <code>npx wrangler pages secret put APP_PASSWORD_HASH</code>
            </li>
            <li>{tr("Redeploy, then reload this page.", "重新部署，然后刷新本页。")}</li>
          </ol>
        </section>
      </div>
    );
  }

  return (
    <div className={screenClass}>
      <section ref={cardRef} className="auth-card" aria-label={title} aria-busy={busy || undefined}>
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
            role={error && !busyLine ? "alert" : "status"}
            aria-live={error && !busyLine ? "assertive" : "polite"}
            aria-atomic="true"
          >
            <span key={step} className={stepClass}>
              {subtitle}
            </span>
          </p>
        </div>

        {/* A password manager submitting the form counts as the arrow. */}
        <form
          className="auth-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {/* Password-only forms save more reliably with a fixed account name. */}
          <input type="text" name="username" autoComplete="username" value="MEMO" readOnly hidden />
          <PasscodeField
            ref={fieldRef}
            id="auth-passcode"
            name="password"
            large
            value={value}
            onChange={(next) => {
              setValue(next);
              setError(null);
            }}
            autoComplete={needsSetup ? "new-password" : "current-password"}
            ariaLabel={tr("Passcode", "密码")}
            placeholder={tr("Passcode", "密码")}
            enterKeyHint={needsSetup && step === "enter" ? "next" : "go"}
            invalid={Boolean(error)}
            describedBy="auth-line"
            readOnly={busy}
            onCapsLock={setCapsLock}
            trailing={
              <button
                type="submit"
                className={`pw-submit${busy ? " is-busy" : ""}`}
                disabled={busy || !value}
                aria-label={submitLabel}
                onMouseDown={(event) => event.preventDefault()}
              >
                <span className="busy-icon" data-busy={busy || undefined}>
                  <ArrowRight size={18} aria-hidden="true" />
                  <Loader2 size={18} className="spin" aria-hidden="true" />
                </span>
              </button>
            }
          />
        </form>
      </section>
    </div>
  );
}
