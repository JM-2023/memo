import { Download, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AuthRequiredError, login, type PasscodeKind, type UnrestorableMemos } from "../lib/api";
import { dateKey } from "../lib/dates";
import { downloadBlob } from "../lib/download";
import { newRecoveryCode } from "../lib/e2ee";
import { useI18n } from "../lib/i18n";
import { MAX_CONTENT_CHARS } from "../lib/memoRules";
import { passcodeIssueText, passcodeRuleText } from "../lib/passcodeCopy";
import { passcodeIssue } from "../lib/passcodeRules";
import { ApiError } from "../lib/request";
import { backupBeforeUpgrade, beginUpgrade, getUpgradeState, resumeUpgrade, runUpgrade, type UpgradeJob, type UpgradeState } from "../lib/upgrade";
import { AuthCard, AuthEntry, useAuthCard } from "./AuthCard";
import { RecoveryCode } from "./RecoveryCode";

interface UpgradeScreenProps {
  /** The passcode just typed at the gate, and which one it was; without it the upgrade asks. */
  signedInWith?: { passcode: string; kind: PasscodeKind };
  /** The notebook is encrypted, open and signed in. */
  onDone: () => Promise<void>;
  onAuthLost: () => void;
}

type Step = "loading" | "intro" | "current" | "enter" | "confirm" | "save" | "resume" | "work";

/**
 * The one-time move to end-to-end encryption, in front of a notebook the
 * server can still read: what changes, a new passcode, the recovery code,
 * then this device encrypts everything. It holds the notebook until it is
 * done; a run cut short carries on from the same screen.
 */
export function UpgradeScreen({ signedInWith, onDone, onAuthLost }: UpgradeScreenProps) {
  const { count, errorMessage, formatNumber, tr } = useI18n();
  const card = useAuthCard();
  const { busy, busyRef, fail, run, setError } = card;
  const [state, setState] = useState<UpgradeState | null>(null);
  const [step, setStep] = useState<Step>("loading");
  const [stepDir, setStepDir] = useState(0);
  const [value, setValue] = useState("");
  const [current, setCurrent] = useState(signedInWith?.kind === "previous" ? signedInWith.passcode : "");
  const [next, setNext] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [done, setDone] = useState(0);
  const [backup, setBackup] = useState<{ done: number; total: number } | null>(null);
  const [unrestorable, setUnrestorable] = useState<UnrestorableMemos | null>(null);
  const jobRef = useRef<UpgradeJob | null>(null);
  /** The new passcode, if that is what signed in: good for carrying on without asking again. */
  const offeredRef = useRef(signedInWith?.kind === "notebook" ? signedInWith.passcode : null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const authLostRef = useRef(onAuthLost);
  authLostRef.current = onAuthLost;

  function goTo(to: Step, dir: 1 | -1) {
    setStep(to);
    setStepDir(dir);
    setValue("");
  }

  function refuse(cause: unknown, fallbackEn: string, fallbackZh: string) {
    if (cause instanceof AuthRequiredError) authLostRef.current();
    else fail(errorMessage(cause, fallbackEn, fallbackZh));
  }

  /** Look where the upgrade stands and go to that step; `notice` says why, when it is not the one that was open. */
  function load(notice?: string) {
    jobRef.current = null;
    setError(null);
    void run(
      async () => {
        const found = await getUpgradeState();
        setState(found);
        if (found.mode === "active") {
          await doneRef.current();
          return;
        }
        if (found.keys && offeredRef.current !== null) {
          // Refused only if the keys were replaced since; then the step below asks.
          jobRef.current = await resumeUpgrade(found.keys, offeredRef.current).catch((cause: unknown) => {
            if (cause instanceof ApiError && cause.code === "INVALID_LOGIN") return null;
            throw cause;
          });
          offeredRef.current = null;
          if (jobRef.current) return;
        }
        goTo(found.keys && found.sealed.memos + found.sealed.images > 0 ? "resume" : "intro", 1);
        if (notice) setError(notice);
      },
      (cause) => refuse(cause, "Couldn’t check the notebook. Try again.", "无法检查笔记本状态，请重试")
    ).then(() => {
      if (jobRef.current) encrypt();
    });
  }

  /**
   * Another device's keys took the place of the ones made here, or it is
   * further along than this screen: what was chosen here counts for nothing.
   */
  function overtaken(cause: unknown): boolean {
    if (!(cause instanceof ApiError) || !["E2EE_REPLACED", "E2EE_IN_PROGRESS", "E2EE_ALREADY_ACTIVE", "BACKUP_INCOMPLETE"].includes(cause.code)) return false;
    setNext("");
    setRecoveryCode("");
    load(errorMessage(cause, "Another device is ahead.", "另一台设备进度更新"));
    return true;
  }
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => loadRef.current(), []);

  function saveBackup() {
    if (busyRef.current) return;
    setError(null);
    void run(
      async () => {
        setUnrestorable(null);
        const blob = await backupBeforeUpgrade((finished, total) => setBackup({ done: finished, total }), setUnrestorable);
        downloadBlob(blob, `memo-backup-${dateKey(new Date())}.json`);
      },
      (cause) => overtaken(cause) || refuse(cause, "Couldn’t export the backup.", "导出备份失败")
    ).finally(() => setBackup(null));
  }

  function startAgain(message: string) {
    setNext("");
    goTo("enter", -1);
    fail(message);
  }

  function submit() {
    if (busyRef.current || !value) return;
    setError(null);
    if (step === "current") {
      void run(
        async () => {
          await login(value, "previous");
          setCurrent(value);
          goTo("enter", 1);
        },
        (cause) => {
          // The gate's own 401 for a wrong passcode; the session is still good.
          if (cause instanceof ApiError && cause.code === "INVALID_LOGIN") fail(tr("That’s not the current passcode.", "当前密码不正确"));
          else refuse(cause, "Couldn’t check the passcode. Try again.", "无法核对密码，请重试");
        }
      );
    } else if (step === "resume") {
      const keys = state?.keys;
      if (!keys) return;
      void run(
        async () => {
          jobRef.current = await resumeUpgrade(keys, value);
        },
        (cause) => {
          if (cause instanceof ApiError && cause.code === "INVALID_LOGIN") {
            fail(tr("That’s neither the new passcode nor the recovery code.", "这既不是新密码，也不是恢复码"));
          } else refuse(cause, "Couldn’t continue. Try again.", "无法继续，请重试");
        }
      ).then(() => {
        if (jobRef.current) encrypt();
      });
    } else if (step === "enter") {
      const issue = passcodeIssue(value);
      if (issue || value === current) {
        fail(
          issue
            ? passcodeIssueText(issue, tr)
            : tr("The server has seen the old passcode. Choose a different one.", "服务器见过旧密码，请换一个新密码")
        );
        return;
      }
      setNext(value);
      goTo("confirm", 1);
    } else if (value !== next) {
      startAgain(tr("The passcodes didn’t match. Start again.", "两次输入不一致，请重新设置"));
    } else {
      setRecoveryCode(newRecoveryCode());
      goTo("save", 1);
    }
  }

  function begin() {
    if (busyRef.current) return;
    setError(null);
    void run(
      async () => {
        jobRef.current = await beginUpgrade(current, next, recoveryCode);
      },
      (cause) => {
        if (overtaken(cause)) return;
        if (cause instanceof ApiError && cause.code === "WRONG_CURRENT_PASSCODE") {
          setCurrent("");
          goTo("current", -1);
        }
        refuse(cause, "Couldn’t start. Try again.", "无法开始，请重试");
      }
    ).then(() => {
      if (jobRef.current) encrypt();
    });
  }

  /** Also the retry: it carries on with whatever is still readable. */
  function encrypt() {
    const job = jobRef.current;
    if (!job || busyRef.current) return;
    setError(null);
    setDone(0);
    goTo("work", 1);
    void run(
      async () => {
        const found = await getUpgradeState();
        setState(found);
        if (found.mode !== "active") await runUpgrade(job, setDone);
        await doneRef.current();
      },
      (cause) => overtaken(cause) || refuse(cause, "Encryption stopped part-way. Nothing is lost; try again to continue.", "加密中途停止，数据没有丢失，重试即可继续")
    );
  }

  const shared = { card, step, stepDir };
  const remaining = state?.remaining ?? { memos: 0, images: 0 };
  const total = remaining.memos + remaining.images;
  const contents = [count(remaining.memos, "memo"), ...(remaining.images > 0 ? [count(remaining.images, "image")] : [])].join(tr(" and ", "和 "));

  if (step === "loading") {
    return (
      <AuthCard {...shared} title="MEMO" line="" busyLine={tr("Opening your notebook…", "正在打开笔记本…")}>
        {busy ? null : (
          <button type="button" className="ghost-button auth-primary" onClick={() => load()}>
            {tr("Retry", "重试")}
          </button>
        )}
      </AuthCard>
    );
  }

  const loseBoth = tr(
    "You’ll choose a new passcode and get a recovery code. If you lose both, nobody can open your memos.",
    "你需要设置一个新密码，并保存一个恢复码。两者都丢失后，任何人都无法打开你的笔记。"
  );
  const closeOldPages = tr(
    "Save any drafts and close old MEMO tabs on every device. Old pages send the password you enter to the server. Reopen MEMO before signing in again.",
    "请先保存草稿，关闭所有设备上的旧版 MEMO 页面。旧页面会把输入的密码发给服务器。下次登录前请重新打开 MEMO。"
  );

  // A fresh deployment starts here too, under the passcode it was deployed with.
  if (step === "intro" && total === 0) {
    return (
      <AuthCard
        {...shared}
        wide
        title={tr("Set up your notebook", "设置你的笔记本")}
        line={tr("Your devices will encrypt every memo, so the server can never read them.", "笔记会先在你的设备上加密，服务器始终无法读取。")}
      >
        <ul className="auth-points">
          <li>{closeOldPages}</li>
          <li>{loseBoth}</li>
          <li>{tr("The passcode you just entered stops working after this.", "设置完成后，刚才输入的密码不再有效。")}</li>
        </ul>
        <button type="button" className="accent-button auth-primary" onClick={() => goTo(current ? "enter" : "current", 1)}>
          {tr("Continue", "继续")}
        </button>
      </AuthCard>
    );
  }

  if (step === "intro") {
    return (
      <AuthCard
        {...shared}
        wide
        title={tr("Encrypt your notebook", "加密你的笔记本")}
        line={tr(`This device will encrypt ${contents}, so the server can no longer read them.`, `本机将加密 ${contents}，之后服务器再也无法读取。`)}
        busyLine={
          backup
            ? tr(`Saving a backup… ${formatNumber(backup.done)} of ${formatNumber(backup.total)}`, `正在保存备份… ${formatNumber(backup.done)} / ${formatNumber(backup.total)}`)
            : undefined
        }
      >
        <ul className="auth-points">
          <li>{closeOldPages}</li>
          <li>{loseBoth}</li>
          <li>{tr("It can’t be undone, so save a backup first. The backup file is not encrypted.", "加密后无法撤销，建议先保存备份。备份文件本身没有加密。")}</li>
        </ul>
        {unrestorable ? (
          <p className="auth-note" role="alert" style={{ overflowWrap: "anywhere" }}>
            {tr(
              `The backup includes ${count(unrestorable.count, "memo")} that can’t be imported as saved. They’re empty or over ${formatNumber(MAX_CONTENT_CHARS)} characters. Keep this file and edit a copy before importing. Affected IDs include ${unrestorable.ids.join(", ")}.`,
              `备份中有 ${count(unrestorable.count, "memo")}为空或超过 ${formatNumber(MAX_CONTENT_CHARS)} 字，无法原样导入。请保留原文件，导入前先编辑副本。涉及的笔记 ID 包括 ${unrestorable.ids.join("、")}。`
            )}
          </p>
        ) : null}
        <div className="auth-actions">
          <button type="button" className={`ghost-button${busy ? " is-busy" : ""}`} disabled={busy} onClick={saveBackup}>
            {busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
            {tr("Save a backup", "保存备份")}
          </button>
          <button type="button" className="accent-button" disabled={busy} onClick={() => goTo(current ? "enter" : "current", 1)}>
            {tr("Continue", "继续")}
          </button>
        </div>
      </AuthCard>
    );
  }

  if (step === "save") {
    return (
      <AuthCard
        {...shared}
        wide
        title={tr("Save your recovery code", "保存恢复码")}
        line={tr("If you forget the passcode, only this code can open your memos.", "忘记密码时，只有它能打开你的笔记。")}
        busyLine={tr("Starting…", "正在开始…")}
      >
        <RecoveryCode code={recoveryCode} />
        <p className="auth-note">{tr("The code won’t be shown again.", "这个恢复码不会再次显示。")}</p>
        <button type="button" className={`accent-button auth-primary${busy ? " is-busy" : ""}`} disabled={busy} onClick={begin}>
          {total === 0 ? tr("I’ve saved it", "我已保存好") : tr("I’ve saved it, encrypt now", "我已保存好，开始加密")}
        </button>
      </AuthCard>
    );
  }

  if (step === "work") {
    const shown = Math.min(done, total);
    return (
      <AuthCard
        {...shared}
        title={total === 0 ? tr("Setting up your notebook", "正在设置笔记本") : tr("Encrypting your notebook", "正在加密笔记本")}
        line={tr("Keep this page open.", "请不要关闭此页面。")}
        busyLine={
          total > 0
            ? tr(`Keep this page open. ${formatNumber(shown)} of ${formatNumber(total)}`, `请不要关闭此页面。${formatNumber(shown)} / ${formatNumber(total)}`)
            : tr("Keep this page open.", "请不要关闭此页面。")
        }
      >
        <div
          className="model-progress-track"
          role="progressbar"
          aria-label={tr("Encrypting", "加密进度")}
          aria-valuemin={0}
          aria-valuemax={Math.max(total, 1)}
          aria-valuenow={total > 0 ? shown : 1}
        >
          <span className="model-progress-fill" style={{ width: `${total > 0 ? ((shown / total) * 100).toFixed(2) : 100}%` }} />
        </div>
        {busy ? null : (
          <button type="button" className="accent-button auth-primary" onClick={encrypt}>
            {tr("Try again", "重试")}
          </button>
        )}
      </AuthCard>
    );
  }

  const title = {
    current: tr("Enter your current passcode", "输入当前密码"),
    enter: tr("Choose a new passcode", "设置新密码"),
    confirm: tr("Enter it again to confirm", "再次输入确认"),
    resume: tr("Finish encrypting your notebook", "继续加密笔记本")
  }[step];
  const line = {
    current: tr("The one you’ve been using until now.", "你一直在用的那个密码"),
    enter: passcodeRuleText(tr),
    confirm: tr("Enter the same passcode one more time.", "请再输入一次刚才的密码"),
    resume: tr(`${count(total, "item")} left. Enter the new passcode or the recovery code.`, `还剩 ${count(total, "item")}。请输入新密码或恢复码`)
  }[step];

  return (
    <AuthCard {...shared} title={title} line={line} busyLine={tr("Checking…", "正在核对…")}>
      <AuthEntry
        card={card}
        kind={step === "current" || step === "resume" ? "current" : "new"}
        value={value}
        onChange={setValue}
        onSubmit={submit}
        submitLabel={step === "resume" ? tr("Continue", "继续") : tr("Next", "下一步")}
        more={step !== "resume"}
      />
    </AuthCard>
  );
}
