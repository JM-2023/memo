import { Search, X } from "lucide-react";
import type { Lens } from "../../app/useLens";
import type { Navigation } from "../../app/useNavigation";
import type { SearchText } from "../../app/useSearchText";
import { useI18n } from "../../lib/i18n";

interface TrashSearchProps {
  lens: Lens;
  nav: Navigation;
  words: SearchText;
}

/**
 * Trash's own search field: words only, no filters and no meaning.
 */
export function TrashSearch({ lens, nav, words }: TrashSearchProps) {
  const { tr } = useI18n();
  const { searchOpen, setSearchOpen, setTrashComposition, setTrashQuery, trashComposingRef, trashQuery } = lens;
  const { changeFeed } = nav;
  const { searchAnnouncement, trashText } = words;

  return (
    <div className="search-tools" role="search">
      <div className={`searchbox${searchOpen || trashText ? " is-open" : ""}${searchOpen ? " is-focused" : ""}`}>
        <Search size={15} className="searchbox-icon" aria-hidden="true" />
        <input
          type="search"
          value={trashText}
          placeholder={tr("Search Trash", "搜索回收站")}
          aria-label={tr("Search Trash", "搜索回收站")}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => {
            // As in the memo search: mid-composition the box shows
            // the IME's text, and the list (and its scroll) waits
            // for the composed word.
            if (trashComposingRef.current || (event.nativeEvent as InputEvent).isComposing) {
              setTrashComposition(event.target.value);
              return;
            }
            setTrashComposition(null);
            setTrashQuery(event.target.value);
          }}
          onCompositionStart={(event) => {
            trashComposingRef.current = true;
            setTrashComposition(event.currentTarget.value);
          }}
          onCompositionEnd={(event) => {
            trashComposingRef.current = false;
            setTrashComposition(null);
            setTrashQuery(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Escape") {
              // Clears first, then lets go — as the memo search does.
              if (trashQuery) {
                event.preventDefault();
                event.stopPropagation();
                changeFeed(() => setTrashQuery(""));
              } else event.currentTarget.blur();
            } else if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
              event.currentTarget.blur();
            }
          }}
          onFocus={() => setSearchOpen(true)}
          onBlur={() => setSearchOpen(false)}
        />
        <button
          type="button"
          className={`searchbox-clear${trashText ? " is-shown" : ""}`}
          aria-label={tr("Clear search", "清空搜索")}
          aria-hidden={trashText ? undefined : true}
          tabIndex={trashText ? undefined : -1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            if (!trashText) return;
            const input = event.currentTarget.parentElement?.querySelector("input");
            changeFeed(() => {
              setTrashComposition(null);
              setTrashQuery("");
            });
            input?.focus();
          }}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>
      <p className="search-sr" role="status">
        {searchAnnouncement}
      </p>
    </div>
  );
}
