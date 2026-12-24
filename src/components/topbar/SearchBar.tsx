import { Brain, Loader2, Search, X } from "lucide-react";
import type { RefObject } from "react";
import type { Dialogs } from "../../app/useDialogs";
import type { Filtering } from "../../app/useFeedFilters";
import type { Lens } from "../../app/useLens";
import type { Navigation } from "../../app/useNavigation";
import type { NotebookViews } from "../../app/useNotebookViews";
import type { SearchScope } from "../../app/useSearchScope";
import type { SearchText } from "../../app/useSearchText";
import type { SemanticState } from "../../app/useSemanticState";
import { useI18n } from "../../lib/i18n";
import { type FilterOpenTarget, SearchFilter } from "../SearchFilter";
import type { SearchJump } from "../SearchJump";
import { useTip } from "../Tip";

interface SearchBarProps {
  dialogs: Dialogs;
  lens: Lens;
  views: NotebookViews;
  scope: SearchScope;
  semantics: SemanticState;
  nav: Navigation;
  filtering: Filtering;
  words: SearchText;
  filterOpenRequest: number;
  filterOpenTarget: FilterOpenTarget;
  searchRef: RefObject<HTMLInputElement | null>;
  rememberRecent: (text: string) => void;
  searchJump: SearchJump;
}

/**
 * The search field with its quick jumps, the meaning toggle, and the filter panel.
 */
export function SearchBar({
  dialogs, lens, views, scope, semantics, nav, filtering, words, filterOpenRequest, filterOpenTarget, searchRef, rememberRecent, searchJump
}: SearchBarProps) {
  const { tr } = useI18n();
  const tip = useTip();
  const { setJumpOpen, setModelSettingsAttend, setSettings } = dialogs;
  const {
    activeTag, filters, query, savedFilters, searchComposingRef, searchOpen, semanticOn, setSavingFilter, setSearchComposition,
    setSearchOpen, setSemanticOn, statsDrilldown
  } = lens;
  const { minDay } = views;
  const { filtersActive } = scope;
  const { checkModelOnDevice, modelBusy, modelPhase, semantic, semanticBusy, semanticMonitor, semanticState } = semantics;
  const { changeFeed, navLensRef, typeQuery } = nav;
  const { activeSavedId, applyPresetRange, applySavedFilter, clearDateRange, clearSearch, deleteSavedFilter, patchDateRange, toggleFacet } = filtering;
  const { searchAnnouncement, searchPlaceholder, searchSyntaxHint, searchText } = words;

  return (
    <div className="search-tools" role="search">
      {/* The box and its list (SearchJump). The list hangs outside
          .searchbox, whose look the chrome motion compares across a
          change: rows changing under it are not the box changing. */}
      <div className="search-jump">
        <div className={`searchbox${searchOpen || searchText ? " is-open" : ""}${searchOpen ? " is-focused" : ""}`}>
          <Search size={15} className="searchbox-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            role="combobox"
            aria-expanded={searchJump.expanded}
            aria-controls={searchJump.listId}
            aria-autocomplete="list"
            aria-activedescendant={searchJump.activeDescendant}
            aria-keyshortcuts="/ Control+K Meta+K"
            value={searchText}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-describedby="search-syntax-hint"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => {
              setJumpOpen(true);
              // Mid-composition the box shows the IME's text but the
              // feed waits; compositionend (or WebKit's trailing
              // non-composing input event) hands over the result.
              if (searchComposingRef.current || (event.nativeEvent as InputEvent).isComposing) {
                setSearchComposition(event.target.value);
                return;
              }
              typeQuery(event.target.value);
            }}
            onCompositionStart={(event) => {
              searchComposingRef.current = true;
              setSearchComposition(event.currentTarget.value);
            }}
            onCompositionEnd={(event) => {
              searchComposingRef.current = false;
              typeQuery(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              // Keys that confirm or cancel an IME candidate belong to it.
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              // ↑ ↓ ↩ ⇧↩ Tab are the list's while it shows.
              if (searchJump.onKeyDown(event)) return;
              if (event.key === "Escape") {
                if (query) {
                  // Consumed: select mode's window listener must not
                  // also back out on the same press.
                  event.preventDefault();
                  event.stopPropagation();
                  clearSearch();
                } else event.currentTarget.blur();
              } else if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
                // The feed already follows each keystroke; on a phone
                // the Search key just puts the keyboard away.
                event.currentTarget.blur();
              }
            }}
            onMouseEnter={(event) => {
              if (document.activeElement !== event.currentTarget) tip.show(event.currentTarget, { text: searchSyntaxHint });
            }}
            onMouseLeave={tip.hide}
            onMouseDown={() => setJumpOpen(true)}
            onFocus={() => {
              tip.hide();
              setSearchOpen(true);
              setJumpOpen(true);
              if (!semanticOn) checkModelOnDevice();
            }}
            onBlur={() => {
              setSearchOpen(false);
              setJumpOpen(false);
              // Read back after the commit that may have just cleared
              // it (a tag picked from the list): what is left was searched.
              const searched = navLensRef.current.query;
              if (searched.trim()) rememberRecent(searched);
            }}
          />
          <span id="search-syntax-hint" className="search-sr">
            {searchSyntaxHint}
          </span>
          {/* The / that reaches the box, while it sits empty and idle. */}
          <kbd className="keycap searchbox-key" aria-hidden="true">
            /
          </kbd>
          {/* Always mounted, so it can scale in as the first letter
              lands and out as the last goes (the input's right padding
              eases with it); while empty it is out of reach. */}
          <button
            type="button"
            className={`searchbox-clear${searchText ? " is-shown" : ""}`}
            aria-label={tr("Clear search", "清空搜索")}
            aria-hidden={searchText ? undefined : true}
            tabIndex={searchText ? undefined : -1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!searchText) return;
              // The same restoration the home pill performs, so it
              // reads the same: one click, the full list glides back
              // (to the reading place, when it was there before).
              clearSearch();
              searchRef.current?.focus();
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
        {searchJump.popup}
      </div>
      <button
        type="button"
        className={`icon-button semantic-toggle${semanticOn ? " is-active" : ""}`}
        // A switch only while idle: busy or stopped, a press opens the
        // details panel instead, and the name carries the state the
        // bubble shows (the bubble itself is aria-hidden).
        aria-pressed={semanticMonitor ? undefined : semanticOn}
        aria-haspopup={semanticMonitor ? "dialog" : undefined}
        aria-label={semanticState ? tr(`Semantic search: ${semanticState}`, `语义搜索：${semanticState}`) : tr("Semantic search", "语义搜索")}
        // The in-app bubble rather than a native title: it shows at
        // once, matches the funnel beside it, and names the state
        // (on / off / working) before the explanation.
        {...tip.bind(() => {
          const indexProgress = semantic.live.getSnapshot().progress;
          const text =
            semantic.status === "error"
              ? tr("Semantic search stopped — open details", "语义搜索已停止——打开详情")
              : modelBusy
                ? tr(
                    modelPhase === "downloading" ? "Downloading the semantic model — open progress" : "Starting the semantic model — open progress",
                    modelPhase === "downloading" ? "语义模型下载中——打开进度" : "语义模型启动中——打开进度"
                  )
              : semantic.status === "indexing"
                ? tr(
                    `Semantic search — indexing${indexProgress ? ` ${indexProgress.done}/${indexProgress.total}` : "…"}; keyword search remains available`,
                    `语义搜索——索引中${indexProgress ? ` ${indexProgress.done}/${indexProgress.total}` : "…"}；关键词搜索仍可用`
                  )
                : semantic.queryBusy
                  ? tr("Semantic search is working — open progress", "语义搜索正在工作——打开进度")
                  : semantic.status === "preparing"
                    ? tr("Semantic model is loading — open progress", "语义模型正在加载——打开进度")
                    : semanticOn
                      ? tr(
                          "Keyword matches stay first; related memos are added",
                          "关键词命中优先，并补充意思相关的笔记"
                        )
                      : tr("Semantic search finds memos by meaning", "语义搜索：按意思找笔记");
          return {
            strong: semanticBusy || semantic.status === "error" ? undefined : semanticOn ? tr("Semantic search on", "语义搜索已开启") : undefined,
            text
          };
        })}
        onClick={() => {
          if (semantic.status === "error") {
            setSettings({ section: "semantic" });
            return;
          }
          // While work is unfinished the Brain is a monitor, not a
          // switch: it opens the panel and marks the progress block.
          if (semanticBusy) {
            setModelSettingsAttend((count) => count + 1);
            setSettings({ section: "semantic" });
            return;
          }
          // Switching the lens off drops every semantic-only row and
          // re-sorts what stays, all in this commit, so it moves like
          // a filter change. Switching it on changes nothing yet —
          // the ranking lands later and animates its own arrival.
          if (semanticOn) changeFeed(() => setSemanticOn(false));
          else setSemanticOn(true);
        }}
      >
        <Brain size={17} aria-hidden="true" />
        {/* Kept mounted so the badge pops in when work starts and
            shrinks away when it ends instead of blinking. */}
        <span className={`semantic-toggle-progress${semanticBusy ? " is-shown" : ""}`} aria-hidden="true">
          <Loader2 size={9} className="spin" />
        </span>
      </button>
      <SearchFilter
        filters={filters}
        saved={savedFilters}
        activeSavedId={activeSavedId}
        canSave={filtersActive && statsDrilldown === null}
        disabled={false}
        activeTag={activeTag}
        minDay={minDay}
        openRequest={filterOpenRequest}
        openTarget={filterOpenTarget}
        onToggleFacet={toggleFacet}
        onDateChange={patchDateRange}
        onPresetRange={applyPresetRange}
        onClearDates={clearDateRange}
        onApplySaved={applySavedFilter}
        onDeleteSaved={deleteSavedFilter}
        onSaveCurrent={() => setSavingFilter(true)}
      />
      {/* The result line, read out once typing settles. */}
      <p className="search-sr" role="status">
        {searchAnnouncement}
      </p>
    </div>
  );
}
