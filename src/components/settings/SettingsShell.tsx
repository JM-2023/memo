import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  Activity,
  createContext,
  use,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject
} from "react";
import { boopCard, useBackdropDismiss } from "../../hooks/useBackdropDismiss";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useModalA11y } from "../../hooks/useModalA11y";
import { useCloseSignal, useOverlayExit } from "../../hooks/useOverlayExit";
import { useI18n } from "../../lib/i18n";
import { LiveIcon, type LiveMark } from "../LiveIcon";
import { SwapText } from "../SwapText";

export type SettingsSection = "general" | "review" | "semantic" | "security" | "access" | "storage";
/** A page a section opens over its own first one, when the app has to know (changing the passcode pauses sync). */
export type SettingsPage = "passcode" | "recovery";
export interface SettingsPlace {
  /** null: the list of sections, a page of its own on a phone. A wide panel shows it beside General. */
  section: SettingsSection | null;
  page?: SettingsPage;
}

const SECTIONS: (LiveMark & { id: SettingsSection; en: string; zh: string })[] = [
  { id: "general", live: "sliders", hue: "cyan", en: "General", zh: "通用" },
  { id: "review", live: "sparkle", hue: "amber", en: "Daily review", zh: "每日回顾" },
  { id: "semantic", live: "brain", hue: "rose", en: "Semantic search", zh: "语义搜索" },
  { id: "security", live: "lock", hue: "violet", en: "Security", zh: "安全" },
  { id: "access", live: "bot", hue: "coral", en: "AI access", zh: "AI 访问" },
  { id: "storage", live: "drive", hue: "indigo", en: "Storage", zh: "存储空间" }
];

/** Too narrow for the list and a section side by side: one at a time (app.css, "Settings"). */
const NARROW_QUERY = "(max-width: 760px)";

/**
 * How a dismissal came: the panel's own ✕ or another section picked, Esc, or
 * a stray one (a click on the backdrop, a sheet pulled down, Back).
 */
export type DismissWay = "close" | "escape" | "stray";

export interface PaneGuard {
  /** One page back inside the section; false when it is on its first. */
  step?: () => boolean;
  /** True while a dismissal that came this way must leave the page as it is. */
  holds?: (way: DismissWay) => boolean;
  /** Work is under way that nothing may interrupt: no way out at all. */
  locked?: boolean;
}

interface SettingsHost {
  narrow: boolean;
  closing: boolean;
  /** Plays the panel's exit, then calls back. */
  leave: (after: () => void) => boolean;
  /** Leaves as the ✕ does. */
  close: () => void;
  boop: () => void;
  toList: () => void;
  guards: RefObject<Map<SettingsSection, PaneGuard>>;
  setLocked: (locked: boolean) => void;
}

const HostContext = createContext<SettingsHost | null>(null);
const SectionContext = createContext<{ section: SettingsSection; titleId: string } | null>(null);

function useHost(): SettingsHost {
  const host = use(HostContext);
  if (!host) throw new Error("A settings pane needs a SettingsShell around it.");
  return host;
}

function useSection() {
  const section = use(SectionContext);
  if (!section) throw new Error("A settings pane needs a SettingsShell around it.");
  return section;
}

/** What a section gets from the panel it is in, and how it holds the panel for its own sake. */
export function useSettingsPane(guard: PaneGuard = {}): Pick<SettingsHost, "leave" | "close" | "boop" | "closing"> {
  const { guards, setLocked, leave, close, boop, closing } = useHost();
  const { section } = useSection();
  // Kept while the section is out of sight: a draft left in it still counts.
  useLayoutEffect(() => {
    guards.current.set(section, guard);
  });
  const locked = guard.locked === true;
  useLayoutEffect(() => {
    setLocked(locked);
    return () => setLocked(false);
  }, [locked, setLocked]);
  return { leave, close, boop, closing };
}

interface PaneHeadProps {
  title: ReactNode;
  /** One page back inside the section. Without it, a narrow panel's arrow goes back to the list. */
  onBack?: () => void;
  backLabel?: string;
  backDisabled?: boolean;
  titleRef?: Ref<HTMLHeadingElement>;
}

/** A section's title row. The ✕ over its end is the panel's own. */
export function PaneHead({ title, onBack, backLabel, backDisabled, titleRef }: PaneHeadProps) {
  const { tr } = useI18n();
  const { narrow, toList } = useHost();
  const { titleId } = useSection();
  const back = onBack ?? (narrow ? toList : null);
  return (
    <header className={`settings-head${back ? " has-back" : ""}`}>
      {back ? (
        <button type="button" className="icon-button settings-back" onClick={back} disabled={backDisabled} aria-label={onBack ? backLabel : tr("All settings", "全部设置")}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
      ) : null}
      <h2 id={titleId} ref={titleRef} tabIndex={-1}>
        {title}
      </h2>
    </header>
  );
}

interface SettingsShellProps {
  place: SettingsPlace;
  onNavigate: (place: SettingsPlace) => void;
  onClose: () => void;
  /** Bumped by Back: one page back, then out. */
  closeSignal?: number;
  children: (section: SettingsSection) => ReactNode;
}

/**
 * Settings, one dialog: the sections down its side and the one picked beside
 * them. A narrow window shows the list or the section, one page each. A
 * section stays as it was left while another is looked at (a half-made
 * choice in Daily review is still there), until the panel closes. What may
 * close it, and what a section holds it open for, is settled here once.
 */
export function SettingsShell({ place, onNavigate, onClose, closeSignal = 0, children }: SettingsShellProps) {
  const { language, tr } = useI18n();
  const narrow = useMediaQuery(NARROW_QUERY);
  const section = place.section ?? (narrow ? null : "general");
  const baseId = useId();
  const listTitleId = `${baseId}-list`;
  const titleIdOf = (id: SettingsSection) => `${baseId}-${id}`;

  const [visited, setVisited] = useState<ReadonlySet<SettingsSection>>(() => new Set(section ? [section] : []));
  if (section && !visited.has(section)) setVisited(new Set([...visited, section]));
  /** The list was the way in, so Back returns to it; a section opened from elsewhere just closes. */
  const [viaList, setViaList] = useState(false);
  if (narrow && section === null && !viaList) setViaList(true);

  const guards = useRef(new Map<SettingsSection, PaneGuard>());
  const [locked, setLocked] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);

  const overlayRef = useModalA11y<HTMLDivElement>({ onEscape: requestEscape, escapeDisabled: locked, initialFocusRef: closeButtonRef });
  const { closing, closingRef, leave } = useOverlayExit(overlayRef);
  useKeyboardInset(overlayRef);

  const shownGuard = () => (section ? guards.current.get(section) : undefined);
  /** The section a stray dismissal would take something from: the one on screen first. */
  function holderOf(): SettingsSection | null {
    if (shownGuard()?.holds?.("stray")) return section;
    for (const [id, guard] of guards.current) if (guard.holds?.("stray")) return id;
    return null;
  }
  const backdrop = useBackdropDismiss(requestClose, { resist: () => locked || holderOf() !== null });
  useCloseSignal(closeSignal, requestBack);

  const boop = useCallback(() => boopCard(overlayRef.current), [overlayRef]);
  const toList = () => pick(null);

  function requestClose() {
    if (locked || closingRef.current) return;
    if (shownGuard()?.holds?.("close")) boop();
    else leave(onClose);
  }

  function requestEscape() {
    if (closingRef.current) return;
    const guard = shownGuard();
    if (guard?.holds?.("escape")) boop();
    else if (!guard?.step?.()) {
      if (narrow && section && viaList) toList();
      else requestClose();
    }
  }

  function requestBack() {
    if (closingRef.current) return;
    if (locked) {
      boop();
      return;
    }
    if (shownGuard()?.holds?.("stray")) {
      boop();
      return;
    }
    if (shownGuard()?.step?.()) return;
    if (narrow && section && viaList) {
      toList();
      return;
    }
    // A draft in a section out of sight: back to it, so what holds the panel can be seen.
    const holder = holderOf();
    if (holder) {
      onNavigate({ section: holder });
      boop();
      return;
    }
    requestClose();
  }

  function pick(next: SettingsSection | null) {
    if (locked || next === section) return;
    if (shownGuard()?.holds?.("close")) boop();
    else onNavigate({ section: next });
  }

  // On a narrow panel the page itself changes, so focus goes with it: to the
  // section's title, or back to its row in the list.
  const shownRef = useRef(section);
  const [turn, setTurn] = useState<"forward" | "back" | null>(null);
  useLayoutEffect(() => {
    const previous = shownRef.current;
    shownRef.current = section;
    if (previous === section) return;
    if (!narrow) {
      setTurn(null);
      return;
    }
    setTurn(section ? "forward" : "back");
    if (section) document.getElementById(`${baseId}-${section}`)?.focus({ preventScroll: true });
    else navRef.current?.querySelector<HTMLElement>(`[data-section="${previous}"]`)?.focus({ preventScroll: true });
  }, [section, narrow, baseId]);

  const latest = useRef({ leave, requestClose, toList });
  useLayoutEffect(() => {
    latest.current = { leave, requestClose, toList };
  });
  const host = useMemo<SettingsHost>(
    () => ({
      narrow,
      closing,
      leave: (after) => latest.current.leave(after),
      close: () => latest.current.requestClose(),
      boop,
      toList: () => latest.current.toList(),
      guards,
      setLocked
    }),
    [narrow, closing, boop]
  );

  const listShown = !narrow || section === null;
  return (
    <div
      ref={overlayRef}
      className={`overlay settings-overlay${closing ? " is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={section ? titleIdOf(section) : listTitleId}
      aria-busy={locked || undefined}
      tabIndex={-1}
      {...backdrop}
    >
      <div className={`settings-panel${narrow ? " is-narrow" : ""}`} onClick={(event) => event.stopPropagation()}>
        <button ref={closeButtonRef} type="button" className="icon-button settings-close" onClick={requestClose} disabled={locked} aria-label={tr("Close", "关闭")}>
          <X size={18} aria-hidden="true" />
        </button>
        {listShown ? (
          <nav ref={navRef} className={`settings-nav${narrow && turn === "back" ? " is-back" : ""}`} aria-label={tr("Settings", "设置")}>
            <header className="settings-head">
              <h2 id={listTitleId}>{tr("Settings", "设置")}</h2>
            </header>
            <ul className="settings-sections">
              {SECTIONS.map((item) => {
                const current = item.id === section;
                return (
                  <li key={item.id}>
                    <button type="button" data-section={item.id} data-hue={item.hue} className={current ? "is-active" : ""} aria-current={current ? "page" : undefined} disabled={locked && !current} onClick={() => pick(item.id)}>
                      <LiveIcon name={item.live} on={current} />
                      <SwapText id={language} className="locale-swap">
                        {tr(item.en, item.zh)}
                      </SwapText>
                      {narrow ? <ChevronRight size={16} className="settings-chevron" aria-hidden="true" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
        <HostContext value={host}>
          <div className="settings-panes" hidden={section === null}>
            {SECTIONS.filter((item) => visited.has(item.id)).map((item) => (
              <Activity key={item.id} mode={item.id === section ? "visible" : "hidden"}>
                <SectionContext value={{ section: item.id, titleId: titleIdOf(item.id) }}>
                  <section className={`settings-pane${turn === "forward" ? " is-forward" : ""}`} aria-labelledby={titleIdOf(item.id)}>
                    {children(item.id)}
                  </section>
                </SectionContext>
              </Activity>
            ))}
          </div>
        </HostContext>
      </div>
    </div>
  );
}
