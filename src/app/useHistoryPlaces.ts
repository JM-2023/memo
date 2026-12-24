import { type RefObject, useCallback, useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { FACET_ROWS } from "../components/SearchFilter";
import type { SettingsPlace } from "../components/settings/SettingsShell";
import { useLayer, useLayersUp } from "../hooks/useLayer";
import { formatDayLabel } from "../lib/dates";
import { DEMO_MODE } from "../lib/demo";
import { standingLayers, topLayer } from "../lib/layerStack";
import { captureFeedPlace, isLayerState, lensesEqual, navIdOf, type NavLens, restoreFeedPlace, ROOT_LENS } from "../lib/navHistory";
import { buildReviewDay, persistReviewDay, reviewDayStarved, reviewDayValid } from "../lib/review";
import { memosOf } from "../lib/syncState";
import { FEED_PAGE } from "./model";
import type { Notebook } from "./notebook";
import type { BootstrapLoad } from "./useBootstrapLoad";
import type { Dialogs } from "./useDialogs";
import type { DialogSubjects } from "./useDialogSubjects";
import type { Drawer } from "./useDrawer";
import type { FilterChips } from "./useFilterChips";
import type { Lens } from "./useLens";
import type { Navigation } from "./useNavigation";
import type { NotebookViews } from "./useNotebookViews";
import type { Records } from "./useRecords";
import type { ReviewState } from "./useReviewState";
import type { SearchScope } from "./useSearchScope";
import type { SelectionState } from "./useSelectionState";
import type { Session } from "./useSession";
import { useI18n } from "../lib/i18n";

interface HistoryPlacesDeps {
  session: Session;
  notebook: Notebook;
  records: Records;
  lens: Lens;
  review: ReviewState;
  dialogs: Dialogs;
  selection: SelectionState;
  drawer: Drawer;
  coldLoad: BootstrapLoad;
  views: NotebookViews;
  scope: SearchScope;
  subjects: DialogSubjects;
  nav: Navigation;
  chips: FilterChips;
  layerEntryRef: RefObject<boolean>;
  layerSkipPopsRef: RefObject<number>;
  layerBackTimerRef: RefObject<number>;
}

/**
 * Back and Forward: places in the feed, and the layers open over it.
 */
export function useHistoryPlaces({
  session, notebook, records, lens, review, dialogs, selection, drawer, coldLoad, views, scope, subjects, nav, chips, layerEntryRef,
  layerSkipPopsRef, layerBackTimerRef
}: HistoryPlacesDeps) {
  const { locale, tr } = useI18n();
  const { confirmLogout, phase, sessionEpochRef } = session;
  const { moveFeed, syncStateRef } = notebook;
  const { bootstrapJobRef } = records;
  const {
    activeDay, activeTag, currentNavIdRef, filters, navBootedRef, navIntentRef, navStoreRef, pendingPlaceRef, savingFilter, setActiveDay,
    setActiveTag, setFilters, setPlaceTick, setStatsDrilldown, setTrashComposition, setTrashQuery, setView, statsDrilldown,
    trashComposingRef, view
  } = lens;
  const { drawReviewDay, provisionalReviewRef, reviewDay, reviewHiddenSet, reviewSettings, setReviewDay } = review;
  const {
    bulkTagOpen, changingPasscode, importTarget, lightbox, renameTagTarget, revealTag, setConfirmBatchDelete, setEnableSemanticWhenReady,
    setLayerCloseSignal, setLightbox, setModelSettingsAttend, setSettings, setStatsOpen, settings, shareMemo, shortcutsOpen, statsOpen
  } = dialogs;
  const { setSelectMode, setSelected } = selection;
  const { closeDrawer, drawerClosing, drawerOpen } = drawer;
  const { changingPasscodeRef, passcodeChangesRef } = coldLoad;
  const { activeMemos } = views;
  const { trimmedQuery } = scope;
  const { relatedMemo, tagMemo } = subjects;
  const { changeFeed, holdForOpenEdit, navLens, navLensRef, noteLeavingPlace, returnToFeed, swapQuery } = nav;
  const { rangeChipLabel, statsChipLabel } = chips;

  const openTrash = useCallback(() => {
    if (view === "trash") return;
    if (holdForOpenEdit("open Trash", "打开回收站")) return;
    changeFeed(
      () => {
        setView("trash");
        setTrashQuery("");
        setTrashComposition(null);
        trashComposingRef.current = false;
        setStatsDrilldown(null);
        // Same flush: the "已选 N 条" pill hands topbar-action to the Empty
        // Trash pill inside one morph instead of two competing transitions.
        setSelectMode(false);
        setSelected(new Set());
        setConfirmBatchDelete(false);
      },
      (lens) => ({ ...lens, view: "trash", drilldown: null })
    );
  }, [view, changeFeed, holdForOpenEdit]);

  /**
   * Opening 每日回顾 is what draws the batch: the first visit of a local day
   * freezes today's picks (in state and localStorage) and every later visit
   * replays them. Setting the batch inside the same flush as the view switch
   * lets the lens change carry cards shared with the previous feed to their
   * new positions instead of replaying entrances.
   */
  const openReview = useCallback(() => {
    if (view !== "review" && holdForOpenEdit("open Daily review", "打开每日回顾")) return;
    let next = reviewDay;
    const provisionalStale = next !== null && next === provisionalReviewRef.current && !bootstrapJobRef.current;
    if (!reviewDayValid(next, reviewSettings) || provisionalStale || reviewDayStarved(next, activeMemos, reviewSettings, new Date(), reviewHiddenSet)) {
      next = drawReviewDay(activeMemos, reviewSettings);
    }
    // Re-clicking the nav item on a still-valid day is a no-op; on a rolled-
    // over day it deals the new batch in place.
    if (view === "review" && next === reviewDay) return;
    changeFeed(
      () => {
        if (next !== reviewDay) setReviewDay(next);
        setView("review");
        setStatsDrilldown(null);
        setSelectMode(false);
        setSelected(new Set());
        setConfirmBatchDelete(false);
      },
      // Re-dealt in place (a new day), the review is a new list, not a return.
      (lens) => (view === "review" ? lens : { ...lens, view: "review", drilldown: null })
    );
  }, [view, reviewDay, reviewSettings, activeMemos, reviewHiddenSet, changeFeed, holdForOpenEdit, drawReviewDay]);

  // Crossing midnight while the review view sits open: returning focus (or
  // visibility) re-checks the frozen batch and deals the new day in place.
  useEffect(() => {
    if (phase !== "ready" || view !== "review") return;
    function refresh() {
      if (document.visibilityState === "hidden") return;
      if (reviewDayValid(reviewDay, reviewSettings)) return;
      const next = drawReviewDay(memosOf(syncStateRef.current), reviewSettings);
      moveFeed("lens", [], () => setReviewDay(next));
    }
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [phase, view, reviewDay, reviewSettings, drawReviewDay, moveFeed]);

  // An empty batch frozen before anything qualified (the notebook was empty
  // when Review first opened) gives way once memos do — a sync bringing them
  // in while Review is up deals the real batch, as a new list.
  useEffect(() => {
    if (phase !== "ready" || view !== "review" || !reviewDayValid(reviewDay, reviewSettings)) return;
    if (!reviewDayStarved(reviewDay, activeMemos, reviewSettings, new Date(), reviewHiddenSet)) return;
    const frame = window.requestAnimationFrame(() => {
      const next = drawReviewDay(activeMemos, reviewSettings);
      moveFeed("lens", [], () => setReviewDay(next));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [phase, view, reviewDay, reviewSettings, activeMemos, reviewHiddenSet, drawReviewDay, moveFeed]);

  /** Put a remembered lens on screen (Back/Forward, or a reload). */
  function applyNavLens(lens: NavLens) {
    // Review replays the day's frozen batch, drawing it first if the day
    // rolled over — what openReview does.
    if (lens.view === "review" && (!reviewDayValid(reviewDay, reviewSettings) || reviewDayStarved(reviewDay, activeMemos, reviewSettings, new Date(), reviewHiddenSet))) {
      const next = buildReviewDay(activeMemos, reviewSettings, new Date(), reviewHiddenSet);
      persistReviewDay(next);
      setReviewDay(next);
    }
    // A selection and a Trash search belong to the view they were made in.
    if (lens.view !== view) {
      setSelectMode(false);
      setSelected(new Set());
      setConfirmBatchDelete(false);
      setTrashQuery("");
      setTrashComposition(null);
    }
    setView(lens.view);
    setActiveTag(lens.tag);
    setActiveDay(lens.day);
    setStatsDrilldown(lens.drilldown);
    setFilters(lens.filters);
    swapQuery(lens.query);
  }

  // Records lens changes into session history. The first ready commit
  // either restores the lens this tab's entry remembers (a reload) or stamps
  // the entry with the current one. After that a discrete pick adds an
  // entry and anything else (typing) edits the current one.
  useLayoutEffect(() => {
    const store = navStoreRef.current;
    if (phase !== "ready" || !store) {
      navBootedRef.current = false;
      return;
    }
    if (!navBootedRef.current) {
      navBootedRef.current = true;
      try {
        window.history.scrollRestoration = "manual";
      } catch {
        // Older engines: the browser's own restore only lands at the top.
      }
      const id = navIdOf(window.history.state);
      const entry = id ? store.get(id) : null;
      if (id && entry) {
        // Reloaded on a layer's entry (the drawer was open): the layer isn't,
        // so step down to the lens entry it covered rather than leave a Back
        // press that changes nothing.
        if (isLayerState(window.history.state)) {
          layerSkipPopsRef.current += 1;
          window.history.back();
        }
        currentNavIdRef.current = id;
        if (!lensesEqual(entry.lens, navLens)) applyNavLens(entry.lens);
        if (entry.place) {
          pendingPlaceRef.current = entry.place;
          setPlaceTick((tick) => tick + 1);
        }
      } else {
        currentNavIdRef.current = store.replace(null, navLens);
      }
      return;
    }
    const intent = navIntentRef.current;
    navIntentRef.current = "replace";
    const id = currentNavIdRef.current;
    const entry = id ? store.get(id) : null;
    if (entry && lensesEqual(entry.lens, navLens)) return;
    if (intent === "push" && entry && layerEntryRef.current) {
      // A pick made inside a layer (a tag in the drawer, a Stats bar) takes
      // over the layer's own entry: one Back step back to the lens the layer
      // covered, and closing the layer has no entry left to step off.
      currentNavIdRef.current = store.replace(null, navLens, id);
      // A layer that stays up through the pick (the search list while the
      // first letters of a search go in, or the filter panel while facets
      // toggle) keeps a Back step of its own over the new lens, so Back
      // still closes it before it changes the feed.
      if (standingLayers().length > 0) store.pushLayer(currentNavIdRef.current);
      else layerEntryRef.current = false;
      return;
    }
    // Each pushed entry remembers the one it covers, so a later pick that
    // lands back on that lens can return to its reading place (changeFeed).
    currentNavIdRef.current = intent === "push" && entry ? store.push(navLens, id) : store.replace(id, navLens);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per lens change; applyNavLens reads this render
  }, [phase, navLens]);

  // The tab's title names the lens the way the location trail does, so the
  // long-press Back menu reads as a list of places rather than a column of
  // "MEMO". Declared after the recorder above: a lens change pushes its entry
  // first and titles it second, so each entry keeps its own title. Tag paths
  // and search words never reach it: they are memo content, and a title
  // outlives a logout in the browser's global history (see navHistory.ts).
  // A tag lens reads as "Tag", a search as "Search".
  const lensTitle =
    view === "trash"
      ? tr("Trash", "回收站")
      : view === "review"
        ? tr("Daily review", "每日回顾")
        : [
            activeTag ? tr("Tag", "标签") : null,
            activeDay ? formatDayLabel(activeDay, locale) : null,
            statsDrilldown?.kind === "tag" ? tr("Tag", "标签") : statsChipLabel,
            rangeChipLabel,
            ...FACET_ROWS.filter((row) => filters[row.key]).map((row) => tr(row.en, row.zh)),
            trimmedQuery ? tr("Search", "搜索") : null
          ]
            .filter(Boolean)
            .join(" · ");
  useLayoutEffect(() => {
    const brand = DEMO_MODE ? "MEMO Demo" : "MEMO";
    document.title = phase === "ready" && lensTitle ? `${lensTitle} · ${brand}` : brand;
  }, [phase, lensTitle]);

  // App's own layers on the stack (lib/layerStack), beside the menus, the
  // search list and the filter panel that register themselves. The dialogs
  // share one place: Back bumps their close signal, and each leaves as its
  // Cancel would — through its exit, and not while it is busy or holding a
  // draft (mayRefuse: their entry stays until they really go). The drawer
  // holds its place through its slide out, so the panel it hands over to
  // (Statistics, a dialog) inherits the entry, while leaving:true stops Back
  // and picks made inside it from counting it as still up.
  const [dialogCloseSignal, setDialogCloseSignal] = useState(0);
  const dialogUp =
    shareMemo !== null ||
    bulkTagOpen ||
    tagMemo !== null ||
    relatedMemo !== null ||
    importTarget !== null ||
    renameTagTarget !== null ||
    revealTag !== null ||
    savingFilter ||
    confirmLogout ||
    shortcutsOpen;
  const dialogMayRefuse =
    shareMemo !== null ||
    bulkTagOpen ||
    tagMemo !== null ||
    importTarget !== null ||
    renameTagTarget !== null ||
    revealTag !== null ||
    savingFilter ||
    confirmLogout;
  useLayer(drawerOpen, () => closeDrawer(), { leaving: drawerClosing });
  useLayer(statsOpen, () => setLayerCloseSignal((count) => count + 1), { coversBottom: true });
  // Back steps through the panel's own pages first, so its entry stays until it has really closed.
  useLayer(settings !== null, () => setLayerCloseSignal((count) => count + 1), { mayRefuse: true, coversBottom: true });
  useLayer(lightbox !== null, () => setLayerCloseSignal((count) => count + 1));
  useLayer(dialogUp, () => setDialogCloseSignal((count) => count + 1), { mayRefuse: dialogMayRefuse, coversBottom: true });

  const popNav = useEffectEvent((state: unknown, browserAnimated: boolean) => {
    // Our own step off a layer's entry, after the layer closed from the UI.
    if (layerSkipPopsRef.current > 0) {
      layerSkipPopsRef.current -= 1;
      return;
    }
    const store = navStoreRef.current;
    if (!store) return;
    const id = navIdOf(state);
    if (layerEntryRef.current) {
      // Back off the layer's entry onto the lens it covered: the topmost
      // layer closes through its own exit, and that is all — the feed behind
      // it stays where it is. While more layers stay up (a menu over the
      // drawer), or the one on top may decline (a dialog busy or holding a
      // draft), the layer's entry goes straight back on top: the next Back
      // still has a layer to close, and one that did close steps off it
      // itself (the effect below).
      if (id !== null && id === currentNavIdRef.current) {
        const top = topLayer();
        if (top && (standingLayers().length > 1 || top.mayRefuse())) store.pushLayer(id);
        else layerEntryRef.current = false;
        top?.close();
        return;
      }
      layerEntryRef.current = false;
    } else if (isLayerState(state)) {
      // Forward onto the entry of a layer that has since closed: there is
      // nothing to reopen, so step back over it.
      layerSkipPopsRef.current += 1;
      window.history.back();
      return;
    }
    // Multi-step history jump (or a rate-limited push that lacked a layer
    // entry) while a busy/dirty dialog is still up: keep the current lens and
    // let the dialog answer Back itself.
    const strayTop = topLayer();
    if (strayTop?.mayRefuse()) {
      currentNavIdRef.current = store.push(navLensRef.current);
      layerEntryRef.current = true;
      store.pushLayer(currentNavIdRef.current);
      strayTop.close();
      return;
    }
    const entry = id ? store.get(id) : null;
    const lens = entry?.lens ?? ROOT_LENS;
    const current = navLensRef.current;
    // Trash and Daily review wait for an open edit, as their nav items do.
    // The browser has already stepped, so the lens on screen goes back on top.
    if (lens.view !== current.view && lens.view !== "memos") {
      const held = lens.view === "trash" ? holdForOpenEdit("open Trash", "打开回收站") : holdForOpenEdit("open Daily review", "打开每日回顾");
      if (held) {
        currentNavIdRef.current = store.push(current);
        return;
      }
    }
    noteLeavingPlace();
    // An id the store no longer knows (an entry from before a logout, or one
    // trimmed past the cap) is stamped again with the lens it now shows, so
    // the next pick still adds a Back step on top of it.
    currentNavIdRef.current = id && entry ? id : store.replace(id, lens);
    for (const layer of standingLayers().reverse()) layer.close();
    if (drawerOpen) closeDrawer();
    setStatsOpen(false);
    setLightbox(null);
    if (lensesEqual(lens, current)) {
      if (entry?.place) restoreFeedPlace(entry.place);
      return;
    }
    returnToFeed(() => applyNavLens(lens), entry?.place ?? null, "replace", !browserAnimated);
  });

  useEffect(() => {
    if (phase !== "ready") return;
    // A Back swipe that the browser already slid in (iOS Safari, Chrome on
    // Android) lands without the feed morph on top.
    const onPopState = (event: PopStateEvent) => popNav(event.state, (event as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true);
    // A reload in this tab comes back to the same card, not just the lens.
    const onPageHide = () => {
      const id = currentNavIdRef.current;
      if (id) navStoreRef.current?.setPlace(id, captureFeedPlace(FEED_PAGE));
      navStoreRef.current?.flush();
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [phase]);

  // Back closes the topmost layer and nothing else. The first layer up (a
  // menu, the search list, the filter panel, the drawer, Stats, the
  // lightbox, a dialog) pushes a transient entry over the lens entry (same
  // lens id); Back steps off it and the popstate above only closes the layer
  // — on Android that keeps Back inside #work, and at the root it no longer
  // leaves the app. Closed from the UI instead, the last layer steps off its
  // entry itself, a beat later so a layer handing over to the next (the
  // drawer's Statistics item) keeps it rather than stepping off and on
  // again. A pick made inside a layer takes the entry over (the recorder).
  const layerOpen = useLayersUp();
  useEffect(() => {
    if (phase !== "ready") {
      layerEntryRef.current = false;
      layerSkipPopsRef.current = 0;
      return;
    }
    if (layerOpen) {
      const id = currentNavIdRef.current;
      if (!layerEntryRef.current && id) {
        layerEntryRef.current = true;
        navStoreRef.current?.pushLayer(id);
      }
      return;
    }
    if (!layerEntryRef.current) return;
    layerBackTimerRef.current = window.setTimeout(() => {
      if (!layerEntryRef.current) return;
      layerEntryRef.current = false;
      if (!isLayerState(window.history.state)) return;
      layerSkipPopsRef.current += 1;
      window.history.back();
    }, 80);
    return () => window.clearTimeout(layerBackTimerRef.current);
  }, [phase, layerOpen]);

  function closeSettings() {
    setSettings(null);
    setModelSettingsAttend(0);
    setEnableSemanticWhenReady(false);
  }

  function navigateSettings(place: SettingsPlace) {
    if (place.page === "passcode" && !changingPasscode) {
      sessionEpochRef.current += 1;
      passcodeChangesRef.current += 1;
      changingPasscodeRef.current = true;
    }
    setSettings(place);
  }

  return { openTrash, openReview, dialogCloseSignal, navigateSettings, closeSettings };
}

export type HistoryPlaces = ReturnType<typeof useHistoryPlaces>;
