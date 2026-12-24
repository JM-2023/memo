import { NotebookPen } from "lucide-react";
import { useState } from "react";
import { DEMO_MODE, DEMO_PASSCODE } from "../lib/demo";
import { newRecoveryCode } from "../lib/e2ee";
import type { PasscodeKind } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { passcodeIssueText, passcodeRuleText } from "../lib/passcodeCopy";
import { passcodeIssue } from "../lib/passcodeRules";
import { AuthCard, AuthEntry, useAuthCard } from "./AuthCard";
import { RecoveryCode } from "./RecoveryCode";

interface LoginScreenProps {
  needsSetup: boolean;
  /** False on a public host, where the first passcode comes from the deployment. */
  setupAllowed?: boolean;
  /**
   * The mark glided in from the boot splash (a view transition, App's
   * runInitialBoot), so the card's own mark doesn't pop in a second time.
   */
  markCarried?: boolean;
  /** The upgrade to end-to-end encryption has begun: the passcode chosen for it signs in, and the old one still does. */
  upgrading?: boolean;
  onLogin: (passcode: string, kind: PasscodeKind) => Promise<void>;
  onSetup: (passcode: string, recoveryCode: string) => Promise<void>;
  /**
   * Forgotten passcode: with the code alone, checks it; with a new passcode
   * too, resets it and signs in. Absent where there is no recovery code yet.
   */
  onRecover?: (recoveryCode: string, passcode?: string) => Promise<void>;
  /** The server can't be reached, and the passcode opens the copy on this device: tries the server again. */
  onReconnect?: () => Promise<void>;
}

/** login; or code → enter → confirm; or, at first run, enter → confirm → save. */
type Step = "login" | "code" | "enter" | "confirm" | "save";

/**
 * Passcode gate. Login asks once; first-run setup asks twice (enter, then
 * confirm) in the same field and then shows the recovery code. Nothing
 * behind the gate is fetched until a session cookie exists.
 */
export function LoginScreen({ needsSetup, setupAllowed = true, markCarried = false, upgrading = false, onLogin, onSetup, onRecover, onReconnect }: LoginScreenProps) {
  const { errorMessage, tr } = useI18n();
  const card = useAuthCard();
  const { busyRef, fail, run, setError } = card;
  const [recovering, setRecovering] = useState(false);
  /** While upgrading: the passcode from before is what is asked for. */
  const [previous, setPrevious] = useState(false);
  // The public demo's passcode is no secret: it is filled in and said.
  const [value, setValue] = useState(DEMO_MODE && !needsSetup ? DEMO_PASSCODE : "");
  const [step, setStep] = useState<Step>(needsSetup ? "enter" : "login");
  const [stepDir, setStepDir] = useState(0);
  const [passcode, setPasscode] = useState("");
  /** The one just made (first run), or the one typed in (recovery). */
  const [recoveryCode, setRecoveryCode] = useState("");

  function goTo(next: Step, dir: 1 | -1) {
    setStep(next);
    setStepDir(dir);
    setValue("");
  }

  function setRecovery(on: boolean) {
    if (busyRef.current) return;
    setRecovering(on);
    setError(null);
    setPasscode("");
    setRecoveryCode("");
    goTo(on ? "code" : "login", on ? 1 : -1);
  }

  /** A refused passcode starts over from the first entry. */
  function startAgain(message: string) {
    setPasscode("");
    goTo("enter", -1);
    fail(message);
  }

  function submit() {
    if (busyRef.current || !value) return;
    setError(null);
    if (step === "login") {
      void run(
        () => onLogin(value, upgrading && previous ? "previous" : "notebook"),
        (cause) => fail(errorMessage(cause, "Couldn’t sign in. Try again.", "登录失败，请重试"))
      );
    } else if (step === "code") {
      void run(
        async () => {
          await onRecover?.(value);
          setRecoveryCode(value);
          goTo("enter", 1);
        },
        (cause) => fail(errorMessage(cause, "Couldn’t check the recovery code. Try again.", "无法核对恢复码，请重试"))
      );
    } else if (step === "enter") {
      const issue = passcodeIssue(value);
      if (issue) {
        fail(passcodeIssueText(issue, tr));
        return;
      }
      setPasscode(value);
      goTo("confirm", 1);
    } else if (value !== passcode) {
      startAgain(tr("The passcodes didn’t match. Start again.", "两次输入不一致，请重新设置"));
    } else if (recovering) {
      void run(
        async () => onRecover?.(recoveryCode, passcode),
        (cause) => startAgain(errorMessage(cause, "Couldn’t set the passcode. Try again.", "设置失败，请重试"))
      );
    } else {
      setRecoveryCode(newRecoveryCode());
      goTo("save", 1);
    }
  }

  function create() {
    if (busyRef.current) return;
    setError(null);
    void run(
      () => onSetup(passcode, recoveryCode),
      (cause) => startAgain(errorMessage(cause, "Couldn’t set the passcode. Try again.", "设置失败，请重试"))
    );
  }

  if (needsSetup && !setupAllowed) {
    // No field: setup on a public host can only fail, so say where the
    // passcode comes from instead.
    return (
      <div className={`login-screen${markCarried ? " carries-mark" : ""}`}>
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
              {tr("Store the output:", "保存输出结果：")} <code>npx wrangler secret put APP_PASSWORD_HASH</code>
            </li>
            <li>{tr("Redeploy, then reload this page.", "重新部署，然后刷新本页。")}</li>
          </ol>
        </section>
      </div>
    );
  }

  const shared = { card, step, stepDir, markCarried };
  if (step === "save") {
    return (
      <AuthCard
        {...shared}
        wide
        title={tr("Save your recovery code", "保存恢复码")}
        line={tr("If you forget the passcode, only this code can open your memos.", "忘记密码时，只有它能打开你的笔记。")}
        busyLine={tr("Creating your notebook…", "正在创建笔记本…")}
      >
        <RecoveryCode code={recoveryCode} />
        <p className="auth-note">
          {tr(
            "Your memos are encrypted on this device before they’re sent, so nobody else can reset the passcode for you. The code won’t be shown again.",
            "笔记会先在本机加密再上传，没有人能替你重置密码。这个恢复码不会再次显示。"
          )}
        </p>
        <button type="button" className={`accent-button auth-primary${card.busy ? " is-busy" : ""}`} disabled={card.busy} onClick={create}>
          {tr("I’ve saved it", "我已保存好")}
        </button>
      </AuthCard>
    );
  }

  const title = {
    login: "MEMO",
    code: tr("Forgot your passcode?", "忘记密码"),
    enter: recovering ? tr("Choose a new passcode", "设置新密码") : tr("Create an access passcode", "创建访问密码"),
    confirm: tr("Enter it again to confirm", "再次输入确认")
  }[step];
  const line = {
    login: DEMO_MODE
      ? tr(`Demo notebook — the passcode is “${DEMO_PASSCODE}”.`, `演示笔记本，密码是“${DEMO_PASSCODE}”。`)
      : onReconnect
        ? tr("You’re offline. Your passcode opens the memos last synced here.", "当前离线，输入密码可打开上次同步到本机的笔记")
        : !upgrading
          ? tr("Enter your passcode to unlock your memos.", "输入密码解锁你的笔记")
          : previous
            ? tr("Enter the passcode from before the encryption.", "请输入加密之前的旧密码")
            : tr("Encryption isn’t finished yet. Enter the new passcode to continue.", "加密尚未完成，请输入新密码继续"),
    code: tr("Enter the recovery code you saved when you set the passcode.", "请输入设置密码时保存的恢复码"),
    enter: passcodeRuleText(tr),
    confirm: tr("Enter the same passcode one more time.", "请再输入一次刚才的密码")
  }[step];
  // While the passcode is checked and the first page loads, say so.
  const busyLine = {
    login: tr("Unlocking…", "正在解锁…"),
    code: tr("Checking the code…", "正在核对恢复码…"),
    enter: undefined,
    confirm: tr("Saving your passcode…", "正在保存密码…")
  }[step];
  const submitLabel = {
    login: tr("Unlock", "解锁"),
    code: tr("Next", "下一步"),
    enter: tr("Next", "下一步"),
    confirm: recovering ? tr("Set passcode", "设置密码") : tr("Next", "下一步")
  }[step];

  return (
    <AuthCard {...shared} title={title} line={line} busyLine={busyLine}>
      <AuthEntry
        card={card}
        kind={step === "login" ? "current" : step === "code" ? "code" : "new"}
        value={value}
        onChange={setValue}
        onSubmit={submit}
        submitLabel={submitLabel}
        more={step !== "login" && !(recovering && step === "confirm")}
      />
      {upgrading && step === "login" ? (
        <button
          type="button"
          className="auth-link"
          disabled={card.busy}
          onClick={() => {
            setPrevious(!previous);
            setError(null);
            setValue("");
            card.fieldRef.current?.focus();
          }}
        >
          {previous ? tr("Use the new passcode", "改用新密码") : tr("Use the old passcode", "改用旧密码")}
        </button>
      ) : null}
      {onReconnect ? (
        <button
          type="button"
          className="auth-link"
          disabled={card.busy}
          onClick={() => {
            setError(null);
            void run(onReconnect, () => setError(tr("Still can’t reach the server.", "仍然无法连接服务器")));
          }}
        >
          {tr("Try to connect again", "重新连接")}
        </button>
      ) : null}
      {onRecover && !needsSetup && !DEMO_MODE ? (
        <button type="button" className="auth-link" disabled={card.busy} onClick={() => setRecovery(!recovering)}>
          {recovering ? tr("Back to sign in", "返回登录") : tr("Forgot passcode?", "忘记密码？")}
        </button>
      ) : null}
    </AuthCard>
  );
}
