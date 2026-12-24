import { ArrowDownUp, Check, ChevronDown, ListChecks } from "lucide-react";
import { useMemo } from "react";
import type { Lens } from "../../app/useLens";
import type { Navigation } from "../../app/useNavigation";
import type { Selection } from "../../app/useSelection";
import { useI18n } from "../../lib/i18n";
import type { SortKey } from "../../lib/types";
import { Crumbs } from "../Crumbs";
import { Menu } from "../Menu";
import { useTip } from "../Tip";
import { bindAnchored, isTruncated } from "../truncationTip";

interface LocationTrailProps {
  lens: Lens;
  nav: Navigation;
  selecting: Selection;
  armFocusFloor: () => void;
}

/**
 * Where the reader is: All memos, then the tag's path, with the order of the
 * list and select mode behind the last crumb.
 */
export function LocationTrail({ lens, nav, selecting, armFocusFloor }: LocationTrailProps) {
  const { tr } = useI18n();
  const tip = useTip();
  const { activeTag, setSortKey, sortKey } = lens;
  const { changeFeed, pickTag, showAll } = nav;
  const { enterSelectMode } = selecting;

  const sortOptions: { key: SortKey; label: string }[] = useMemo(
    () => [
      { key: "created-desc", label: tr("Created · Newest first", "创建时间 · 从新到旧") },
      { key: "created-asc", label: tr("Created · Oldest first", "创建时间 · 从旧到新") },
      { key: "updated-desc", label: tr("Edited · Newest first", "编辑时间 · 从新到旧") },
      { key: "updated-asc", label: tr("Edited · Oldest first", "编辑时间 · 从旧到新") }
    ],
    [tr]
  );

  return (
    <Crumbs
      path={activeTag}
      onHome={() => {
        armFocusFloor();
        showAll();
      }}
      onPick={(path) => {
        armFocusFloor();
        pickTag(path);
      }}
    >
      <Menu
        align="left"
        portal
        className="loc-menu"
        panelClassName="loc-panel"
        trigger={(open, triggerProps) => (
          // Named by its visible text (where you are: All memos or
          // the tag), so voice control can say what it sees; what
          // the button does, and the sort in force, is the
          // description.
          <button
            type="button"
            {...triggerProps}
            className={`loc-trigger${open ? " is-open" : ""}${activeTag ? "" : " is-root"}`}
            aria-describedby={`${triggerProps.id}-desc`}
            {...bindAnchored(tip, (anchor) => {
              const sortLabel = sortOptions.find((option) => option.key === sortKey)?.label ?? "";
              // A name cut short by its ellipsis leads the bubble
              // in full; the sort follows it.
              return isTruncated(anchor.querySelector(".loc-label"))
                ? { strong: activeTag ? `#${activeTag}` : tr("All memos", "全部笔记"), text: `${tr("Sort & select", "排序与多选")} · ${sortLabel}` }
                : { strong: tr("Sort & select", "排序与多选"), text: sortLabel };
            })}
            onPointerDown={tip.hide}
          >
            <span className="loc-label">{activeTag ? activeTag.split("/").at(-1) : tr("All memos", "全部笔记")}</span>
            {/* A sort other than newest-first is a lens too: it
                shows on the pill, not only inside the menu. */}
            {sortKey !== "created-desc" ? <ArrowDownUp size={13} className="loc-sort-mark" aria-hidden="true" /> : null}
            <ChevronDown size={14} className="loc-caret" aria-hidden="true" />
            <span id={`${triggerProps.id}-desc`} hidden>
              {tr("Sort and select", "排序与多选")}: {sortOptions.find((option) => option.key === sortKey)?.label ?? ""}
            </span>
          </button>
        )}
      >
        {(close) => (
          <>
            <span className="action-menu__title" role="presentation">
              {tr("Sort by", "排序方式")}
            </span>
            {sortOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                role="menuitemradio"
                aria-checked={option.key === sortKey}
                className={option.key === sortKey ? "is-selected" : ""}
                onClick={() => {
                  close();
                  if (option.key !== sortKey) changeFeed(() => setSortKey(option.key));
                }}
              >
                {option.label}
                {option.key === sortKey ? <Check size={15} className="menu-check" aria-hidden="true" /> : null}
              </button>
            ))}
            <span className="action-menu__sep" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                enterSelectMode();
              }}
            >
              <ListChecks size={16} aria-hidden="true" />
              {tr("Select memos", "多选笔记")}
            </button>
          </>
        )}
      </Menu>
    </Crumbs>
  );
}
