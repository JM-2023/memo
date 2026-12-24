import { ChevronDown, NotebookPen } from "lucide-react";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { dateKey } from "../lib/dates";
import { DEMO_MODE, resetDemo } from "../lib/demo";
import { useI18n } from "../lib/i18n";
import { loadPeriod, persistPeriod } from "../lib/sidebarMemory";
import { dayKeyOf, rangeStats, totalStats, type PeriodKind } from "../lib/stats";
import type { TagNode } from "../lib/tags";
import type { Memo } from "../lib/types";
import type { ThemeChoice } from "../lib/theme";
import { Heatmap, type HeatmapPage } from "./Heatmap";
import { LiveIcon, type LiveMark } from "./LiveIcon";
import { Menu } from "./Menu";
import { CompactNumber } from "./CompactNumber";
import { RollingText } from "./RollingText";
import { SwapText } from "./SwapText";
import { TagTree } from "./TagTree";
import { useTip } from "./Tip";
import { EASE_OUT, T_BASE, T_FAST, T_SLOW } from "../lib/motion";

interface SidebarProps {
  memos: Memo[];
  tagTree: TagNode[];
  uniqueTagCount: number;
  countsByDay: Map<string, number>;
  activeTag: string | null;
  activeDay: string | null;
  filtersActive: boolean;
  view: "memos" | "trash" | "review";
  trashCount: number;
  theme: ThemeChoice;
  pinnedTags: Map<string, string>;
  onPickTag: (path: string | null) => void;
  onPinTag: (path: string, pinned: boolean) => void;
  onRenameTag: (path: string) => void;
  onRemoveTag: (path: string) => void;
  onPickDay: (key: string | null) => void;
  onShowAll: () => void;
  onOpenTrash: () => void;
  onOpenReview: () => void;
  onOpenReviewSettings: () => void;
  onOpenModelSettings: () => void;
  onOpenStats: () => void;
  onOpenStorage: () => void;
  onSetTheme: (choice: ThemeChoice) => void;
  onChangePasscode: () => void;
  onRecoveryCode: () => void;
  onOpenAccess: () => void;
  onExportData: () => void;
  onImportData: () => void;
  onLogout: () => void;
  /** Mobile drawer state; supplied by the shell so Escape can dismiss it. */
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  /** Trails the Daily review row: today's unseen dot, or its progress while open. */
  reviewMark?: ReactNode;
}

const PERIODS: { kind: PeriodKind; en: string; zh: string }[] = [
  { kind: "week", en: "Week", zh: "周" },
  { kind: "month", en: "Month", zh: "月" },
  { kind: "year", en: "Year", zh: "年" }
];

/** How a period page is named when it holds today ("this week") or not. */
const PERIOD_NAMES: Record<PeriodKind, { en: string; zhThis: string; zhThat: string }> = {
  week: { en: "week", zhThis: "本周", zhThat: "这一周" },
  month: { en: "month", zhThis: "本月", zhThat: "这个月" },
  year: { en: "year", zhThis: "今年", zhThat: "这一年" }
};

/* One cell per choice, in the order the eye reads them: follow the system,
   then the two fixed looks. */
const THEME_OPTIONS: ({ choice: ThemeChoice; en: string; zh: string } & LiveMark)[] = [
  { choice: "system", live: "monitor", hue: "sky", en: "Follow system", zh: "跟随系统" },
  { choice: "light", live: "sun", hue: "amber", en: "Light", zh: "浅色" },
  { choice: "dark", live: "moon", hue: "indigo", en: "Dark", zh: "深色" }
];

const GLIDE_EASING = EASE_OUT;

/**
 * One selection mark for the whole sidebar. The current place — a nav row
 * or a tag row — carries a .sel-glow; when the place changes, the new row's
 * glow starts where the old one was painted and glides home, rather than
 * one row fading out while another fades in. The old position is read
 * during render, while the DOM still shows it (and mid-glide, so a quick
 * second pick carries on from the painted frame). The glow rides inside its
 * row, so a tag-tree fold or reorder that moves the row carries it along.
 * With no row to land on (a search, a facet), the old mark fades where it
 * was; arriving from none, the new one fades in. Reduced motion does both
 * at once instead of the glide: the old mark fades where it was while the
 * new one fades in on its row, and nothing travels.
 */
function useSelectionGlide(rootRef: RefObject<HTMLElement | null>, place: string | null) {
  const placeRef = useRef(place);
  // Set by a render that moved the place: the mark's rect and look as painted.
  const moveRef = useRef<{ from: DOMRect | null; radius: string; tint: string } | null>(null);
  // The row a glide has sunk to the mark's layer (see below), until it lands.
  const sunkRef = useRef<HTMLElement | null>(null);
  if (placeRef.current !== place) {
    placeRef.current = place;
    const glow = rootRef.current?.querySelector(".sel-glow:not(.is-ghost)");
    const look = glow ? getComputedStyle(glow) : null;
    moveRef.current = { from: glow?.getBoundingClientRect() ?? null, radius: look?.borderRadius ?? "", tint: look?.backgroundColor ?? "" };
  }

  useLayoutEffect(() => {
    const move = moveRef.current;
    moveRef.current = null;
    const root = rootRef.current;
    if (!move || !root) return;
    // A new place ends the glide before it: that row comes back up.
    sunkRef.current?.style.removeProperty("z-index");
    sunkRef.current = null;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = move.from;
    const glow = root.querySelector<HTMLElement>(".sel-glow:not(.is-ghost)");
    if (glow && typeof glow.animate !== "function") return;
    if (!from || from.height === 0) {
      glow?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T_BASE, easing: GLIDE_EASING });
      return;
    }
    if (reduced && glow) {
      for (const animation of glow.getAnimations()) animation.cancel();
      const to = glow.getBoundingClientRect();
      if (Math.abs(from.left - to.left) < 1 && Math.abs(from.top - to.top) < 1 && Math.abs(from.height - to.height) < 1) return;
      glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: T_BASE, easing: GLIDE_EASING });
    }
    if (!glow || reduced) {
      // Nothing to land on (or no glide, under reduced motion): the old mark
      // recedes in place. The ghost sits in the scroller's own coordinates,
      // so a scroll mid-fade carries it.
      const origin = root.getBoundingClientRect();
      const ghost = document.createElement("span");
      ghost.className = "sel-glow is-ghost";
      ghost.setAttribute("aria-hidden", "true");
      Object.assign(ghost.style, {
        inset: "auto",
        top: `${from.top - origin.top + root.scrollTop}px`,
        left: `${from.left - origin.left + root.scrollLeft}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        // Out of its row it can't inherit the row's corners, nor its hue.
        borderRadius: move.radius,
        backgroundColor: move.tint
      });
      root.appendChild(ghost);
      if (typeof ghost.animate !== "function") {
        ghost.remove();
        return;
      }
      const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: T_FAST, easing: GLIDE_EASING, fill: "forwards" });
      const drop = () => ghost.remove();
      void fade.finished.then(drop, drop);
      return;
    }
    // Cancel a glide still running before measuring where this one ends.
    for (const animation of glow.getAnimations()) animation.cancel();
    const to = glow.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    // Each place has its own hue: the mark takes the new one on as it travels.
    const tint = getComputedStyle(glow).backgroundColor;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(from.height - to.height) < 1) return;
    // The mark stays under every row's name only while its row isn't a
    // stacking context, and a clicked row is one: its press scale is still
    // easing back when the pick lands. The mark's -1 then only ranks it
    // under its own row's text, and the row paints over every row before it,
    // so a pick further down blanked each name the mark crossed. Sunk to
    // the mark's own layer for the glide, the row keeps it underneath.
    const row = glow.parentElement;
    if (row) {
      row.style.zIndex = "-1";
      sunkRef.current = row;
    }
    const glide = glow.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)`, width: `${from.width}px`, height: `${from.height}px`, backgroundColor: move.tint },
        { transform: "none", width: `${to.width}px`, height: `${to.height}px`, backgroundColor: tint }
      ],
      { duration: T_SLOW, easing: GLIDE_EASING }
    );
    const land = () => {
      if (!row || sunkRef.current !== row) return;
      row.style.removeProperty("z-index");
      sunkRef.current = null;
    };
    void glide.finished.then(land, land);
  }, [place, rootRef]);
}

function SidebarView(props: SidebarProps) {
  const { memos, tagTree, uniqueTagCount, countsByDay, activeTag, activeDay, filtersActive, view, trashCount, theme } = props;
  const { language, setLanguage, tr, count } = useI18n();
  const tip = useTip();
  // Kept across reloads (lib/sidebarMemory), so a reader who lives in the
  // month calendar doesn't land back on the week every time.
  const [period, setPeriod] = useState<PeriodKind>(loadPeriod);
  useEffect(() => persistPeriod(period), [period]);
  // Where the reader is, as one sidebar row: Trash, Daily review, All memos
  // unfiltered, or a tag. A tag stays a lens behind Trash and review, but it
  // is not the place on screen there, so its row isn't marked.
  const selectedTag = view === "memos" ? activeTag : null;
  const place = view !== "memos" ? `nav:${view}` : !filtersActive ? "nav:all" : selectedTag ? `tag:${selectedTag}` : null;
  const innerRef = useRef<HTMLDivElement>(null);
  useSelectionGlide(innerRef, place);

  useEffect(() => {
    if (!props.drawerOpen || !props.onCloseDrawer) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      props.onCloseDrawer?.();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props.drawerOpen, props.onCloseDrawer]);

  const totals = useMemo(() => totalStats(memos), [memos]);
  // The heatmap's page, as it reports it on mount and on every turn (‹ ›,
  // a key walking off the page, a day picked elsewhere): the figures count
  // the days on screen. Until the first report — before the first paint —
  // they don't render, so their drums never roll in from a placeholder.
  const [page, setPage] = useState<HeatmapPage | null>(null);
  const stats = useMemo(() => (page ? rangeStats(memos, page.start, page.end) : null), [memos, page]);
  // Local-day key of the earliest memo (dayKeyOf, not an ISO slice — the
  // stored strings are UTC and would drift near month edges).
  const minDay = useMemo(() => {
    let min: string | null = null;
    for (const memo of memos) {
      const key = dayKeyOf(memo);
      if (min === null || key < min) min = key;
    }
    return min;
  }, [memos]);

  const periodIndex = PERIODS.findIndex((option) => option.kind === period);
  // The bubble names the page the figures count ("Oct 12 – 18", "2025").
  const periodTip =
    page && stats ? { strong: `${count(stats.memoCount, "memo")} · ${count(stats.wordSum, "character")}`, text: page.label } : null;
  // A page with nothing on it says so in one line instead of two zeros.
  // "This week" while the page holds today; a page paged back to is "that".
  const todayKey = dateKey(new Date());
  const onToday = page !== null && page.start <= todayKey && todayKey <= page.end;
  const names = PERIOD_NAMES[period];
  const periodEmpty = stats !== null && stats.memoCount === 0;
  const emptyNote = onToday
    ? tr(`No memos yet this ${names.en}`, `${names.zhThis}还没有笔记`)
    : tr(`No memos that ${names.en}`, `${names.zhThat}没有笔记`);
  // The phone drawer folds the period panel into one line (app.css, 700px):
  // which page and how much, opening to the panel itself.
  const [periodOpen, setPeriodOpen] = useState(false);
  const periodBodyId = useId();
  const periodSummary = page && stats
    ? `${onToday ? tr(`This ${names.en}`, names.zhThis) : page.label} · ${
        stats.memoCount > 0 ? count(stats.memoCount, "memo") : onToday ? tr("no memos yet", "还没有笔记") : tr("no memos", "没有笔记")
      }`
    : null;

  function onPeriodKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % PERIODS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + PERIODS.length) % PERIODS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = PERIODS.length - 1;
    else return;
    event.preventDefault();
    setPeriod(PERIODS[next].kind);
    const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button[data-period]");
    buttons?.[next]?.focus({ preventScroll: true });
  }

  return (
    <div ref={innerRef} className="sidebar-inner">
      <header className="sidebar-head">
        <Menu
          align="left"
          panelClassName="settings-menu"
          trigger={(open) => (
            <button
              type="button"
              className={`user-button${open ? " is-open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={open}
            >
              <span className="user-logo" aria-hidden="true">
                <NotebookPen size={15} />
              </span>
              <span className="user-name">
                <SwapText id={language} className="locale-swap">
                  {DEMO_MODE ? tr("MEMO Demo", "MEMO 示例") : tr("My MEMO", "我的 MEMO")}
                </SwapText>
              </span>
              <ChevronDown size={15} className="user-chevron" aria-hidden="true" />
            </button>
          )}
        >
          {(close) => (
            <>
              {/* Theme is a choice among three, so it is shown as one — the
                  same track the language row uses — instead of a button that
                  named the current theme and quietly stepped to the next. */}
              <div className="action-menu__row" data-hue="coral" role="group" aria-label={tr("Theme", "主题")}>
                <LiveIcon name="contrast" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Theme", "主题")}
                </SwapText>
                <span className="lang-seg theme-seg" data-theme-choice={theme}>
                  <span className="lang-seg-thumb" aria-hidden="true" />
                  {THEME_OPTIONS.map((option) => {
                    const active = theme === option.choice;
                    return (
                      <button
                        key={option.choice}
                        type="button"
                        role="menuitemradio"
                        className={active ? "is-active" : ""}
                        data-hue={option.hue}
                        aria-checked={active}
                        aria-label={tr(option.en, option.zh)}
                        {...tip.bind({ text: tr(option.en, option.zh) })}
                        onClick={() => props.onSetTheme(option.choice)}
                      >
                        <LiveIcon name={option.live} on={active} size={16} />
                      </button>
                    );
                  })}
                </span>
              </div>
              <div className="action-menu__row" data-hue="sky" role="group" aria-label={tr("Language", "语言")}>
                <LiveIcon name="globe" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Language", "语言")}
                </SwapText>
                <span className="lang-seg" data-lang={language}>
                  <span className="lang-seg-thumb" aria-hidden="true" />
                  <button
                    type="button"
                    lang="en"
                    role="menuitemradio"
                    className={language === "en" ? "is-active" : ""}
                    aria-checked={language === "en"}
                    aria-label={tr("English interface", "英文界面")}
                    onClick={() => setLanguage("en")}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    lang="zh-CN"
                    role="menuitemradio"
                    className={language === "zh-CN" ? "is-active" : ""}
                    aria-checked={language === "zh-CN"}
                    aria-label={tr("Simplified Chinese interface", "简体中文界面")}
                    onClick={() => setLanguage("zh-CN")}
                  >
                    中文
                  </button>
                </span>
              </div>
              <button
                type="button"
                role="menuitem"
                data-hue="amber"
                onClick={() => {
                  close();
                  props.onOpenReviewSettings();
                }}
              >
                <LiveIcon name="sparkle" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {/* The same name as everywhere else, in this menu's Title Case. */}
                  {tr("Daily review settings", "每日回顾设置")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="rose"
                onClick={() => {
                  close();
                  props.onOpenModelSettings();
                }}
              >
                <LiveIcon name="brain" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Semantic search", "语义搜索")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="violet"
                onClick={() => {
                  close();
                  props.onChangePasscode();
                }}
              >
                <LiveIcon name="lock" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Change passcode", "修改密码")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="amber"
                onClick={() => {
                  close();
                  props.onRecoveryCode();
                }}
              >
                <LiveIcon name="key" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Recovery code", "恢复码")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="coral"
                onClick={() => {
                  close();
                  props.onOpenAccess();
                }}
              >
                <LiveIcon name="bot" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("AI access", "AI 访问")}
                </SwapText>
              </button>
              <span className="action-menu__sep" />
              <button
                type="button"
                role="menuitem"
                data-hue="indigo"
                onClick={() => {
                  close();
                  props.onOpenStorage();
                }}
              >
                <LiveIcon name="drive" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Storage", "存储空间")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="leaf"
                onClick={() => {
                  close();
                  props.onExportData();
                }}
              >
                <LiveIcon name="export" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Export data", "导出数据")}
                </SwapText>
              </button>
              <button
                type="button"
                role="menuitem"
                data-hue="cyan"
                onClick={() => {
                  close();
                  props.onImportData();
                }}
              >
                <LiveIcon name="import" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Import data", "导入数据")}
                </SwapText>
              </button>
              {DEMO_MODE ? (
                // The demo's notebook lives in this browser only; this lays
                // the sample notebook out again.
                <button
                  type="button"
                  role="menuitem"
                  data-hue="sky"
                  onClick={() => {
                    close();
                    void resetDemo();
                  }}
                >
                  <LiveIcon name="reset" on="pointed" />
                  <SwapText id={language} className="locale-swap">
                    {tr("Reset demo", "重置演示")}
                  </SwapText>
                </button>
              ) : null}
              <span className="action-menu__sep" />
              <button
                type="button"
                role="menuitem"
                data-hue="coral"
                onClick={() => {
                  close();
                  props.onLogout();
                }}
              >
                <LiveIcon name="exit" on="pointed" />
                <SwapText id={language} className="locale-swap">
                  {tr("Log out", "退出登录")}
                </SwapText>
              </button>
            </>
          )}
        </Menu>
      </header>

      <section className="stat-panel" aria-label={tr("Statistics", "统计")}>
        <div className="stat-row">
          <button
            type="button"
            className="stat-cell"
            onClick={props.onOpenStats}
            {...tip.bind({ strong: count(totals.memoCount, "memo"), text: tr("View detailed statistics", "查看详细统计") })}
          >
            <span className="stat-number">
              <CompactNumber value={totals.memoCount} />
            </span>
            <span className="stat-label">{tr("Memos", "笔记")}</span>
          </button>
          <button
            type="button"
            className="stat-cell"
            onClick={props.onOpenStats}
            {...tip.bind({ strong: count(uniqueTagCount, "tag"), text: tr("View detailed statistics", "查看详细统计") })}
          >
            <span className="stat-number">
              <CompactNumber value={uniqueTagCount} />
            </span>
            <span className="stat-label">{tr("Tags", "标签")}</span>
          </button>
          <button
            type="button"
            className="stat-cell"
            onClick={props.onOpenStats}
            {...tip.bind({
              strong: tr(`${count(totals.activeDays, "day")} with at least one memo`, `有笔记的天数：${count(totals.activeDays, "day")}`),
              text: tr(`${count(totals.daySpan, "day")} since the first memo`, `距首条笔记 ${count(totals.daySpan, "day")}`)
            })}
          >
            {/* Active days, not the calendar span since the first memo: a
                span reads like a streak, and it was the one figure here that
                grew whether or not anything was written. */}
            <span className="stat-number">
              <CompactNumber value={totals.activeDays} />
            </span>
            <span className="stat-label">
              {/* The phone drawer's one-line totals have room for one word. */}
              <span className="stat-label-long">{tr("Active days", "活跃天数")}</span>
              <span className="stat-label-short" aria-hidden="true">
                {tr("Days", "天")}
              </span>
            </span>
          </button>
        </div>

        {periodSummary ? (
          <button
            type="button"
            className="period-summary"
            aria-expanded={periodOpen}
            aria-controls={periodBodyId}
            onClick={() => setPeriodOpen((open) => !open)}
          >
            <span className="period-summary-text">{periodSummary}</span>
            <ChevronDown size={14} className="period-summary-chevron" aria-hidden="true" />
          </button>
        ) : null}
        <div id={periodBodyId} className={`period-body${periodOpen ? " is-open" : ""}`}>
        <div className="period-body-inner">
        <div className="period-panel">
          <div className="period-seg" role="group" aria-label={tr("Statistics period", "统计范围")}>
            <span className="period-seg-thumb" style={{ transform: `translateX(${periodIndex * 100}%)` }} aria-hidden="true" />
            {PERIODS.map((option, index) => (
              <button
                key={option.kind}
                type="button"
                data-period={option.kind}
                aria-pressed={period === option.kind}
                tabIndex={period === option.kind ? 0 : -1}
                className={period === option.kind ? "is-active" : ""}
                onClick={() => setPeriod(option.kind)}
                onKeyDown={(event) => onPeriodKeyDown(event, index)}
              >
                {tr(option.en, option.zh)}
              </button>
            ))}
          </div>
          {stats && periodTip ? (
            <button
              type="button"
              className={`period-figures${periodEmpty ? " is-empty" : ""}`}
              // A tap shows the figures' bubble on purpose (touch has no hover).
              onClick={(event) => tip.show(event.currentTarget, periodTip, { delay: 0 })}
              {...tip.bind(periodTip)}
            >
              <span aria-hidden={periodEmpty || undefined}>
                <strong>
                  <CompactNumber value={stats.memoCount} />
                </strong>{" "}
                {/* Keyed by language: a locale switch swaps instantly like the
                    rest of the UI; only plural changes roll. */}
                <RollingText
                  key={language}
                  value={stats.memoCount}
                  text={tr(stats.memoCount === 1 ? "memo" : "memos", "条笔记")}
                  align="left"
                />
              </span>
              <span className="period-sep" aria-hidden="true" />
              <span aria-hidden={periodEmpty || undefined}>
                <strong>
                  <CompactNumber value={stats.wordSum} />
                </strong>{" "}
                <RollingText
                  key={language}
                  value={stats.wordSum}
                  text={tr(stats.wordSum === 1 ? "character" : "characters", "字")}
                  align="left"
                />
              </span>
              {/* Laid over the figures, which keep the box's height: the
                  panel never jumps as a page fills or empties. */}
              <span className="period-empty" aria-hidden={!periodEmpty || undefined}>
                {emptyNote}
              </span>
            </button>
          ) : null}
        </div>

        <Heatmap
          countsByDay={countsByDay}
          minDay={minDay}
          activeDay={activeDay}
          period={period}
          onPickDay={props.onPickDay}
          onPageChange={setPage}
        />
        </div>
        </div>
      </section>

      <nav className="sidebar-nav">
        <button
          type="button"
          className={`nav-item${place === "nav:all" ? " is-active" : ""}`}
          data-hue="leaf"
          aria-current={place === "nav:all" ? "page" : undefined}
          onClick={props.onShowAll}
        >
          {place === "nav:all" ? <span className="sel-glow" aria-hidden="true" /> : null}
          <LiveIcon name="inbox" on={place === "nav:all"} />
          <span className="nav-label">{tr("All memos", "全部笔记")}</span>
          <span className="nav-count">
            <CompactNumber value={totals.memoCount} />
          </span>
        </button>
        <button
          type="button"
          className={`nav-item${view === "review" ? " is-active" : ""}`}
          data-hue="amber"
          aria-current={view === "review" ? "page" : undefined}
          onClick={props.onOpenReview}
        >
          {view === "review" ? <span className="sel-glow" aria-hidden="true" /> : null}
          <LiveIcon name="sparkle" on={view === "review"} />
          <span className="nav-label">{tr("Daily review", "每日回顾")}</span>
          {props.reviewMark}
        </button>
        <button
          type="button"
          className={`nav-item${view === "trash" ? " is-active" : ""}`}
          data-hue="violet"
          aria-current={view === "trash" ? "page" : undefined}
          onClick={props.onOpenTrash}
        >
          {view === "trash" ? <span className="sel-glow" aria-hidden="true" /> : null}
          <LiveIcon name="trash" on={view === "trash"} />
          <span className="nav-label">{tr("Trash", "回收站")}</span>
          <span className="nav-count">
            <RollingText value={trashCount} />
          </span>
        </button>
      </nav>

      <TagTree
        tree={tagTree}
        activeTag={selectedTag}
        pinnedTags={props.pinnedTags}
        onPickTag={props.onPickTag}
        onPinTag={props.onPinTag}
        onRenameTag={props.onRenameTag}
        onRemoveTag={props.onRemoveTag}
      />
    </div>
  );
}

/** Memoized: App re-renders on every keystroke, and none of that reaches here
    unless the data or a (stable) handler actually changed. */
export const Sidebar = memo(SidebarView);
