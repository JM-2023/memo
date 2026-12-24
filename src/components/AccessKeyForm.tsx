import { Hash, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { policyProblemText } from "../lib/accessCopy";
import { normalizePolicy, policyAllows, policyProblem, type AccessPolicy, type ReadRule, type WriteRule } from "../lib/accessPolicy";
import { addDays, dateKeyOf, formatTime } from "../lib/dates";
import { useToday } from "../hooks/useToday";
import { useI18n } from "../lib/i18n";
import { isValidTagPath, tagMatches, tagsOf } from "../lib/tags";
import type { Memo } from "../lib/types";

const MAX_NAME_CHARS = 60;
const TAG_CHOICES = 8;

/** The tags in use and every level above them, top levels first: access is mostly given to a whole branch. */
function withParents(tags: readonly string[]): string[] {
  const all = new Set<string>();
  for (const tag of tags) {
    for (let end = tag.indexOf("/"); end !== -1; end = tag.indexOf("/", end + 1)) all.add(tag.slice(0, end));
    all.add(tag);
  }
  const depth = (tag: string) => tag.split("/").length;
  return [...all].sort((a, b) => depth(a) - depth(b));
}

/** Arrow keys move the choice along a radio row. */
function rovingTarget(key: string, index: number, length: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (index + 1) % length;
  if (key === "ArrowLeft" || key === "ArrowUp") return (index - 1 + length) % length;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  return null;
}

interface ChoicesProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  /** One under another, for longer labels. */
  stacked?: boolean;
  onChange: (value: T) => void;
}

function Choices<T extends string>({ label, value, options, stacked = false, onChange }: ChoicesProps<T>) {
  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    const target = rovingTarget(event.key, index, options.length);
    if (target === null) return;
    event.preventDefault();
    onChange(options[target].value);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role='radio']")[target]?.focus({ preventScroll: true });
  }
  return (
    <div className={stacked ? "review-scope" : "review-chips"} role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            className={`${stacked ? "review-option" : "review-chip"}${active ? " is-active" : ""}`}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {stacked ? <span className="review-radio" aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** A tag still being typed participates in validation even before it becomes a chip. */
function useTagInput() {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const typed = text.trim().replace(/^#+/, "");
  const invalid = text.trim() !== "" && !isValidTagPath(typed);
  return { ref, text, setText, typed, invalid };
}

interface TagFieldProps {
  input: ReturnType<typeof useTagInput>;
  label: string;
  placeholder: string;
  value: readonly string[];
  knownTags: readonly string[];
  /** One tag at most: picking another replaces it. */
  single?: boolean;
  onChange: (tags: string[]) => void;
}

/** Tags picked from those in use, or typed: a tag may be named before the first memo carries it. */
function TagField({ input, label, placeholder, value, knownTags, single = false, onChange }: TagFieldProps) {
  const { tr } = useI18n();
  const { ref, text, setText, typed, invalid } = input;
  /** The chips as they stood when a press took the focus away. */
  const [heldChips, setHeldChips] = useState<readonly string[] | null>(null);
  const pressedRef = useRef(false);
  const noteId = useId();
  const chips = heldChips ?? value;
  const choices = useMemo(() => {
    const query = typed.toLocaleLowerCase();
    return knownTags.filter((tag) => !chips.some((picked) => tagMatches(tag, picked)) && tag.toLocaleLowerCase().includes(query)).slice(0, TAG_CHOICES);
  }, [chips, knownTags, typed]);

  useEffect(() => {
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    window.addEventListener("pointerdown", () => (pressedRef.current = true), options);
    for (const end of ["pointerup", "pointercancel"]) window.addEventListener(end, () => (pressedRef.current = false), options);
    return () => listening.abort();
  }, []);

  function add(tag: string) {
    onChange(single ? [tag] : [...value, tag].filter((item, index, all) => all.indexOf(item) === index));
    setText("");
  }

  /**
   * Leaving the field keeps what was typed. It counts at once, so a press on
   * Save saves it, but its chip waits for that press to land: a row growing
   * now would push the pressed control out from under the pointer.
   */
  function keepTyped() {
    if (!typed || invalid) return;
    setHeldChips(value);
    add(typed);
    setText(text);
    const show = () =>
      window.setTimeout(() => {
        setHeldChips(null);
        setText("");
      });
    if (!pressedRef.current) {
      show();
      return;
    }
    const waiting = new AbortController();
    for (const end of ["pointerup", "pointercancel"]) {
      window.addEventListener(
        end,
        () => {
          waiting.abort();
          show();
        },
        { signal: waiting.signal }
      );
    }
  }

  return (
    <div className="access-tags" role="group" aria-label={label}>
      <label className={`bulk-tag-field${invalid ? " is-error" : ""}`}>
        <Hash size={14} aria-hidden="true" />
        <input
          ref={ref}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              if (typed && !invalid) add(typed);
            } else if (event.key === "Backspace" && text === "" && value.length > 0) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={keepTyped}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? noteId : undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
        />
      </label>
      {invalid ? (
        <p id={noteId} className="access-note is-error">
          {tr("Use letters, numbers, _, -, · and / between levels.", "标签可使用文字、数字、_、-、·，层级之间用 /。")}
        </p>
      ) : null}
      {chips.length > 0 || choices.length > 0 ? (
        <div className="review-tag-group">
          {chips.map((tag) => (
            <button key={tag} type="button" className="review-chip is-active access-chip" aria-label={tr(`Remove #${tag}`, `移除 #${tag}`)} onClick={() => onChange(value.filter((item) => item !== tag))}>
              #{tag}
              <X size={12} aria-hidden="true" />
            </button>
          ))}
          {choices.map((tag) => (
            // Taking the focus would add the half-typed name too.
            <button key={tag} type="button" className="review-chip" onPointerDown={(event) => event.preventDefault()} onClick={() => add(tag)}>
              #{tag}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="access-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Folds away with what decides whether it applies. */
function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={`review-tagbox${open ? " is-open" : ""}`} inert={!open}>
      <div>
        <div className="access-fold">{children}</div>
      </div>
    </div>
  );
}

export interface AccessDraft {
  name: string;
  policy: AccessPolicy;
}

interface AccessKeyFormProps {
  initial: AccessDraft;
  /** The key being changed; empty for a new one. */
  accessId: string;
  memos: readonly Memo[];
  knownTags: string[];
  busy: boolean;
  submitLabel: string;
  onDirty: (dirty: boolean) => void;
  onCancel: () => void;
  onSubmit: (draft: AccessDraft) => void;
}

const LIFETIMES = [7, 30, 90, 365] as const;

/** What an assistant may do with this key. The footer counts the memos the choices open, as they change. */
export function AccessKeyForm({ initial, accessId, memos, knownTags, busy, submitLabel, onDirty, onCancel, onSubmit }: AccessKeyFormProps) {
  const { count, locale, tr } = useI18n();
  const today = useToday();
  const tagChoices = useMemo(() => withParents(knownTags), [knownTags]);
  const [name, setName] = useState(initial.name);
  const [policy, setPolicy] = useState(initial.policy);
  const allowed = useTagInput();
  const excluded = useTagInput();
  const stamp = useTagInput();
  const [lifetime, setLifetime] = useState(initial.policy.expiresAt === null ? "never" : "kept");
  const [daily, setDaily] = useState(initial.policy.dailyWrites === null ? "" : String(initial.policy.dailyWrites));
  const [refused, setRefused] = useState(false);
  const nameId = useId();
  const sinceId = useId();
  const dailyId = useId();

  function change(next: Partial<AccessPolicy>) {
    onDirty(true);
    setRefused(false);
    setPolicy((current) => ({ ...current, ...next }));
  }

  const reads = policy.read !== "none";
  const picks = policy.read === "tags" || policy.read === "all";
  const writes = policy.create || (reads && (policy.edit !== "none" || policy.trash !== "none"));
  const trimmed = name.trim();
  const invalidInput = [policy.read === "tags" && allowed, picks && excluded, policy.create && stamp].find((field) => field && field.invalid);
  // Include unfinished input even if a browser submits without blurring the
  // field. Normalization also removes duplicates while a chip is appearing.
  const rules = useMemo(() => normalizePolicy({
    ...policy,
    tags: allowed.typed ? [...policy.tags, allowed.typed] : policy.tags,
    exclude: excluded.typed ? [...policy.exclude, excluded.typed] : policy.exclude,
    stampTag: stamp.typed || policy.stampTag
  }), [policy, allowed.typed, excluded.typed, stamp.typed]);
  const problem = invalidInput ? "tag-invalid" : policyProblem(rules);
  const readable = useMemo(() => {
    let total = 0;
    for (const memo of memos) if (policyAllows(rules, accessId, memo, tagsOf(memo))) total += 1;
    return total;
  }, [accessId, memos, rules]);

  function chooseLifetime(value: string) {
    setLifetime(value);
    change({ expiresAt: value === "never" ? null : value === "kept" ? initial.policy.expiresAt : addDays(new Date(), Number(value)).toISOString() });
  }

  function submit() {
    if (busy) return;
    if (!trimmed || problem) {
      setRefused(true);
      if (!trimmed) document.getElementById(nameId)?.focus();
      else if (invalidInput) invalidInput.ref.current?.focus();
      return;
    }
    onSubmit({ name: trimmed, policy: rules });
  }

  const scopes: { value: WriteRule; label: string }[] = [
    { value: "none", label: tr("None", "不可以") },
    { value: "own", label: tr("What it wrote", "只限它写的") },
    ...(picks ? [{ value: "readable" as const, label: tr("Anything it can read", "所有它能读的") }] : [])
  ];
  const scopeOf = (value: WriteRule): WriteRule => (value === "readable" && !picks ? "own" : value);

  return (
    <form
      className="access-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="review-body">
        <section className="review-section">
          <label className="review-section-title" htmlFor={nameId}>
            {tr("Name", "名称")}
          </label>
          <input
            id={nameId}
            className="prompt-input access-input"
            value={name}
            maxLength={MAX_NAME_CHARS}
            placeholder={tr("Claude on my laptop", "例如：我电脑上的 Claude")}
            autoComplete="off"
            aria-invalid={(refused && !trimmed) || undefined}
            onChange={(event) => {
              onDirty(true);
              setName(event.target.value);
            }}
          />
        </section>

        <section className="review-section">
          <h3 className="review-section-title">{tr("What it can read", "可以读什么")}</h3>
          <Choices<ReadRule>
            stacked
            label={tr("What it can read", "可以读什么")}
            value={policy.read}
            onChange={(read) => change({ read })}
            options={[
              { value: "none", label: tr("Nothing (write only)", "什么都不能读（只写）") },
              { value: "own", label: tr("Only memos it wrote", "只有它自己写的笔记") },
              { value: "tags", label: tr("Memos with chosen tags", "带有指定标签的笔记") },
              { value: "all", label: tr("All memos", "全部笔记") }
            ]}
          />
          <Fold open={policy.read === "tags"}>
            <TagField
              input={allowed}
              label={tr("Tags it can read", "可以读的标签")}
              placeholder={tr("Tags it can read, subtags included", "可以读的标签，包含子标签")}
              value={policy.tags}
              knownTags={tagChoices}
              onChange={(tags) => change({ tags })}
            />
          </Fold>
          <Fold open={picks}>
            <h4 className="access-subtitle">{tr("Never show it", "始终不给它看")}</h4>
            <TagField
              input={excluded}
              label={tr("Tags it never sees", "始终不给它看的标签")}
              placeholder={tr("Tags that stay private", "需要保密的标签")}
              value={policy.exclude}
              knownTags={tagChoices}
              onChange={(exclude) => change({ exclude })}
            />
            <div className="access-row">
              <label htmlFor={sinceId}>{tr("Only memos written since", "只给它看此日期起写的笔记")}</label>
              <input
                id={sinceId}
                className="prompt-input access-input"
                type="date"
                max={today}
                value={policy.since === null ? "" : dateKeyOf(policy.since)}
                onChange={(event) => {
                  const [year, month, day] = event.target.value.split("-").map(Number);
                  change({ since: event.target.value ? new Date(year, month - 1, day).toISOString() : null });
                }}
              />
            </div>
          </Fold>
          <Fold open={reads}>
            <Check checked={policy.images} onChange={(images) => change({ images })}>
              {tr("It can see the images in those memos", "可以看这些笔记里的图片")}
            </Check>
          </Fold>
        </section>

        <section className="review-section">
          <h3 className="review-section-title">{tr("What it can change", "可以改什么")}</h3>
          <Check checked={policy.create} onChange={(create) => change({ create })}>
            {tr("It can add memos", "可以新建笔记")}
          </Check>
          <Fold open={policy.create}>
            <TagField
              input={stamp}
              single
              label={tr("Tag on every memo it adds", "给它写的笔记自动加上的标签")}
              placeholder={tr("Tag every memo it adds (optional)", "给它写的笔记自动加标签（可不填）")}
              value={policy.stampTag === null ? [] : [policy.stampTag]}
              knownTags={tagChoices}
              onChange={([stampTag]) => change({ stampTag: stampTag ?? null })}
            />
          </Fold>
          <Fold open={reads}>
            <h4 className="access-subtitle">{tr("Editing", "修改")}</h4>
            <Choices label={tr("Editing", "修改")} value={scopeOf(policy.edit)} options={scopes} onChange={(edit) => change({ edit })} />
            <h4 className="access-subtitle">{tr("Moving to Trash", "移到回收站")}</h4>
            <Choices label={tr("Moving to Trash", "移到回收站")} value={scopeOf(policy.trash)} options={scopes} onChange={(trash) => change({ trash })} />
          </Fold>
        </section>

        <section className="review-section">
          <h3 className="review-section-title">{tr("Limits", "限制")}</h3>
          <div className="access-row">
            <label htmlFor={dailyId}>{tr("Changes per day", "每天最多写入次数")}</label>
            <input
              id={dailyId}
              className="prompt-input access-input"
              inputMode="numeric"
              value={daily}
              placeholder={tr("No limit", "不限")}
              disabled={!writes}
              autoComplete="off"
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
                setDaily(digits);
                change({ dailyWrites: digits === "" ? null : Number(digits) });
              }}
            />
          </div>
          <h4 className="access-subtitle">{tr("Stops working", "失效时间")}</h4>
          <Choices
            label={tr("Stops working", "失效时间")}
            value={lifetime}
            onChange={chooseLifetime}
            options={[
              { value: "never", label: tr("Never", "永不") },
              ...(initial.policy.expiresAt === null ? [] : [{ value: "kept", label: formatTime(initial.policy.expiresAt, locale) }]),
              ...LIFETIMES.map((days) => ({ value: String(days), label: days === 365 ? tr("In a year", "一年后") : tr(`In ${days} days`, `${days} 天后`) }))
            ]}
          />
        </section>
      </div>

      <footer className="review-foot">
        <p className={`review-note${refused || (problem && problem !== "tags-missing" && problem !== "nothing-allowed") ? " is-warn" : ""}`} aria-live="polite">
          {refused && !trimmed
            ? tr("Give it a name", "请填写名称")
            : problem
              ? policyProblemText(problem, tr)
              : !reads
                ? tr("It can’t read any memo", "它读不到任何笔记")
                : policy.read === "own"
                  ? tr("It can’t read any memo of yours", "它读不到你写的任何笔记")
                  : tr(`It can read ${count(readable, "memo")} now`, `目前能读 ${readable} 条笔记`)}
        </p>
        <div className="review-foot-actions">
          <button type="button" className="ghost-button" onClick={onCancel} disabled={busy}>
            {tr("Cancel", "取消")}
          </button>
          <button type="submit" className={`accent-button${busy ? " is-busy" : ""}`} disabled={busy}>
            {submitLabel}
          </button>
        </div>
      </footer>
    </form>
  );
}
