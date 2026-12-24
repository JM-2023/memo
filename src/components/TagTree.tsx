import { ChevronRight, Hash, MoreHorizontal, Pencil, Pin, PinOff, Tag, Trash2, X } from "lucide-react";
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useI18n } from "../lib/i18n";
import { loadOpenTagPaths, persistOpenTagPaths } from "../lib/sidebarMemory";
import { isValidTagPath, MAX_TAG_PATH_BYTES, type TagNode } from "../lib/tags";
import { Menu } from "./Menu";
import { RollingText } from "./RollingText";
import { bindTruncationTip, useOptionalTip } from "./truncationTip";
import { EASE, EASE_OUT, T_BASE, T_EXIT, T_FAST, T_SLOW } from "../lib/motion";

/** Every path under `node`, depth-first — what a removal takes with it. */
function descendantPaths(node: TagNode): string[] {
  const paths: string[] = [];
  for (const child of node.children) {
    paths.push(child.path, ...descendantPaths(child));
  }
  return paths;
}

interface TagMenuBodyProps {
  close: () => void;
  node: TagNode;
  pinned: boolean;
  onPinTag: (path: string, pinned: boolean) => void;
  onRenameTag: (path: string) => void;
  onRemoveTag: (path: string) => void;
}

/**
 * Tag menu rows with a two-step removal: "Remove tag" swaps the menu body for
 * a prompt naming the blast radius plus confirm/cancel — no modal. State
 * resets with the panel (it unmounts on close).
 */
function TagMenuBody({ close, node, pinned, onPinTag, onRenameTag, onRemoveTag }: TagMenuBodyProps) {
  const { count, tr } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const promptId = useId();

  if (confirming) {
    // Removal matches the tag and everything under it (tagMatches on the
    // server), so the question names that whole reach — and lists it.
    const below = descendantPaths(node);
    const shown = below.slice(0, 3);
    const more = below.length - shown.length;
    // The question (and the sub-tags it takes along) describes the confirm
    // item, so a screen reader hears the blast radius with the button; focus
    // starts on Cancel — this cannot be undone.
    return (
      <>
        <span id={`${promptId}-q`} className="action-menu__prompt">
          {below.length === 0
            ? tr(`Remove #${node.path} from ${count(node.count, "memo")}? The memos stay.`, `从 ${count(node.count, "memo")}中移除 #${node.path}？笔记本身保留`)
            : tr(
                `Remove #${node.path} and the ${count(below.length, "tag")} under it from ${count(node.count, "memo")}? The memos stay.`,
                `从 ${count(node.count, "memo")}中移除 #${node.path} 及其下的 ${count(below.length, "tag")}？笔记本身保留`
              )}
        </span>
        {below.length > 0 ? (
          <span id={`${promptId}-d`} className="action-menu__prompt-detail">
            {shown.map((path) => `#${path}`).join(" · ")}
            {more > 0 ? tr(` · ${more} more`, ` · 还有 ${more} 个`) : null}
          </span>
        ) : null}
        <button
          type="button"
          role="menuitem"
          className="danger"
          aria-describedby={below.length > 0 ? `${promptId}-q ${promptId}-d` : `${promptId}-q`}
          onClick={() => {
            close();
            onRemoveTag(node.path);
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
          {tr("Remove tag", "移除标签")}
        </button>
        <button type="button" role="menuitem" data-menu-autofocus="" onClick={() => setConfirming(false)}>
          <X size={16} aria-hidden="true" />
          {tr("Cancel", "取消")}
        </button>
      </>
    );
  }

  const canPin = pinned || isValidTagPath(node.path);
  return (
    <>
      <button
        type="button"
        role="menuitem"
        disabled={!canPin}
        title={canPin ? undefined : tr(`Use a valid tag path of up to ${MAX_TAG_PATH_BYTES} UTF-8 bytes.`, `标签路径需符合命名规则，且不超过 ${MAX_TAG_PATH_BYTES} 个 UTF-8 字节`)}
        onClick={() => {
          close();
          onPinTag(node.path, !pinned);
        }}
      >
        {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
        {pinned ? tr("Unpin", "取消置顶") : tr("Pin tag", "置顶标签")}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          close();
          onRenameTag(node.path);
        }}
      >
        <Pencil size={16} aria-hidden="true" />
        {tr("Rename", "重命名")}
      </button>
      <span className="action-menu__sep" />
      <button type="button" role="menuitem" className="danger" onClick={() => setConfirming(true)}>
        <Trash2 size={16} aria-hidden="true" />
        {tr("Remove tag", "移除标签")}
      </button>
    </>
  );
}

interface TagCallbacks {
  onPickTag: (path: string | null) => void;
  onPinTag: (path: string, pinned: boolean) => void;
  onRenameTag: (path: string) => void;
  onRemoveTag: (path: string) => void;
}

interface TagTreeProps extends TagCallbacks {
  tree: TagNode[];
  activeTag: string | null;
  /** path → pinnedAt for pinned tags (drives the pin mark + menu labels). */
  pinnedTags: Map<string, string>;
}

interface TagRowProps extends TagCallbacks {
  node: TagNode;
  depth: number;
  activeTag: string | null;
  pinnedTags: Map<string, string>;
  /** Subtrees that are open — and the ones still folding shut (mounted, inert). */
  openPaths: ReadonlySet<string>;
  closingPaths: ReadonlySet<string>;
  onToggle: (path: string) => void;
  /** The one label in the tree's tab order (roving tabindex). */
  tabStop: string | null;
  onLabelFocus: (path: string) => void;
  onLabelKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>, node: TagNode) => void;
  tip: ReturnType<typeof useOptionalTip>;
}

/** Every ancestor path of a tag: "a/b/c" → ["a", "a/b"]. */
function ancestorsOf(path: string | null): string[] {
  if (!path) return [];
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"));
}

function TagRow(props: TagRowProps) {
  const { node, depth, activeTag, pinnedTags, openPaths, closingPaths, onToggle, onPickTag, onPinTag, onRenameTag, onRemoveTag } = props;
  const { tabStop, onLabelFocus, onLabelKeyDown, tip } = props;
  const { count, tr } = useI18n();
  const rowRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLButtonElement>(null);
  // Set while a pointer is pressing the ⋯: that focus is the click's own.
  const morePointerRef = useRef(false);
  // A name the sidebar cuts short shows its whole path in the bubble.
  const truncationTip = bindTruncationTip(tip, `#${node.path}`, ".tag-name");
  const hasChildren = node.children.length > 0;
  const isActive = activeTag === node.path;
  const expanded = openPaths.has(node.path);
  const closing = closingPaths.has(node.path);
  const pinned = pinnedTags.has(node.path);
  const named = tr(`${node.name}, ${count(node.count, "memo")}`, `${node.name}，${count(node.count, "memo")}`);
  const label = pinned ? tr(`${named}, pinned`, `${named}，已置顶`) : named;

  // Arriving from elsewhere, the row surfaces in the sidebar's own scroll —
  // after the parents' children tracks have finished opening above it.
  useEffect(() => {
    if (!isActive) return;
    const row = rowRef.current;
    if (!row || typeof row.scrollIntoView !== "function") return;
    const timer = window.setTimeout(() => row.scrollIntoView({ block: "nearest" }), 200);
    return () => window.clearTimeout(timer);
  }, [isActive]);

  return (
    <li className="tag-item" data-flip={node.path}>
      <div ref={rowRef} className={`tag-row${isActive ? " is-active" : ""}${pinned ? " is-pinned" : ""}`} style={{ paddingLeft: `${10 + depth * 18}px` }}>
        {/* The sidebar's one selection mark: it glides here from the row it
            leaves (Sidebar's useSelectionGlide), nav rows included. */}
        {isActive ? <span className="sel-glow" aria-hidden="true" /> : null}
        {/* Chevron and ⋯ stay out of the tab order: the label is the row's
            one stop, → / ← fold and unfold, Shift+F10 opens the ⋯ menu. */}
        {hasChildren ? (
          <button
            type="button"
            tabIndex={-1}
            className={`tag-expand${expanded ? " is-expanded" : ""}`}
            onClick={() => onToggle(node.path)}
            aria-expanded={expanded}
            aria-label={
              expanded ? tr(`Collapse tag ${node.path}`, `收起标签 ${node.path}`) : tr(`Expand tag ${node.path}`, `展开标签 ${node.path}`)
            }
          >
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        ) : (
          <span className="tag-expand-spacer">
            <Hash size={12} aria-hidden="true" />
          </span>
        )}
        {/* Name and count share the button so the blank space beside a short
            name stays a hit target. Named explicitly because the bare digits sit
            flush against the name in the markup — the derived name would come
            out "work2" — and because the pinned state is drawn as a mark in the
            row's margin, which no assistive tech can read. */}
        <button
          ref={labelRef}
          type="button"
          className="tag-label"
          data-path={node.path}
          tabIndex={node.path === tabStop ? 0 : -1}
          aria-pressed={isActive}
          aria-label={label}
          onClick={() => onPickTag(isActive ? null : node.path)}
          {...truncationTip}
          onFocus={(event) => {
            onLabelFocus(node.path);
            truncationTip.onFocus?.(event);
          }}
          onKeyDown={(event) => onLabelKeyDown(event, node)}
        >
          <span className="tag-name">{node.name}</span>
          {/* Rolls when a memo joins or leaves the tag, like the counts above. */}
          <span className="tag-count">
            <RollingText value={node.count} />
          </span>
        </button>
        <Menu
          portal
          align="right"
          trigger={(open, triggerProps) => (
            <button
              type="button"
              {...triggerProps}
              tabIndex={-1}
              className={`tag-more${open ? " is-open" : ""}`}
              aria-label={tr(`Actions for tag ${node.path}`, `标签 ${node.path} 的操作`)}
              onPointerDown={() => {
                morePointerRef.current = true;
              }}
              onClick={() => {
                // WebKit doesn't focus a pressed button; don't let the flag linger.
                morePointerRef.current = false;
              }}
              onFocus={() => {
                // Focus handed back here as the menu closes belongs to the
                // row's label, the tree's own stop; a press keeps its own.
                if (morePointerRef.current) morePointerRef.current = false;
                else labelRef.current?.focus({ preventScroll: true });
              }}
            >
              <MoreHorizontal size={15} aria-hidden="true" />
            </button>
          )}
        >
          {(close) => (
            <TagMenuBody
              close={close}
              node={node}
              pinned={pinned}
              onPinTag={onPinTag}
              onRenameTag={onRenameTag}
              onRemoveTag={onRemoveTag}
            />
          )}
        </Menu>
      </div>
      {/* A folding subtree stays mounted, inert, until its track has closed
          (TagTree's effect removes it); a fresh one unfolds from 0. */}
      {hasChildren && (expanded || closing) ? (
        <div
          className={`tag-children${closing ? " is-closing" : ""}`}
          data-path={node.path}
          ref={(el) => {
            if (el) {
              if (closing) el.setAttribute("inert", "");
              else el.removeAttribute("inert");
            }
          }}
        >
          <ul>
            {node.children.map((child) => (
              <TagRow key={child.path} {...props} node={child} depth={depth + 1} />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

const TRACK_EASING = EASE_OUT;

function TagTreeView({ tree, activeTag, pinnedTags, onPickTag, onPinTag, onRenameTag, onRemoveTag }: TagTreeProps) {
  const { tr } = useI18n();
  const listRef = useRef<HTMLUListElement>(null);
  const positionsRef = useRef(new Map<string, number>());

  // Which subtrees are open lives here, not in the rows: a chevron toggle
  // must re-render the whole tree, because the motion below is measured at
  // tree level. (Kept per row, a toggle re-rendered that row alone, nothing
  // was measured, and the next tree-wide render — picking a child — found
  // the rows below still "at" their pre-unfold positions and glided them a
  // second time.) A subtree opens when the lens lands inside it and stays
  // open until folded by hand; folding parks it in `closing` while its track
  // shuts, then the effect below drops it. What was unfolded by hand comes
  // back after a reload (lib/sidebarMemory); the first render shows it open
  // rather than unfolding it.
  const [openPaths, setOpenPaths] = useState<ReadonlySet<string>>(() => new Set([...loadOpenTagPaths(), ...ancestorsOf(activeTag)]));
  useEffect(() => persistOpenTagPaths(openPaths), [openPaths]);
  const [closingPaths, setClosingPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [seenTag, setSeenTag] = useState(activeTag);
  if (activeTag !== seenTag) {
    // Derived in render, so the subtree opens in the same commit that moves
    // the lens.
    setSeenTag(activeTag);
    const missing = ancestorsOf(activeTag).filter((path) => !openPaths.has(path));
    if (missing.length > 0) {
      setOpenPaths(new Set([...openPaths, ...missing]));
      if (missing.some((path) => closingPaths.has(path))) setClosingPaths(new Set([...closingPaths].filter((path) => !missing.includes(path))));
    }
  }

  const toggle = (path: string) => {
    if (openPaths.has(path)) {
      setOpenPaths(new Set([...openPaths].filter((p) => p !== path)));
      setClosingPaths(new Set([...closingPaths, path]));
    } else {
      setOpenPaths(new Set([...openPaths, path]));
      if (closingPaths.has(path)) setClosingPaths(new Set([...closingPaths].filter((p) => p !== path)));
    }
  };
  const settle = (path: string) => setClosingPaths((current) => (current.has(path) ? new Set([...current].filter((p) => p !== path)) : current));

  // Keyboard: the tree is one tab stop (roving tabindex, the heatmap's and
  // the period switch's convention) — the label last focused, else the
  // active tag, else the first. ↑ ↓ walk the visible labels, → unfolds or
  // steps into the children, ← folds or steps out to the parent, Home / End
  // jump to the ends; Shift+F10 or the context-menu key opens the row's ⋯.
  const tip = useOptionalTip();
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const visible: TagNode[] = [];
  const walk = (nodes: TagNode[]) => {
    for (const node of nodes) {
      visible.push(node);
      if (node.children.length > 0 && openPaths.has(node.path)) walk(node.children);
    }
  };
  walk(tree);
  const isVisible = (path: string | null) => path !== null && visible.some((node) => node.path === path);
  const tabStop = isVisible(focusPath) ? focusPath : isVisible(activeTag) ? activeTag : (visible[0]?.path ?? null);

  const focusLabel = (path: string) => {
    for (const label of listRef.current?.querySelectorAll<HTMLButtonElement>(".tag-label") ?? []) {
      if (label.dataset.path === path) {
        label.focus();
        return;
      }
    }
  };

  const onLabelKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, node: TagNode) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      event.currentTarget.closest(".tag-row")?.querySelector<HTMLButtonElement>(".tag-more")?.click();
      return;
    }
    const index = visible.findIndex((item) => item.path === node.path);
    const expanded = node.children.length > 0 && openPaths.has(node.path);
    let target: string | undefined;
    if (event.key === "ArrowDown") target = visible[index + 1]?.path;
    else if (event.key === "ArrowUp") target = visible[index - 1]?.path;
    else if (event.key === "Home") target = visible[0]?.path;
    else if (event.key === "End") target = visible.at(-1)?.path;
    else if (event.key === "ArrowRight") {
      if (node.children.length === 0) return;
      if (!expanded) {
        event.preventDefault();
        toggle(node.path);
        return;
      }
      target = node.children[0]?.path;
    } else if (event.key === "ArrowLeft") {
      if (expanded) {
        event.preventDefault();
        toggle(node.path);
        return;
      }
      target = ancestorsOf(node.path).at(-1);
    } else return;
    event.preventDefault();
    if (target === undefined || target === node.path) return;
    setFocusPath(target);
    focusLabel(target);
  };

  // Set while a fold has just finished: that render only removes the closed
  // track, whose space the rows below already took while it shut.
  const settlingRef = useRef(false);

  // Motion, measured at tree level after every render:
  //
  // Subtree tracks unfold and fold as height — a fresh .tag-children grows
  // from 0 to its own height, a closing one shrinks back — and the rows below
  // ride the layout, so nothing there is animated separately. A toggle that
  // reverses a track mid-flight takes over from its current height.
  //
  // FLIP: when the tree re-renders for another reason (pin/unpin reorders
  // siblings), rows glide from their previous position to the new one.
  // Positions are taken relative to the list so sidebar scrolling never fakes
  // a move; nested rows subtract their parent's delta so a moving subtree
  // doesn't double-animate. A render that starts or settles a track skips the
  // glides (the layout is doing the moving) but still records where rows
  // ended up, so the next glide starts from the truth.
  //
  // Reduced motion: no height and no glides — a subtree's rows take their
  // room at once and fade in (T_BASE), or fade out (T_FAST) in the room they
  // hold until the fold settles; reordered rows land in place.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canAnimate = typeof list.animate === "function";
    // Rows are measured before any track starts moving: this is the layout the
    // tracks animate towards, and what the next glide must start from.
    const rows = [...list.querySelectorAll<HTMLElement>("[data-flip]")];
    const listTop = list.getBoundingClientRect().top;
    const painted = new Map(rows.map((row) => [row, row.getBoundingClientRect().top - listTop]));
    for (const row of rows) {
      for (const animation of row.getAnimations()) {
        if (animation.id === "flip") animation.cancel();
      }
    }
    const previous = positionsRef.current;
    const firstPass = previous.size === 0;
    const next = new Map<string, number>();
    const deltas = new Map<HTMLElement, number>();
    for (const row of rows) {
      const key = row.dataset.flip ?? "";
      const top = row.getBoundingClientRect().top - listTop;
      next.set(key, top);
      const before = previous.has(key) ? previous.get(key)! + (painted.get(row)! - top) : undefined;
      deltas.set(row, before === undefined ? 0 : before - top);
    }
    positionsRef.current = next;
    const tracks = [...list.querySelectorAll<HTMLElement>(".tag-children")];
    // Nothing moves on the tree's first appearance (a lens restored inside a
    // subtree shows it open, it doesn't unfold it).
    let trackMoved = settlingRef.current;
    settlingRef.current = false;
    for (const track of tracks) {
      const path = track.dataset.path ?? "";
      const closing = track.classList.contains("is-closing");
      const state = track.dataset.state ?? "";
      if (state === (closing ? "closing" : "open")) continue;
      trackMoved = true;
      track.dataset.state = closing ? "closing" : "open";
      if (firstPass && !closing) continue;
      const running = track.getAnimations().find((animation) => animation.id === "track");
      // Height (and, for a fade, opacity) as currently painted — mid-flight
      // if reversing — before the running animation is cancelled and the
      // track snaps to its full self.
      const fromHeight = running ? track.getBoundingClientRect().height : closing ? track.offsetHeight : 0;
      const fromOpacity = running ? Number(getComputedStyle(track).opacity) : closing ? 1 : 0;
      running?.cancel();
      if (!canAnimate) {
        if (closing) {
          settlingRef.current = true;
          settle(path);
        }
        continue;
      }
      const fullHeight = track.offsetHeight;
      const toHeight = closing ? 0 : fullHeight;
      if (!reduced) track.style.overflow = "hidden";
      const animation = reduced
        ? track.animate([{ opacity: String(fromOpacity) }, { opacity: closing ? "0" : "1" }], {
            id: "track",
            duration: closing ? T_FAST : T_BASE,
            easing: EASE,
            fill: "both"
          })
        : track.animate(
            [
              { height: `${fromHeight}px`, opacity: closing ? String(Math.max(0.2, fromHeight / Math.max(fullHeight, 1))) : String(fromHeight / Math.max(fullHeight, 1)) },
              { height: `${toHeight}px`, opacity: closing ? 0 : 1 }
            ],
            // fill: both — a closed track must hold at 0 until React removes it,
            // or it springs back to full height for the frame in between (the
            // folded rows flashed over the row below). An opened track's end
            // state is its natural one, so that animation is dropped on finish
            // rather than left pinning the height.
            { id: "track", duration: closing ? T_EXIT : T_SLOW, easing: TRACK_EASING, fill: "both" }
          );
      void animation.finished.then(
        () => {
          if (closing) {
            settlingRef.current = true;
            settle(path);
          } else {
            animation.cancel();
            track.style.overflow = "";
          }
        },
        () => undefined
      );
    }

    if (trackMoved || !canAnimate || reduced) return;
    for (const row of rows) {
      const parentFlip = row.parentElement?.closest<HTMLElement>("[data-flip]") ?? null;
      const delta = (deltas.get(row) ?? 0) - (parentFlip ? deltas.get(parentFlip) ?? 0 : 0);
      if (Math.abs(delta) > 1) {
        row.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], {
          id: "flip",
          duration: T_SLOW,
          easing: TRACK_EASING
        });
      }
    }
  });

  return (
    <div className="tag-section">
      <div className="tag-section-head">
        <Tag size={13} aria-hidden="true" />
        <span>{tr("All tags", "全部标签")}</span>
      </div>
      {tree.length === 0 ? (
        <p className="tag-empty">{tr("Type #tag in a memo to create one", "在笔记里输入 #标签 即可创建")}</p>
      ) : (
        <ul className="tag-list" ref={listRef}>
          {tree.map((node) => (
            <TagRow
              key={node.path}
              node={node}
              depth={0}
              activeTag={activeTag}
              pinnedTags={pinnedTags}
              openPaths={openPaths}
              closingPaths={closingPaths}
              onToggle={toggle}
              onPickTag={onPickTag}
              onPinTag={onPinTag}
              onRenameTag={onRenameTag}
              onRemoveTag={onRemoveTag}
              tabStop={tabStop}
              onLabelFocus={setFocusPath}
              onLabelKeyDown={onLabelKeyDown}
              tip={tip}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Memoized: a sidebar re-render that leaves these props alone skips the
    whole subtree. */
export const TagTree = memo(TagTreeView);
