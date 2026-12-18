import { ChevronLeft, ChevronRight, Loader2, RotateCw, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { useBackdropDismiss } from "../hooks/useBackdropDismiss";
import { useLayer } from "../hooks/useLayer";
import type { SemanticSearchStatus } from "../hooks/useSemanticSearch";
import { useModalA11y } from "../hooks/useModalA11y";
import { useCloseSignal, useOverlayExit } from "../hooks/useOverlayExit";
import type { StorageReport } from "../lib/api";
import { displayUrl } from "../lib/content";
import { dateFormat } from "../lib/dates";
import { groupDuplicates, linkKey, type DuplicateReason } from "../lib/duplicates";
import { useI18n } from "../lib/i18n";
import { memoExcerpt, memoLabelLead } from "../lib/selection";
import type { MemoVectors } from "../lib/semanticNeighbors";
import { findSimilarPairs, knownSimilarPairs, type SimilarPair } from "../lib/similarPairs";
import {
  daysInTrash,
  formatBytes,
  NEARLY_FULL_RATIO,
  sortImageEntries,
  METER_NUB_RATIO,
  STALE_TRASH_DAYS,
  meterParts,
  staleTrash,
  storedBytesOf,
  storedImageEntries,
  summarizeStorage,
  type ImageSort,
  type StoragePartKey,
  type StoredImageEntry
} from "../lib/storage";
import type { Memo } from "../lib/types";
import { StoredImageButton } from "./StoredImage";
import { useTip } from "./Tip";

interface StorageModalProps {
  /** The notebook as the server holds it, Trash included. */
  memos: Memo[];
  /** Fetches the report through the owner's session guard; undefined when the session went. */
  loadReport: () => Promise<StorageReport | undefined>;
  onClose: () => void;
  /** Brings a memo's card into view — in Trash when it is there. */
  onOpenMemo: (id: string) => void;
  onOpenTrash: () => void;
  /** Permanently deletes these trashed memos; settles once the job (and its toast) has. */
  onPurge: (ids: string[]) => Promise<void>;
  /** Per-memo vectors of semantic search's index, for near-copies; null while it isn't open. */
  vectors?: MemoVectors | null;
  /** Where semantic search stands ("off" when switched off), so the look-alikes can say what they cover. */
  semanticStatus?: SemanticSearchStatus;
  /** Moves one memo to Trash, as its ⋯ does (Undo toast and all); settles once the move has — false when it did not go. */
  onTrashMemo?: (id: string) => void | Promise<boolean | void>;
  /** Bumped by the owner to close the panel the way its own ✕ does (Back). */
  closeSignal?: number;
}

/** Tiles per page of the wall: divides evenly into 3–6 columns. */
const WALL_PAGE = 60;
/** An armed delete fires only on a fresh click this long after arming (App's Empty Trash beat). */
const ARM_BEAT_MS = 450;
/** Look-alike groups shown before "Show more" (Duplicates has a page of its own). */
const DUPE_PAGE = 12;
/** Duplicates' kinds, in the order their headings stand. */
const DUPE_KINDS: readonly DuplicateReason[] = ["same-text", "nearly-same", "similar", "same-link"];

/** Storage itself, or the Duplicates page drilled into from it. */
type StoragePage = "main" | "dupes";
/** The report is read again this long after the set in Trash last changed, so a run of moves asks once. */
const REPORT_SETTLE_MS = 300;

/**
 * The page a same-link group shares, as its memos were matched: no scheme,
 * no www, no tracking parameters — not the first memo's own copy of it. The
 * line's own ellipsis cuts it, so the host and path lead.
 */
function sharedAddress(url: string): string {
  const key = linkKey(url);
  return key ? displayUrl(`https://${key}`, { shorten: false }) : displayUrl(url);
}

/** "123 MB" → figure and unit, so the unit can step down from the figure. */
function splitSize(text: string): { value: string; unit: string } {
  const at = Math.max(text.lastIndexOf(" "), text.lastIndexOf("\u00a0"));
  return at < 0 ? { value: text, unit: "" } : { value: text.slice(0, at), unit: text.slice(at + 1) };
}

export function StorageModal({
  memos,
  loadReport,
  onClose,
  onOpenMemo,
  onOpenTrash,
  onPurge,
  vectors = null,
  semanticStatus = "off",
  onTrashMemo,
  closeSignal = 0
}: StorageModalProps) {
  const { count, errorMessage, formatNumber, locale, tr } = useI18n();
  const tip = useTip();
  const [report, setReport] = useState<StorageReport | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<ImageSort>("newest");
  const [trashOnly, setTrashOnly] = useState(false);
  const [shown, setShown] = useState(WALL_PAGE);
  const [armed, setArmed] = useState(false);
  const [purging, setPurging] = useState(false);
  const [dupesShown, setDupesShown] = useState(DUPE_PAGE);
  /** Semantic near-copies from the last finished search; null until one has
      run. Pairs already found for this index (the view reopened) show at once. */
  const [pairs, setPairs] = useState<SimilarPair[] | null>(() => (vectors ? knownSimilarPairs(vectors) : null));
  /** Share of the comparisons done, in tenths, while the search runs. */
  const [comparing, setComparing] = useState<number | null>(null);
  /** Memos a row's bin has sent to Trash and that are still on their way there. */
  const [trashing, setTrashing] = useState<ReadonlySet<string>>(() => new Set());
  const [page, setPage] = useState<StoragePage>("main");
  /** Which way the last page turn went; null until the first one. */
  const [turn, setTurn] = useState<"forward" | "back" | null>(null);
  const armedAtRef = useRef(0);
  const now = useMemo(() => Date.now(), []);

  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const reviewRef = useRef<HTMLButtonElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const mainPageRef = useRef<HTMLDivElement>(null);
  const dupePageRef = useRef<HTMLDivElement>(null);
  /** The row whose bin was pressed, and where it stood among the bins. */
  const leavingRowRef = useRef<{ id: string; index: number } | null>(null);
  /** The set in Trash changed since the report was last asked for. */
  const reportStaleRef = useRef(false);
  const callbacksRef = useRef({ onClose, onOpenMemo, onOpenTrash, loadReport });
  callbacksRef.current = { onClose, onOpenMemo, onOpenTrash, loadReport };
  // Esc steps back out of Duplicates before it closes the panel.
  const overlayRef = useModalA11y<HTMLDivElement>({ onEscape: () => (page === "dupes" ? backToStorage() : requestClose()), initialFocusRef: closeButtonRef });
  const exit = useOverlayExit(overlayRef);
  const closing = exit.closing;
  const backdrop = useBackdropDismiss(requestClose);
  useCloseSignal(closeSignal, requestClose);

  const loadSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const refresh = useCallback(() => {
    if (!mountedRef.current) return;
    const seq = ++loadSeqRef.current;
    reportStaleRef.current = false;
    setLoading(true);
    callbacksRef.current.loadReport().then(
      (next) => {
        if (seq !== loadSeqRef.current) return;
        setLoading(false);
        if (!next) return;
        setReport(next);
        setFailure(null);
      },
      (cause: unknown) => {
        if (seq !== loadSeqRef.current) return;
        setLoading(false);
        setFailure(errorMessage(cause, "Couldn’t measure storage.", "无法读取存储用量"));
      }
    );
  }, [errorMessage]);
  useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => {
      // A purge that settles after the panel has gone asks for nothing more.
      mountedRef.current = false;
      loadSeqRef.current += 1;
    };
  }, [refresh]);

  function leave(callback: () => void) {
    if (exit.closingRef.current) return;
    tip.hide();
    exit.leave(callback);
  }

  function requestClose() {
    leave(() => callbacksRef.current.onClose());
  }

  // Duplicates is a page inside the panel, not a dialog over it: Storage
  // stays mounted underneath (hidden and inert), so its scroll, its image
  // wall and its entrance stay as they were; Back, Esc and the chevron
  // return to it, and focus lands on the button that went in.
  function openDuplicates() {
    tip.hide();
    setTurn("forward");
    setPage("dupes");
  }
  function backToStorage() {
    tip.hide();
    setTurn("back");
    setPage("main");
  }
  useLayer(page === "dupes", backToStorage, { leaving: closing });
  useLayoutEffect(() => {
    const main = mainPageRef.current;
    if (!main) return;
    main.inert = page !== "main";
    // Under Duplicates, Storage keeps the height the panel had as the page
    // turned. A memo binned there is in Trash at once, and Storage, growing
    // its Trash line out of sight, would lift a phone's sheet (sized to its
    // content, held to the bottom) under the reader's thumb. Back on
    // Storage it takes its own height again, as the page turns.
    const held = page === "dupes" ? (pagesRef.current?.offsetHeight ?? 0) : 0;
    main.style.height = held > 0 ? `${held}px` : "";
  }, [page]);
  useEffect(() => {
    if (turn === null) return;
    if (page === "dupes") titleRef.current?.focus({ preventScroll: true });
    else (reviewRef.current ?? closeButtonRef.current)?.focus({ preventScroll: true });
  }, [page, turn]);

  // Sizes are shown once they are known: the report's, or — when it could
  // not be fetched — estimates, so the wall still sorts and reads offline.
  const sized = report !== null || failure !== null;
  const bytes = (value: number) => formatBytes(value, locale);

  const summary = useMemo(() => (report ? summarizeStorage(report) : null), [report]);
  const drawnParts = useMemo(() => (summary ? meterParts(summary) : null), [summary]);
  const trashed = useMemo(() => memos.filter((memo) => memo.deletedAt), [memos]);
  const stale = useMemo(() => staleTrash(memos, now), [memos, now]);
  const staleBytes = useMemo(() => storedBytesOf(stale, report), [stale, report]);
  const trashBytes = report ? report.trash.textBytes + report.trash.imageBytes : storedBytesOf(trashed, null);

  const entries = useMemo(() => storedImageEntries(memos, report), [memos, report]);
  const trashImageCount = useMemo(() => entries.reduce((sum, entry) => sum + (entry.memo.deletedAt ? 1 : 0), 0), [entries]);
  const scoped = trashOnly && trashImageCount > 0;
  const wall = useMemo(() => {
    const pool = scoped ? entries.filter((entry) => entry.memo.deletedAt) : entries;
    return sortImageEntries(pool, sort);
  }, [entries, scoped, sort]);
  const wallBytes = useMemo(() => wall.reduce((sum, entry) => sum + entry.bytes, 0), [wall]);
  const visible = wall.slice(0, shown);
  const more = wall.length - visible.length;

  // Look-alikes among the live memos. Identical text and shared links are
  // read at once; near-copies come from the pair search over the vectors
  // (lib/similarPairs), which keeps what it found for the session: the first
  // look compares the notebook once, every later index — a sync, a memo
  // trashed here, semantic search still reading memos — only the memos that
  // are new or changed. A search that fits in one slice never shows as
  // pending; a longer one reports how far it got.
  useEffect(() => {
    if (!vectors) {
      setComparing(null);
      return;
    }
    let alive = true;
    void findSimilarPairs(vectors, {
      shouldContinue: () => alive,
      onProgress: (done) => {
        if (alive) setComparing(Math.floor(done * 10) / 10);
      }
    }).then(
      (found) => {
        if (!alive || !found) return;
        setPairs(found);
        setComparing(null);
      },
      () => {
        if (alive) setComparing(null);
      }
    );
    return () => {
      alive = false;
    };
  }, [vectors]);
  const liveMemos = useMemo(() => memos.filter((memo) => !memo.deletedAt), [memos]);
  const memoById = useMemo(() => new Map(liveMemos.map((memo) => [memo.id, memo])), [liveMemos]);
  // A pass over an older index still answers for the memos it compared.
  const dupes = useMemo(() => groupDuplicates(liveMemos, pairs), [liveMemos, pairs]);
  // A memo can stand in two groups (the same text as one memo, the same
  // link as another): the sentence counts memos, not rows.
  const dupeMemoCount = useMemo(() => new Set(dupes.flatMap((group) => group.ids)).size, [dupes]);
  const shownDupes = dupes.slice(0, dupesShown);
  const moreDupes = dupes.length - shownDupes.length;
  const semanticPending = comparing !== null || (semanticStatus !== "off" && semanticStatus !== "error" && semanticStatus !== "model-missing" && !pairs);

  // The figures are the server's as of the last report. A memo sent to Trash
  // from Duplicates, brought back by the toast's Undo or changed on another
  // device moves between them, so the report is read again once the set in
  // Trash has settled — else Storage would show the old split on the way
  // back from the page that just changed it.
  const trashedKey = trashed.map((memo) => memo.id).join(",");
  const reportedTrashRef = useRef(trashedKey);
  useEffect(() => {
    if (reportedTrashRef.current === trashedKey) return;
    reportedTrashRef.current = trashedKey;
    reportStaleRef.current = true;
    const timer = window.setTimeout(() => {
      if (reportStaleRef.current) refresh();
    }, REPORT_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [trashedKey, refresh]);

  // A row leaves once its memo is in Trash. Focus that stood on it (its bin
  // was just pressed) moves to the row that takes its place — the next copy
  // to judge — rather than back to the top of the dialog; the title takes it
  // when that was the last row.
  useLayoutEffect(() => {
    const leaving = leavingRowRef.current;
    if (!leaving || memoById.has(leaving.id)) return;
    leavingRowRef.current = null;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active !== overlayRef.current && active.isConnected) return;
    const bins = dupePageRef.current?.querySelectorAll<HTMLElement>(".dupe-trash") ?? [];
    const next = bins.length > 0 ? bins[Math.min(leaving.index, bins.length - 1)] : titleRef.current;
    next?.focus({ preventScroll: true });
  }, [memoById, overlayRef]);

  function trashRow(id: string, bin: HTMLElement) {
    if (!onTrashMemo || trashing.has(id)) return;
    tip.hide();
    const bins = [...(dupePageRef.current?.querySelectorAll<HTMLElement>(".dupe-trash") ?? [])];
    leavingRowRef.current = { id, index: Math.max(0, bins.indexOf(bin)) };
    setTrashing((current) => new Set(current).add(id));
    // The row goes when the memo does; a move that failed (its toast says
    // why) gives the row back its bin.
    void Promise.resolve(onTrashMemo(id))
      .catch(() => false)
      .then((moved) => {
        if (!mountedRef.current) return;
        // The row stays, so there is no place of its to hand focus on from.
        if (moved === false && leavingRowRef.current?.id === id) leavingRowRef.current = null;
        setTrashing((current) => {
          if (!current.has(id)) return current;
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      });
  }

  // A purge shrinks the stale list under the armed button: the arm is for
  // the set it named, so any change to that set disarms it.
  const staleKey = stale.map((memo) => memo.id).join(",");
  useEffect(() => setArmed(false), [staleKey]);

  async function pressPurge(event: ReactMouseEvent<HTMLButtonElement>) {
    if (purging || stale.length === 0) return;
    if (!armed) {
      armedAtRef.current = performance.now();
      setArmed(true);
      return;
    }
    // The armed label lands under the cursor at once, so a double-click
    // must not carry through to a permanent delete.
    if (event.detail > 1 || performance.now() - armedAtRef.current < ARM_BEAT_MS) return;
    setPurging(true);
    try {
      await onPurge(stale.map((memo) => memo.id));
    } finally {
      setPurging(false);
      setArmed(false);
      refresh();
    }
  }

  const percent = (ratio: number) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: ratio > 0 && ratio < 0.1 ? 1 : 0 }).format(ratio);
  const dayFormat = dateFormat(locale, { year: "numeric", month: "short", day: "numeric" });

  const partNames: Record<StoragePartKey, string> = {
    images: tr("Images", "图片"),
    text: tr("Text", "文字"),
    trash: tr("Trash", "回收站"),
    other: tr("Other", "其他")
  };
  const partSubs: Record<StoragePartKey, string> = report
    ? {
        images: count(report.notes.images, "image"),
        text: count(report.notes.memos, "memo"),
        trash: count(report.trash.memos, "memo"),
        other: tr("Indexes and sync history", "索引与同步记录")
      }
    : { images: "", text: "", trash: "", other: "" };

  function heroNote() {
    if (!summary) {
      if (failure) return <span className="storage-failure">{failure}</span>;
      return tr("Measuring…", "正在计算…");
    }
    const free = bytes(Math.max(0, summary.limit - summary.used));
    const limit = bytes(summary.limit);
    if (summary.ratio >= 1) {
      return (
        <>
          <strong>{tr("Full.", "已满。")}</strong>
          {tr(" New memos and images can’t be saved until space is freed.", "释放空间之前，新的笔记和图片都无法保存。")}
        </>
      );
    }
    if (summary.ratio >= NEARLY_FULL_RATIO) {
      return (
        <>
          <strong>{tr("Nearly full.", "快满了。")}</strong>
          {tr(` ${free} left — at ${limit}, new memos and images stop saving.`, `还剩 ${free}，到 ${limit} 时将无法再保存新的笔记和图片。`)}
        </>
      );
    }
    // The figure above already says "of 500 MB", so this line gives only
    // what that leaves: the share used and the room left. Under 1% a
    // decimal reads as precision nobody needs ("0.1%"): say it the way the
    // nub shows it.
    if (summary.ratio < METER_NUB_RATIO) {
      return tr(`Under ${percent(METER_NUB_RATIO)} used · ${free} free`, `已用不到 ${percent(METER_NUB_RATIO)} · 剩余 ${free}`);
    }
    return tr(`${percent(summary.ratio)} used · ${free} free`, `已用 ${percent(summary.ratio)} · 剩余 ${free}`);
  }

  const used = summary ? splitSize(bytes(summary.used)) : null;
  const meterLabel = summary
    ? tr(
        `${bytes(summary.used)} of ${bytes(summary.limit)} used: ${summary.parts.map((part) => `${partNames[part.key]} ${bytes(part.bytes)}`).join(", ")}`,
        `已用 ${bytes(summary.used)}，共 ${bytes(summary.limit)}：${summary.parts.map((part) => `${partNames[part.key]} ${bytes(part.bytes)}`).join("，")}`
      )
    : tr("Measuring storage", "正在计算存储用量");

  function trashLine() {
    if (trashed.length === 0) return tr("Trash is empty.", "回收站是空的。");
    if (stale.length === 0) {
      return sized
        ? tr(
            `Nothing has been in Trash for over ${STALE_TRASH_DAYS} days. Emptying it would free ${bytes(trashBytes)}.`,
            `回收站里没有超过 ${STALE_TRASH_DAYS} 天的笔记。清空回收站可释放 ${bytes(trashBytes)}。`
          )
        : tr(`Nothing has been in Trash for over ${STALE_TRASH_DAYS} days.`, `回收站里没有超过 ${STALE_TRASH_DAYS} 天的笔记。`);
    }
    // When every trashed memo is old, what they hold is the Trash figure
    // right above: name the size only when it is a part of it.
    const held = sized && stale.length < trashed.length ? tr(`, holding ${bytes(staleBytes)}`, `，占用 ${bytes(staleBytes)}`) : "";
    return (
      <>
        <strong>{count(stale.length, "memo")}</strong>
        {tr(
          ` ${stale.length === 1 ? "has" : "have"} been in Trash for over ${STALE_TRASH_DAYS} days${held}.`,
          `在回收站里已超过 ${STALE_TRASH_DAYS} 天${held}。`
        )}
      </>
    );
  }

  function tileLabel(entry: StoredImageEntry): string {
    const lead = memoLabelLead(entry.memo.content);
    const size = sized ? bytes(entry.bytes) : "";
    const where = entry.memo.deletedAt ? tr("in Trash", "回收站中") : dayFormat.format(new Date(entry.memo.createdAt));
    const parts = [lead, where, size].filter(Boolean).join(tr(", ", "，"));
    return tr(`Open memo: ${parts}`, `打开笔记：${parts}`);
  }

  function tileWhen(memo: Memo): string {
    if (!memo.deletedAt) return dayFormat.format(new Date(memo.createdAt));
    const days = daysInTrash(memo, now);
    return days === 0 ? tr("Trashed today", "今天移入回收站") : tr(`Trashed ${count(days, "day")} ago`, `${count(days, "day")}前移入回收站`);
  }

  const reasonLabels: Record<DuplicateReason, string> = {
    "same-text": tr("Same text", "内容相同"),
    "nearly-same": tr("Nearly the same", "几乎相同"),
    similar: tr("Very similar", "非常相似"),
    "same-link": tr("Same link", "链接相同")
  };

  function dupeLine() {
    if (dupes.length === 0) {
      if (semanticPending) {
        return comparing !== null && comparing > 0
          ? tr(`Looking for memos that repeat each other… ${percent(comparing)}`, `正在查找彼此重复的笔记… ${percent(comparing)}`)
          : tr("Looking for memos that repeat each other…", "正在查找彼此重复的笔记…");
      }
      const base = tr("No duplicates found.", "没有发现重复的笔记。");
      // Without the vectors only exact copies and shared links were checked.
      return !vectors && (semanticStatus === "off" || semanticStatus === "model-missing")
        ? `${base}${tr(" Turn on semantic search to also catch near-copies.", "开启语义搜索后，还能找出近似的副本。")}`
        : base;
    }
    return (
      <>
        <strong>{count(dupeMemoCount, "memo")}</strong>
        {tr(` look like copies of one another, in ${count(dupes.length, "group")}.`, `看起来彼此重复，共 ${count(dupes.length, "group")}。`)}
      </>
    );
  }

  /** While groups are on screen and the meaning pass still runs. */
  function comparingNote() {
    if (dupes.length === 0 || !semanticPending) return null;
    return (
      <p className="dupe-pending" role="status">
        <Loader2 size={13} className="spin" aria-hidden="true" />
        {comparing !== null && comparing > 0
          ? tr(`Comparing by meaning… ${percent(comparing)}`, `正在按意思比对… ${percent(comparing)}`)
          : tr("Comparing by meaning…", "正在按意思比对…")}
      </p>
    );
  }

  function dupeRow(id: string) {
    const memo = memoById.get(id);
    if (!memo) return null;
    const day = dayFormat.format(new Date(memo.createdAt));
    const lead = memoLabelLead(memo.content) || day;
    const trashTip = tip.bind({ text: tr("Move to Trash", "移入回收站") });
    const leaving = trashing.has(id);
    // A memo with no words to show (a rule, a lone picture link) still gets a line.
    const excerpt = memoExcerpt(memo.content, 140) || Array.from(memo.content.trim().split("\n")[0]).slice(0, 140).join("");
    return (
      <li key={id} className={`dupe-memo${leaving ? " is-leaving" : ""}`}>
        <button
          type="button"
          className="dupe-open"
          aria-label={tr(`Open memo: ${lead}, ${day}`, `打开笔记：${lead}，${day}`)}
          onClick={() => leave(() => callbacksRef.current.onOpenMemo(id))}
        >
          <span className="dupe-excerpt">{excerpt}</span>
          <time className="dupe-when" dateTime={memo.createdAt}>
            {day}
          </time>
        </button>
        {onTrashMemo ? (
          <button
            type="button"
            className="icon-button dupe-trash"
            aria-label={tr(`Move to Trash: ${lead}, ${day}`, `移入回收站：${lead}，${day}`)}
            aria-disabled={leaving || undefined}
            {...trashTip}
            onClick={(event) => trashRow(id, event.currentTarget)}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        ) : null}
      </li>
    );
  }

  const purgeLabel = purging
    ? tr("Deleting…", "正在删除…")
    : armed
      ? tr(`Delete ${count(stale.length, "memo")} forever?`, `彻底删除 ${count(stale.length, "memo")}？`)
      : tr("Delete forever", "彻底删除");

  return (
    <div
      ref={overlayRef}
      className={`overlay stats-overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={tr("Storage", "存储空间")}
      aria-busy={purging || undefined}
      tabIndex={-1}
      {...backdrop}
    >
      <div className="stats-modal storage-modal" onClick={(event) => event.stopPropagation()}>
        <header className={`stats-head${page === "dupes" ? " has-back" : ""}`}>
          {page === "dupes" ? (
            <button type="button" className="icon-button stats-back" onClick={backToStorage} aria-label={tr("Back to Storage", "返回存储空间")}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          ) : null}
          <h2 ref={titleRef} tabIndex={-1}>
            <span key={page} className={turn ? "stats-swap" : undefined}>
              {page === "dupes" ? tr("Duplicates", "重复笔记") : tr("Storage", "存储空间")}
            </span>
          </h2>
          <button ref={closeButtonRef} type="button" className="icon-button stats-close" onClick={requestClose} aria-label={tr("Close", "关闭")}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div ref={pagesRef} className="storage-pages">
          <div
            ref={mainPageRef}
            className={`storage-page${page !== "main" ? " is-away" : turn === "back" ? " is-back" : ""}`}
            aria-hidden={page !== "main" || undefined}
          >
            <div className="stats-body scroll-edges">
              {/* The database against its ceiling: one figure, a sentence that
                  says how close it is in words, and the meter split by what
                  fills it. */}
              <section className="stats-section storage-overview" aria-busy={loading || undefined}>
                <div className="storage-hero">
                  <p className="storage-hero-line">
                    {used ? (
                      <span key={used.value + used.unit} className="stats-swap">
                        <span className="stats-hero-value">{used.value}</span>
                        <span className="stats-hero-unit"> {used.unit}</span>
                      </span>
                    ) : (
                      <span className="stats-hero-value is-pending" aria-hidden="true">
                        —
                      </span>
                    )}
                    {summary ? <span className="storage-hero-limit">{tr(`of ${bytes(summary.limit)}`, `/ ${bytes(summary.limit)}`)}</span> : null}
                    {summary && !summary.measured ? <span className="storage-hero-limit">{tr("(estimated)", "（估算）")}</span> : null}
                  </p>
                  {/* The sentence is what is read out when the figure lands or
                      fails, not every number around it. */}
                  <p className="stats-hero-note storage-hero-note" aria-live="polite">
                    <span key={summary ? `${summary.used}|${summary.limit}` : failure ?? "pending"} className="stats-swap">
                      {heroNote()}
                    </span>
                    {failure && !loading ? (
                      <button type="button" className="ghost-button storage-retry" onClick={refresh}>
                        <RotateCw size={14} aria-hidden="true" />
                        {tr("Try again", "重试")}
                      </button>
                    ) : null}
                  </p>
                </div>
                <div className="storage-meter" role="img" aria-label={meterLabel}>
                  {drawnParts ? (
                    <span className="storage-meter-fill">
                      {drawnParts
                        .filter((part) => part.bytes > 0)
                        .map((part) => (
                          <span
                            key={part.key}
                            className={`storage-meter-part is-${part.key}`}
                            style={{ "--share": `${(part.bytes / summary!.limit) * 100}%` } as CSSProperties}
                          />
                        ))}
                    </span>
                  ) : summary ? (
                    <span className="storage-meter-nub" />
                  ) : null}
                </div>
                <dl className="stats-kpis storage-kpis">
                  {summary?.parts.map((part) => {
                    const size = splitSize(bytes(part.bytes));
                    return (
                      <div key={part.key} className="stats-kpi">
                        <dt className="stats-kpi-label">
                          <span className={`storage-swatch is-${part.key}`} aria-hidden="true" />
                          {partNames[part.key]}
                        </dt>
                        <dd className="stats-kpi-value">
                          <span key={size.value} className="stats-swap">
                            {size.value}
                            <span className="stats-kpi-unit"> {size.unit}</span>
                          </span>
                        </dd>
                        <dd className="stats-kpi-sub">{partSubs[part.key] || " "}</dd>
                      </div>
                    );
                  }) ??
                    (["images", "text", "trash", "other"] as const).map((key) => (
                      <div key={key} className="stats-kpi">
                        <dt className="stats-kpi-label">
                          <span className={`storage-swatch is-${key}`} aria-hidden="true" />
                          {partNames[key]}
                        </dt>
                        <dd className="stats-kpi-value is-pending">—</dd>
                        <dd className="stats-kpi-sub"> </dd>
                      </div>
                    ))}
                </dl>
              </section>

              {/* Trash is the one share a single action gives back. What has
                  sat there longest goes first; the rest stays a visit away. */}
              <section className="stats-section" style={{ animationDelay: "0.03s" }}>
                {/* No count beside the title: the Trash figure above already
                    gives it, memos and bytes. */}
                <div className="stats-section-head">
                  <h3 className="stats-section-title">{tr("Trash", "回收站")}</h3>
                </div>
                <div className="storage-trash">
                  <p className="storage-trash-line">{trashLine()}</p>
                  {trashed.length > 0 ? (
                    <div className="storage-trash-actions">
                      {stale.length > 0 ? (
                        <button
                          type="button"
                          className={`trash-empty-button${armed || purging ? " is-confirm" : ""}`}
                          aria-disabled={purging || undefined}
                          onClick={(event) => void pressPurge(event)}
                          onBlur={() => {
                            if (!purging) setArmed(false);
                          }}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>{purgeLabel}</span>
                        </button>
                      ) : null}
                      <button type="button" className="ghost-button storage-go" onClick={() => leave(() => callbacksRef.current.onOpenTrash())}>
                        {tr("Open Trash", "打开回收站")}
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </section>

              {/* Memos that repeat each other — identical text, a near-copy
                  (semantic search's vectors, compared on this device) or the
                  same link — said in one sentence; the groups themselves are a
                  page of their own, so a notebook full of look-alikes never
                  stretches Storage. */}
              <section className="stats-section" style={{ animationDelay: "0.06s" }} aria-busy={semanticPending || undefined}>
                <div className="stats-section-head">
                  <h3 className="stats-section-title">{tr("Duplicates", "重复笔记")}</h3>
                </div>
                <div className="dupe-summary">
                  <div className="dupe-summary-text">
                    <p className="dupe-line" aria-live={page === "main" ? "polite" : undefined}>
                      {dupes.length === 0 && semanticPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : null}
                      <span>{dupeLine()}</span>
                    </p>
                    {comparingNote()}
                  </div>
                  {dupes.length > 0 ? (
                    <button ref={reviewRef} type="button" className="ghost-button dupe-review" onClick={openDuplicates}>
                      {tr("Review", "查看")}
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </section>

              {/* Every stored attachment, newest or largest first; each opens
                  the memo it belongs to. Linked pictures are not stored here. */}
              <section className="stats-section" style={{ animationDelay: "0.09s" }}>
                <div className="stats-section-head storage-wall-head">
                  <div className="storage-wall-title">
                    <h3 className="stats-section-title">{tr("Images", "图片")}</h3>
                    {/* The count repeats the Images figure above unless the wall
                        holds something else: Trash's images too, or Trash's alone. */}
                    {entries.length > 0 && (scoped || trashImageCount > 0) ? (
                      <p className="storage-wall-note">{`${count(wall.length, "image")}${sized ? ` · ${bytes(wallBytes)}` : ""}`}</p>
                    ) : null}
                  </div>
                  {entries.length > 0 ? (
                    <div className="storage-wall-controls">
                      {trashImageCount > 0 ? (
                        <span className="lang-seg storage-seg" data-on={scoped ? "second" : "first"} role="group" aria-label={tr("Show images from", "显示范围")}>
                          <span className="lang-seg-thumb" aria-hidden="true" />
                          <button type="button" className={scoped ? "" : "is-active"} aria-pressed={!scoped} onClick={() => setTrashOnly(false)}>
                            {tr("All", "全部")}
                          </button>
                          <button type="button" className={scoped ? "is-active" : ""} aria-pressed={scoped} onClick={() => setTrashOnly(true)}>
                            {tr("In Trash", "回收站")}
                          </button>
                        </span>
                      ) : null}
                      <span className="lang-seg storage-seg" data-on={sort === "largest" ? "second" : "first"} role="group" aria-label={tr("Sort images", "图片排序")}>
                        <span className="lang-seg-thumb" aria-hidden="true" />
                        <button type="button" className={sort === "newest" ? "is-active" : ""} aria-pressed={sort === "newest"} onClick={() => setSort("newest")}>
                          {tr("Newest", "最新")}
                        </button>
                        <button type="button" className={sort === "largest" ? "is-active" : ""} aria-pressed={sort === "largest"} onClick={() => setSort("largest")}>
                          {tr("Largest", "最大")}
                        </button>
                      </span>
                    </div>
                  ) : null}
                </div>
                {/* Said as a sentence, like Trash's and Duplicates', not as the
                    count's small print under the title. */}
                {entries.length === 0 ? (
                  <p className="storage-wall-empty">
                    {tr("No stored images. Linked images aren’t stored and take no space.", "没有存储的图片。图片链接不占用存储空间。")}
                  </p>
                ) : null}
                {visible.length > 0 ? (
                  <ul key={`${sort}|${scoped}`} className="storage-wall" aria-label={tr("Stored images", "已存储的图片")}>
                    {visible.map((entry) => {
                      const lead = memoLabelLead(entry.memo.content);
                      const hover = lead ? tip.bind({ text: lead }) : null;
                      return (
                        <li
                          key={entry.image.id}
                          className={`storage-tile${entry.memo.deletedAt ? " is-trashed" : ""}`}
                          onPointerEnter={hover?.onPointerEnter}
                          onPointerLeave={hover?.onPointerLeave}
                        >
                          <StoredImageButton
                            image={entry.image}
                            sizing="thumb"
                            label={tileLabel(entry)}
                            onOpen={() => leave(() => callbacksRef.current.onOpenMemo(entry.memo.id))}
                          />
                          <span className="storage-tile-size" aria-hidden="true">
                            {sized ? bytes(entry.bytes) : " "}
                          </span>
                          <span className="storage-tile-when" aria-hidden="true">
                            {tileWhen(entry.memo)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {more > 0 ? (
                  <button type="button" className="ghost-button storage-more" onClick={() => setShown((value) => value + WALL_PAGE)}>
                    {tr(`Show ${formatNumber(Math.min(WALL_PAGE, more))} more`, `再显示 ${formatNumber(Math.min(WALL_PAGE, more))} 张`)}
                  </button>
                ) : null}
              </section>
            </div>
          </div>

          {/* Duplicates, drilled into from Storage: the sentence again, then
              the groups under one heading per kind. Each row opens its memo
              or moves that one memo to Trash; nothing is merged for the
              reader. */}
          {page === "dupes" ? (
            <div className={`storage-page${turn === "forward" ? " is-forward" : ""}`}>
              <div ref={dupePageRef} className="stats-body scroll-edges dupe-page" aria-busy={semanticPending || undefined}>
                <div className="dupe-intro">
                  <p className="dupe-line" aria-live="polite">
                    {dupes.length === 0 && semanticPending ? <Loader2 size={14} className="spin" aria-hidden="true" /> : null}
                    <span>{dupeLine()}</span>
                  </p>
                  {dupes.length > 0 ? (
                    <p className="dupe-hint">
                      {tr("Open a memo to see it in place, or move the copy you don’t need to Trash.", "打开笔记可在原处查看；不需要的副本可以移入回收站。")}
                    </p>
                  ) : null}
                  {comparingNote()}
                </div>
                {DUPE_KINDS.map((kind) => {
                  const groups = shownDupes.filter((group) => group.reason === kind);
                  if (groups.length === 0) return null;
                  const total = dupes.reduce((sum, group) => sum + (group.reason === kind ? 1 : 0), 0);
                  return (
                    <section key={kind} className="stats-section dupe-kind">
                      <div className="stats-section-head">
                        <h3 className="stats-section-title">{reasonLabels[kind]}</h3>
                        <p className="stats-section-note">{count(total, "group")}</p>
                      </div>
                      <ul className="dupe-groups">
                        {groups.map((group) => (
                          <li key={group.ids.join(",")} className="dupe-group">
                            {group.link ? <p className="dupe-link">{sharedAddress(group.link)}</p> : null}
                            <ul className="dupe-memos">{group.ids.map(dupeRow)}</ul>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })}
                {moreDupes > 0 ? (
                  <button type="button" className="ghost-button storage-more" onClick={() => setDupesShown((value) => value + DUPE_PAGE)}>
                    {tr(`Show ${formatNumber(Math.min(DUPE_PAGE, moreDupes))} more`, `再显示 ${formatNumber(Math.min(DUPE_PAGE, moreDupes))} 组`)}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
