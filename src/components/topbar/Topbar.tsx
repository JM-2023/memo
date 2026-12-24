import { ChevronRight, Home, ListChecks, Menu as MenuIcon, SlidersHorizontal, Trash2 } from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { BulkActions } from "../../app/useBulkActions";
import type { ConfirmArming } from "../../app/useConfirmArming";
import type { Dialogs } from "../../app/useDialogs";
import type { Drawer } from "../../app/useDrawer";
import type { Feed } from "../../app/useFeed";
import type { Filtering } from "../../app/useFeedFilters";
import type { FilterChips } from "../../app/useFilterChips";
import type { Lens } from "../../app/useLens";
import type { Navigation } from "../../app/useNavigation";
import type { NotebookViews } from "../../app/useNotebookViews";
import type { Records } from "../../app/useRecords";
import type { SearchScope } from "../../app/useSearchScope";
import type { SearchText } from "../../app/useSearchText";
import type { Selection } from "../../app/useSelection";
import type { SelectionState } from "../../app/useSelectionState";
import type { SemanticState } from "../../app/useSemanticState";
import { useI18n } from "../../lib/i18n";
import { TrailChips } from "./TrailChips";
import { LiveIcon } from "../LiveIcon";
import type { FilterOpenTarget } from "../SearchFilter";
import type { SearchJump } from "../SearchJump";
import { LocationTrail } from "./LocationTrail";
import { SearchBar } from "./SearchBar";
import { SelectToolbar } from "./SelectToolbar";
import { TrashSearch } from "./TrashSearch";

interface TopbarProps {
  records: Records;
  selection: SelectionState;
  dialogs: Dialogs;
  lens: Lens;
  drawer: Drawer;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
  feed: Feed;
  nav: Navigation;
  arming: ConfirmArming;
  selecting: Selection;
  filtering: Filtering;
  chips: FilterChips;
  bulk: BulkActions;
  words: SearchText;
  filterOpenRequest: number;
  setFilterOpenRequest: Dispatch<SetStateAction<number>>;
  filterOpenTarget: FilterOpenTarget;
  setFilterOpenTarget: Dispatch<SetStateAction<FilterOpenTarget>>;
  searchRef: RefObject<HTMLInputElement | null>;
  topbarRef: RefObject<HTMLDivElement | null>;
  armFocusFloor: () => void;
  rememberRecent: (text: string) => void;
  searchJump: SearchJump;
  visibleSelectedCount: number;
  selectingTrash: boolean;
}

/**
 * The band above the list: where the reader is, and the search.
 */
export function Topbar({
  records, selection, dialogs, lens, drawer, views, scope, semantics, feed, nav, arming, selecting, filtering, chips, bulk, words,
  filterOpenRequest, setFilterOpenRequest, filterOpenTarget, setFilterOpenTarget, searchRef, topbarRef, armFocusFloor, rememberRecent,
  searchJump, visibleSelectedCount, selectingTrash
}: TopbarProps) {
  const { count, tr } = useI18n();
  const { bootstrapLoad } = records;
  const { selectMode } = selection;
  const { confirmEmptyTrash, emptyTrashBusyRef, setConfirmEmptyTrash, setSettings } = dialogs;
  const { view } = lens;
  const { closeDrawer, drawerOpen, setDrawerOpen } = drawer;
  const { trashedMemos } = views;
  const { showAll } = nav;
  const { confirmTooSoon, emptyTrashArmedAtRef, setEmptyTrashArm } = arming;
  const { enterSelectMode } = selecting;
  const { handleEmptyTrash } = bulk;

  return (
    <div ref={topbarRef} className="topbar">
      <button
        type="button"
        className="icon-button drawer-toggle"
        onClick={() => (drawerOpen ? closeDrawer() : setDrawerOpen(true))}
        aria-label={drawerOpen ? tr("Close sidebar", "关闭侧栏") : tr("Open sidebar", "打开侧栏")}
        aria-controls="app-sidebar"
        aria-expanded={drawerOpen}
      >
        <MenuIcon size={18} aria-hidden="true" />
      </button>
      <div className="breadcrumb">
        {selectMode && (view === "memos" || view === "trash") ? (
          // Multi-select toolbar. The count pill shares the fused
          // pill's motion key, so entering the mode morphs the
          // location label into the live counter; the sibling pills
          // cascade in with the breadcrumb language. Inside Trash the
          // verbs are Restore and Delete forever.
          <SelectToolbar
            selection={selection}
            dialogs={dialogs}
            lens={lens}
            scope={scope}
            feed={feed}
            arming={arming}
            selecting={selecting}
            chips={chips}
            bulk={bulk}
            visibleSelectedCount={visibleSelectedCount}
            selectingTrash={selectingTrash}
          />
        ) : view === "trash" ? (
          // Trash reuses the tag-drilldown breadcrumb language: ⌂ / 回收站,
          // same cascade-in, ⌂ steps back out to All memos (the trail
          // folds back as one piece — view-trail, lib/chromeMotion.ts).
          <nav className="crumbs view-trail" aria-label={tr("Location", "当前位置")}>
            <button
              type="button"
              className="crumb crumb-home"
              onClick={() => {
                armFocusFloor();
                showAll();
              }}
              aria-label={tr("All memos", "全部笔记")}
              style={{ animationDelay: "0s" }}
            >
              <Home size={15} aria-hidden="true" />
            </button>
            <ChevronRight size={13} className="crumb-sep" aria-hidden="true" style={{ animationDelay: "0.015s" }} />
            <span className="crumb crumb-trash is-current" data-hue="violet" aria-current="page" style={{ animationDelay: "0.035s" }}>
              <LiveIcon name="trash" on size={16} />
              {tr("Trash", "回收站")}
            </span>
          </nav>
        ) : view === "review" ? (
          // Daily review borrows the Trash breadcrumb language: ⌂ / ✦
          // 每日回顾, same cascade-in, ⌂ steps back out to All memos.
          <nav className="crumbs view-trail" aria-label={tr("Location", "当前位置")}>
            <button
              type="button"
              className="crumb crumb-home"
              onClick={() => {
                armFocusFloor();
                showAll();
              }}
              aria-label={tr("All memos", "全部笔记")}
              style={{ animationDelay: "0s" }}
            >
              <Home size={15} aria-hidden="true" />
            </button>
            <ChevronRight size={13} className="crumb-sep" aria-hidden="true" style={{ animationDelay: "0.015s" }} />
            <span className="crumb crumb-review is-current" data-hue="amber" aria-current="page" style={{ animationDelay: "0.035s" }}>
              <LiveIcon name="sparkle" on size={16} />
              {tr("Daily review", "每日回顾")}
            </span>
          </nav>
        ) : (
          // The location trail. Its last stop — "全部笔记" at the root, the
          // current tag inside one — IS the dropdown trigger: label and
          // caret fused into one pill that the topbar-action transition
          // glides between breadcrumb layouts.
          <LocationTrail lens={lens} nav={nav} selecting={selecting} armFocusFloor={armFocusFloor} />
        )}
        {view === "trash" && trashedMemos.length > 0 && !selectMode ? (
          // Select is Trash's way into multi-select (the feed's sits in
          // its location menu): pick several, restore or purge at once.
          <button type="button" className="trash-select-button" aria-label={tr("Select memos", "多选笔记")} onClick={() => enterSelectMode()}>
            <ListChecks size={14} aria-hidden="true" />
            <span>{tr("Select", "多选")}</span>
          </button>
        ) : null}
        {view === "trash" && trashedMemos.length > 0 && !selectMode ? (
          // Empty Trash lives in the same slot as Sort (and shares its
          // motion key), so swapping views morphs one pill into
          // the other.
          <button
            type="button"
            className={`trash-empty-button${confirmEmptyTrash ? " is-confirm" : ""}`}
            // Older pages may still hold trashed memos this count misses,
            // and emptying purges them all; wait for the whole notebook.
            disabled={bootstrapLoad !== null}
            aria-label={
              confirmEmptyTrash
                ? tr(`Delete ${count(trashedMemos.length, "memo")} forever?`, `彻底删除 ${count(trashedMemos.length, "memo")}？`)
                : tr("Empty Trash", "清空回收站")
            }
            onClick={(event) => {
              if (!confirmEmptyTrash) {
                setEmptyTrashArm(true);
                return;
              }
              if (confirmTooSoon(emptyTrashArmedAtRef.current, event)) return;
              void handleEmptyTrash();
            }}
            onBlur={() => {
              if (!emptyTrashBusyRef.current) setConfirmEmptyTrash(false);
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>
              {confirmEmptyTrash
                ? tr(`Delete ${count(trashedMemos.length, "memo")} forever?`, `彻底删除 ${count(trashedMemos.length, "memo")}？`)
                : tr("Empty Trash", "清空回收站")}
            </span>
          </button>
        ) : null}
        {view === "review" ? (
          // The review view's counterpart of Empty Trash: same slot, same
          // topbar-action morph, neutral tint (it opens a dialog).
          <button
            type="button"
            className="review-config-button"
            aria-haspopup="dialog"
            // Named outright, like Empty Trash: on phones the text goes
            // and only the icon is left.
            aria-label={tr("Daily review settings", "每日回顾设置")}
            onClick={() => setSettings({ section: "review" })}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>{tr("Daily review settings", "每日回顾设置")}</span>
          </button>
        ) : null}
        {view === "memos" && !selectMode ? (
          // Active-lens chips — the trail's refinement clause: the
          // breadcrumb says WHERE, the chips say THROUGH WHAT. Each is
          // the compact echo of its source control (heatmap day, panel
          // facet row: same icon, same label) and a single remove
          // button. Unique motion keys (data-motion) give each one a glide
          // when the breadcrumb resizes, an in-place morph when its
          // label changes, and a crumb-style fold-back on removal.
          <TrailChips
            dialogs={dialogs}
            lens={lens}
            nav={nav}
            filtering={filtering}
            chips={chips}
            setFilterOpenRequest={setFilterOpenRequest}
            setFilterOpenTarget={setFilterOpenTarget}
            armFocusFloor={armFocusFloor}
          />
        ) : null}
      </div>
      {view === "memos" ? (
        <SearchBar
          dialogs={dialogs}
          lens={lens}
          views={views}
          scope={scope}
          semantics={semantics}
          nav={nav}
          filtering={filtering}
          words={words}
          filterOpenRequest={filterOpenRequest}
          filterOpenTarget={filterOpenTarget}
          searchRef={searchRef}
          rememberRecent={rememberRecent}
          searchJump={searchJump}
        />
      ) : view === "trash" && trashedMemos.length > 0 ? (
        // Trash's search: the same box, keywords only — no Brain, no
        // funnel. Its text never follows the reader out of Trash.
        <TrashSearch lens={lens} nav={nav} words={words} />
      ) : null}
    </div>
  );
}
