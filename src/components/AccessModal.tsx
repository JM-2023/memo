import { ArrowLeft, KeyRound, Loader2, Pause, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { boopCard, useBackdropDismiss } from "../hooks/useBackdropDismiss";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { useModalA11y } from "../hooks/useModalA11y";
import { useCloseSignal, useOverlayExit } from "../hooks/useOverlayExit";
import { describePolicy } from "../lib/accessCopy";
import { createAccessKey, listAccessKeys, pauseAccessKey, revokeAccessKey, syncAccessShares, updateAccessKey, type AccessKey } from "../lib/accessKeys";
import { DEFAULT_POLICY, serverRules } from "../lib/accessPolicy";
import { ApiError, AuthRequiredError } from "../lib/api";
import { formatTime } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import type { Memo } from "../lib/types";
import { AccessKeyForm, type AccessDraft } from "./AccessKeyForm";
import { AccessKeySetup } from "./AccessKeySetup";

interface AccessModalProps {
  /** The notebook as the server holds it, Trash included. */
  memos: Memo[];
  knownTags: string[];
  /** Older memos are still on their way: a key would miss them. */
  loadingMemos: boolean;
  onAuthLost: () => void;
  onClose: () => void;
  /** Bumped by Back: step back a page, then leave. */
  closeSignal?: number;
}

type View = { kind: "list" } | { kind: "form"; key: AccessKey | null } | { kind: "setup"; key: AccessKey };

/** An armed Revoke fires only on a fresh click this long after arming (App's Empty Trash beat). */
const ARM_BEAT_MS = 450;

/**
 * AI access: the keys assistants reach this notebook with, what each may do,
 * and how to connect one. The rules decide which memos a key can open; this
 * device seals those for it (lib/accessKeys.ts).
 */
export function AccessModal({ memos, knownTags, loadingMemos, onAuthLost, onClose, closeSignal = 0 }: AccessModalProps) {
  const { count, errorMessage, locale, tr } = useI18n();
  const [keys, setKeys] = useState<AccessKey[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: "list" });
  const previousView = useRef(view);
  /** The key being changed, or "save": the panel holds until it is through. */
  const [busy, setBusy] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const armedAtRef = useRef(0);
  const dirtyRef = useRef(false);
  const mountedRef = useRef(true);
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const latest = useRef({ memos, loadingMemos, onAuthLost, onClose, errorMessage, tr });
  latest.current = { memos, loadingMemos, onAuthLost, onClose, errorMessage, tr };

  const overlayRef = useModalA11y<HTMLDivElement>({ onEscape: requestStep, escapeDisabled: busy !== null, initialFocusRef: closeButtonRef });
  const { closing, leave } = useOverlayExit(overlayRef);
  useKeyboardInset(overlayRef);
  const holds = () => busy !== null || (view.kind === "form" && dirtyRef.current);
  const backdrop = useBackdropDismiss(requestClose, { resist: holds });
  useCloseSignal(closeSignal, requestBack);

  function requestClose() {
    if (busy === null) leave(() => latest.current.onClose());
  }

  const show = useCallback((next: View) => {
    dirtyRef.current = false;
    setArmed(null);
    setFailure(null);
    setView(next);
  }, []);

  // Move focus with the page, before the reader can start typing on it.
  // Opening the dialog itself keeps useModalA11y's initial focus.
  useLayoutEffect(() => {
    if (previousView.current !== view) titleRef.current?.focus({ preventScroll: true });
    previousView.current = view;
  }, [view]);

  /** Esc and the arrow: one page back, then out. */
  function requestStep() {
    if (view.kind === "list") requestClose();
    else show({ kind: "list" });
  }

  function requestBack() {
    if (holds()) boopCard(overlayRef.current);
    else requestStep();
  }

  const load = useCallback(async () => {
    const listed = await listAccessKeys();
    if (mountedRef.current) setKeys(listed);
  }, []);

  /** Runs one request, holding the panel for `id`'s sake unless it is null; false when it failed (and said why). */
  const run = useCallback(async (id: string | null, task: () => Promise<void>, fallback: [en: string, zh: string]): Promise<boolean> => {
    if (id !== null) setBusy(id);
    setFailure(null);
    try {
      await task();
      return true;
    } catch (cause) {
      if (id !== null && cause instanceof ApiError && cause.code === "VERSION_CONFLICT") {
        try {
          await load();
          if (mountedRef.current) {
            show({ kind: "list" });
            setFailure(latest.current.tr(
              "This key changed elsewhere. Your changes weren’t saved. Review the latest settings and try again.",
              "密钥已在别处更新，本次修改未保存。请确认最新设置后重试。"
            ));
          }
        } catch (reloadError) {
          if (reloadError instanceof AuthRequiredError) latest.current.onAuthLost();
          else if (mountedRef.current) setFailure(latest.current.tr(
            "This key changed elsewhere. Your changes weren’t saved. Reopen AI access to reload the settings.",
            "密钥已在别处更新，本次修改未保存。请重新打开 AI 访问以获取最新设置。"
          ));
        }
        return false;
      }
      if (cause instanceof AuthRequiredError) latest.current.onAuthLost();
      else if (mountedRef.current) setFailure(latest.current.errorMessage(cause, ...fallback));
      return false;
    } finally {
      if (id !== null && mountedRef.current) setBusy(null);
    }
  }, [load, show]);

  /** Hands the keys the memos their rules cover, and shows the figures that gives. */
  const share = useCallback(
    () =>
      run(
        null,
        async () => {
          if (!latest.current.loadingMemos) await syncAccessShares(latest.current.memos);
          await load();
        },
        ["The key is saved, but it can’t open its memos yet. Reopen this panel to try again.", "密钥已保存，但还没能把笔记授权给它。重新打开此面板即可重试"]
      ),
    [load, run]
  );

  useEffect(() => {
    mountedRef.current = true;
    void (async () => {
      const loaded = await run(null, load, ["Couldn’t load the access keys.", "无法加载访问密钥"]);
      if (loaded) void share();
    })();
    return () => {
      mountedRef.current = false;
    };
  }, [load, run, share]);

  async function save({ name, policy }: AccessDraft) {
    if (view.kind !== "form") return;
    const current = view.key;
    let saved: AccessKey | null = null;
    const done = await run(
      "save",
      async () => {
        saved = current ? await updateAccessKey(current, name, policy) : await createAccessKey(name, policy);
      },
      ["Couldn’t save the key. Try again.", "无法保存密钥，请重试"]
    );
    if (!done || !saved || !mountedRef.current) return;
    const key: AccessKey = saved;
    setKeys((all) => [key, ...(all ?? []).filter((item) => item.id !== key.id)]);
    show(current ? { kind: "list" } : { kind: "setup", key });
    void share();
  }

  function togglePause(key: AccessKey) {
    void run(
      key.id,
      async () => {
        const next = await pauseAccessKey(key, !key.paused);
        if (mountedRef.current) setKeys((all) => (all ?? []).map((item) => (item.id === key.id ? next : item)));
      },
      ["Couldn’t change the key. Try again.", "无法更改密钥，请重试"]
    );
  }

  function pressRevoke(key: AccessKey) {
    if (armed !== key.id) {
      armedAtRef.current = performance.now();
      setArmed(key.id);
      return;
    }
    if (performance.now() - armedAtRef.current < ARM_BEAT_MS) return;
    setArmed(null);
    void run(
      key.id,
      async () => {
        await revokeAccessKey(key.id);
        if (mountedRef.current) setKeys((all) => (all ?? []).filter((item) => item.id !== key.id));
      },
      ["Couldn’t revoke the key. Try again.", "无法撤销密钥，请重试"]
    );
  }

  const title =
    view.kind === "list"
      ? tr("AI access", "AI 访问")
      : view.kind === "setup"
        ? tr(`Connect “${view.key.name}”`, `接入“${view.key.name}”`)
        : view.key
          ? tr("Change access", "修改权限")
          : tr("New access key", "新建访问密钥");

  function renderKey(key: AccessKey) {
    const expired = key.policy.expiresAt !== null && Date.parse(key.policy.expiresAt) <= Date.now();
    const status = key.secret === null ? null : expired ? tr("Expired", "已过期") : key.paused ? tr("Paused", "已暂停") : null;
    const facts = [
      key.lastUsedAt ? tr(`Last used ${formatTime(key.lastUsedAt, locale)}`, `最近使用 ${formatTime(key.lastUsedAt, locale)}`) : tr("Never used", "尚未使用"),
      ...(serverRules(key.policy).readScope === "listed" ? [tr(`${count(key.shared, "memo")} readable`, `可读 ${key.shared} 条`)] : []),
      ...(key.writesToday > 0 ? [tr(`${key.writesToday} written today`, `今天写入 ${key.writesToday} 次`)] : []),
      ...(key.policy.expiresAt !== null && !expired ? [tr(`Until ${formatTime(key.policy.expiresAt, locale)}`, `${formatTime(key.policy.expiresAt, locale)} 到期`)] : [])
    ];
    const name = key.secret === null ? tr("Unreadable key", "无法读取的密钥") : key.name;
    return (
      <li key={key.id} className={`access-key${status ? " is-off" : ""}`}>
        <div className="access-key-text">
          <h3>
            {name}
            {status ? <span className="access-badge">{status}</span> : null}
          </h3>
          <p>
            {key.secret === null
              ? tr("This device can’t open its settings. You can still revoke it.", "这台设备打不开它的设置，但仍可撤销。")
              : describePolicy(key.policy, tr, locale).join(" · ")}
          </p>
          <p className="access-facts">{facts.join(" · ")}</p>
        </div>
        <div className="access-key-actions">
          {key.secret !== null ? (
            <>
              <button type="button" className="icon-button" onClick={() => show({ kind: "setup", key })} disabled={busy !== null} aria-label={tr(`Connect with ${name}`, `查看 ${name} 的接入方式`)}>
                <KeyRound size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-button" onClick={() => show({ kind: "form", key })} disabled={busy !== null} aria-label={tr(`Change ${name}`, `修改 ${name}`)}>
                <Pencil size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-button" onClick={() => togglePause(key)} disabled={busy !== null} aria-label={key.paused ? tr(`Resume ${name}`, `恢复 ${name}`) : tr(`Pause ${name}`, `暂停 ${name}`)}>
                {key.paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className={armed === key.id ? "danger-button access-revoke" : "icon-button"}
            onClick={() => pressRevoke(key)}
            onBlur={() => setArmed(null)}
            disabled={busy !== null}
            aria-label={armed === key.id ? tr(`Revoke ${name} for good`, `确定撤销 ${name}`) : tr(`Revoke ${name}`, `撤销 ${name}`)}
          >
            {armed === key.id ? tr("Revoke", "撤销") : <Trash2 size={16} aria-hidden="true" />}
          </button>
        </div>
      </li>
    );
  }

  return (
    <div
      ref={overlayRef}
      className={`overlay access-overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-busy={busy !== null || undefined}
      tabIndex={-1}
      {...backdrop}
    >
      <div className="review-modal access-modal" onClick={(event) => event.stopPropagation()}>
        <header className="review-head">
          {view.kind !== "list" ? (
            <button type="button" className="icon-button" onClick={requestStep} disabled={busy === "save"} aria-label={tr("Back to all keys", "返回密钥列表")}>
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          ) : null}
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          <button ref={closeButtonRef} type="button" className="icon-button review-close" onClick={requestClose} aria-label={tr("Close", "关闭")}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {failure ? (
          <p className="access-failure" role="alert">
            {failure}
          </p>
        ) : null}

        {view.kind === "form" ? (
          <AccessKeyForm
            key={view.key?.id ?? "new"}
            initial={view.key ? { name: view.key.name, policy: view.key.policy } : { name: "", policy: DEFAULT_POLICY }}
            accessId={view.key?.id ?? ""}
            memos={memos}
            knownTags={knownTags}
            busy={busy === "save"}
            submitLabel={view.key ? tr("Save", "保存") : tr("Create key", "创建密钥")}
            onDirty={(dirty) => (dirtyRef.current = dirty)}
            onCancel={() => show({ kind: "list" })}
            onSubmit={(draft) => void save(draft)}
          />
        ) : view.kind === "setup" ? (
          <>
            <AccessKeySetup key={view.key.id} access={view.key} />
            <footer className="review-foot">
              <p className="review-note">{describePolicy(view.key.policy, tr, locale).join(" · ")}</p>
              <div className="review-foot-actions">
                <button type="button" className="accent-button" onClick={() => show({ kind: "list" })}>
                  {tr("Done", "完成")}
                </button>
              </div>
            </footer>
          </>
        ) : (
          <>
            <div className="review-body">
              <p className="access-lead">
                {tr(
                  "Let an AI assistant work with your memos over MCP. Each key opens only what you allow, and the memos are decrypted on the computer the assistant runs on, never on this server. What it reads there does go to the AI’s provider.",
                  "通过 MCP 让 AI 助手使用你的笔记。每个密钥只能打开你允许的内容，笔记在运行 AI 的那台电脑上解密，服务器始终看不到。AI 读到的内容会发给它的服务商。"
                )}
              </p>
              {keys === null ? (
                failure === null ? (
                  <p className="access-empty" role="status">
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                    {tr("Loading…", "正在加载…")}
                  </p>
                ) : null
              ) : keys.length === 0 ? (
                <p className="access-empty">{tr("No access keys yet.", "还没有访问密钥")}</p>
              ) : (
                <ul className="access-keys">{keys.map(renderKey)}</ul>
              )}
            </div>
            <footer className="review-foot">
              <p className="review-note" aria-live="polite">
                {loadingMemos ? tr("Older memos are still loading.", "较早的笔记仍在加载") : ""}
              </p>
              <div className="review-foot-actions">
                <button type="button" className="accent-button access-new" onClick={() => show({ kind: "form", key: null })} disabled={keys === null || busy !== null}>
                  <Plus size={15} aria-hidden="true" />
                  {tr("New access key", "新建访问密钥")}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
