import { useCallback, useEffect, useRef, useState } from "react";
import { useSemanticSearch } from "../hooks/useSemanticSearch";
import { layerCount } from "../lib/layerStack";
import { useModelDownloadPhase } from "../lib/modelDownload";
import { storedModelState } from "../lib/modelLoader";
import { queryIsEmpty } from "../lib/search";
import { globalShortcutOf, isTextEntry, isUndoLabel, revealComposer } from "../lib/shortcuts";
import type { Dialogs } from "./useDialogs";
import type { Lens } from "./useLens";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { SearchScope } from "./useSearchScope";
import type { Session } from "./useSession";
import type { Toasts } from "./useToasts";
import { useI18n } from "../lib/i18n";

interface SemanticStateDeps {
  session: Session;
  records: Records;
  lens: Lens;
  dialogs: Dialogs;
  toaster: Toasts;
  views: NotebookViews;
  scope: SearchScope;
}

/**
 * Semantic search: whether it is on, what the model is doing, and the results
 * the feed may show for this query.
 */
export function useSemanticState({ session, records, lens, dialogs, toaster, views, scope }: SemanticStateDeps) {
  const { tr } = useI18n();
  const { phase } = session;
  const { bootstrapLoad } = records;
  const { semanticOn, setSemanticOn, view } = lens;
  const { setEnableSemanticWhenReady, setSettings, setShortcutsOpen } = dialogs;
  const { dismissToast, toastsRef } = toaster;
  const { confirmedActiveMemos } = views;
  const { feedQuery, parsedQuery, semanticScopeIds } = scope;

  // Whether the semantic model is on this device, so the list can offer
  // "search by meaning" without sending the reader to a download.
  const [modelOnDevice, setModelOnDevice] = useState(false);

  /**
   * How a landed ranking reaches the feed. The single biggest reorder in the
   * app — every card can move at once, and rows sharing no keyword with the
   * query join the list — used to be the one feed reorder that cut instead of
   * moving: arrivals played their entrance while everything the reader was
   * already looking at teleported. It reads as a filter change, so it moves
   * like one (swapFeed, wired in below: the swap needs state declared after
   * this call, and a ranking can only land long after the first render).
   */
  const publishSemanticRef = useRef<(commit: () => void) => void>((commit) => commit());
  const publishSemanticResults = useCallback((commit: () => void) => publishSemanticRef.current(commit), []);

  // Semantic ranking rides the same search box. Keyword/phrase matching stays
  // active as the high-confidence tier; semantic results add related memos.
  // Ranking only runs in the memos view: Trash has its own keyword-only
  // search and review none, so the hook sees their query as empty.
  // Activation also waits for phase "ready": the sealed index only opens with
  // the cache key adopted from the first authenticated response, and starting
  // earlier misreads "not decryptable yet" as "no index", throwing away the
  // persisted vectors and re-embedding the whole notebook on every refresh.
  // It also waits out a cold start's background pages: reconciling against
  // the partial set would prune (and save) the vectors of every memo not yet
  // loaded, then embed them all again as their pages arrive.
  const semantic = useSemanticSearch(
    semanticOn && phase === "ready" && !bootstrapLoad,
    confirmedActiveMemos,
    view === "memos" ? feedQuery : "",
    semanticScopeIds,
    publishSemanticResults
  );
  // Gated on the switch as well as the hook's own state: the hook drops its
  // results from an effect, a commit later than the click that flipped the
  // switch, and the swap animating that click has to see the keyword-only
  // list it is switching back to.
  const semanticResults = semanticOn && view === "memos" ? semantic.results : null;
  // The previous query's ranking, held while this one is on its way: its
  // rows keep their places (the feed moves once, when the answer lands), but
  // nothing counts, announces or marks them as answers to the current text.
  const semanticStale = semanticResults !== null && semantic.stale;
  // The model download lives at app level (it outlives the settings panel),
  // so the Brain shows it as unfinished work too: closing the panel never
  // hides a running download.
  // Only the phase and the hook's busy bit reach App: the counters behind them
  // tick per batch and per slice, and only the settings panel shows them.
  const modelPhase = useModelDownloadPhase();
  const modelBusy = modelPhase === "downloading" || modelPhase === "activating";
  const semanticBusy = modelBusy || semantic.status === "preparing" || semantic.status === "indexing" || semantic.queryBusy;
  // Busy or stopped, the Brain opens the details panel rather than toggling.
  const semanticMonitor = semanticBusy || semantic.status === "error";
  // Its state in words for the button's accessible name — the counts stay
  // in the bubble and the panel.
  const semanticState =
    semantic.status === "error"
      ? tr("stopped", "已停止")
      : modelBusy
        ? modelPhase === "downloading"
          ? tr("downloading the model", "模型下载中")
          : tr("starting the model", "模型启动中")
        : semantic.status === "indexing"
          ? tr("indexing", "索引中")
          : semantic.queryBusy
            ? tr("working", "正在工作")
            : semantic.status === "preparing"
              ? tr("loading the model", "模型加载中")
              : null;
  // This query's ranking is still on its way. The keyword tier answers within
  // the keystroke, meaning answers a beat later, so a feed with nothing in it
  // yet is "still looking" — saying "no matching memos" there makes the app
  // contradict itself half a second later on every search whose answer is
  // semantic. Only for a live index: with no vectors to rank, or the model
  // still loading, the keyword answer is the whole answer.
  const semanticPending =
    semanticOn &&
    view === "memos" &&
    (semanticResults === null || semanticStale) &&
    !queryIsEmpty(parsedQuery) &&
    semantic.indexedMemos > 0 &&
    (semantic.status === "ready" || semantic.status === "indexing");
  useEffect(() => {
    try {
      if (semanticOn) localStorage.setItem("memo:semantic-search", "1");
      else localStorage.removeItem("memo:semantic-search");
    } catch {
      // Preference persistence is best-effort.
    }
  }, [semanticOn]);
  // Toggling semantic search on a device without the model routes straight
  // to the download dialog instead of leaving a silently dead switch.
  useEffect(() => {
    if (semantic.status !== "model-missing") return;
    setSemanticOn(false);
    setEnableSemanticWhenReady(true);
    setSettings({ section: "semantic" });
  }, [semantic.status]);

  /** Cheap (a key listing): asked as the box takes focus, not on every key. */
  const checkModelOnDevice = useCallback(() => {
    void storedModelState().then(
      (state) => setModelOnDevice(state === "complete"),
      () => setModelOnDevice(false)
    );
  }, []);

  // ---- The app's own keys (lib/shortcuts) ----
  // Only outside text fields and layers: the editor keeps ⌘K and friends,
  // the feed its select-mode keys, a menu, a panel or a dialog everything.
  // The layer stack is asked at the press, so a layer that registered in
  // this very commit already counts.
  useEffect(() => {
    if (phase !== "ready") return;
    function onKeyDown(event: KeyboardEvent) {
      const shortcut = globalShortcutOf(event);
      if (!shortcut || layerCount() > 0) return;
      if (isTextEntry(document.activeElement) || (event.target instanceof Element && isTextEntry(event.target))) return;
      // An open menu or panel answers its own keys.
      if (document.querySelector("[aria-modal='true'], .action-menu")) return;
      if (shortcut === "search") {
        const field = document.querySelector<HTMLInputElement>(".topbar .search-tools input");
        if (!field || field.closest("[inert]") || field.getClientRects().length === 0) return;
        event.preventDefault();
        field.focus();
        try {
          field.setSelectionRange(field.value.length, field.value.length);
        } catch {
          // Not every field type keeps a selection.
        }
        return;
      }
      if (shortcut === "compose") {
        if (revealComposer(window.matchMedia("(prefers-reduced-motion: reduce)").matches)) event.preventDefault();
        return;
      }
      if (shortcut === "undo") {
        // The newest toast only, and only its Undo: ⌘Z never reaches past
        // what the reader can see.
        const newest = toastsRef.current.filter((toast) => !toast.leaving).at(-1);
        if (!newest?.action || !isUndoLabel(newest.action.label)) return;
        event.preventDefault();
        newest.action.run();
        dismissToast(newest.id);
        return;
      }
      event.preventDefault();
      setShortcutsOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, dismissToast]);

  return {
    semanticResults, semantic, semanticStale, semanticPending, publishSemanticRef, modelOnDevice, modelBusy, checkModelOnDevice,
    semanticMonitor, semanticState, modelPhase, semanticBusy, setModelOnDevice
  };
}

export type SemanticState = ReturnType<typeof useSemanticState>;
