import { useEffect, useLayoutEffect, useState } from "react";
import { loadRecentSearches, persistRecentSearches, RECENT_SEARCHES_KEY } from "../lib/recentSearches";
import {
  loadReviewHidden, loadReviewSeen, loadReviewSettings, HIDDEN_KEY as REVIEW_HIDDEN_KEY, SEEN_KEY as REVIEW_SEEN_KEY,
  SETTINGS_KEY as REVIEW_SETTINGS_KEY
} from "../lib/review";
import { loadSavedFilters, persistSavedFilters, STORAGE_KEY as SAVED_FILTERS_KEY } from "../lib/savedFilters";
import { applyTheme, loadTheme, type ThemeChoice } from "../lib/theme";
import { refreshWorkspace } from "../lib/workspaceStorage";
import type { Lens } from "./useLens";
import type { ReviewState } from "./useReviewState";
import type { Session } from "./useSession";

interface DevicePrefsDeps {
  session: Session;
  lens: Lens;
  review: ReviewState;
}

/**
 * What this device remembers about the reader's choices. Every open tab follows
 * the latest write.
 */
export function useDevicePrefs({ session, lens, review }: DevicePrefsDeps) {
  const { phase } = session;
  const { recentSearches, savedFilters, setRecentSearches, setSavedFilters, sortKey } = lens;
  const { setReviewHidden, setReviewSeen, setReviewSettings } = review;

  const [theme, setTheme] = useState<ThemeChoice>(loadTheme);

  // Before paint, so the theme radio's thumb and the page change in one frame.
  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (phase !== "ready") return;
    localStorage.setItem("memo-sort", sortKey);
  }, [phase, sortKey]);

  useEffect(() => {
    if (phase !== "ready") return;
    persistSavedFilters(savedFilters);
  }, [phase, savedFilters]);

  // Recent searches persist the way saved filters do (lib/recentSearches).
  useEffect(() => {
    if (phase !== "ready") return;
    persistRecentSearches(recentSearches);
  }, [phase, recentSearches]);

  // Presets and review settings stay per-device, but every open tab of this
  // device follows the latest write; otherwise a stale tab's next save would
  // overwrite the whole list with its old copy. (A same-value write fires no
  // storage event, so the persist effect above cannot echo back and forth.)
  useEffect(() => {
    if (phase !== "ready") return;
    async function onStorage(event: StorageEvent) {
      const key = await refreshWorkspace(event.key);
      if (key === null || key === SAVED_FILTERS_KEY) setSavedFilters(loadSavedFilters());
      if (key === null || key === REVIEW_SETTINGS_KEY) setReviewSettings(loadReviewSettings());
      if (key === null || key === REVIEW_SEEN_KEY) setReviewSeen(loadReviewSeen());
      if (key === null || key === REVIEW_HIDDEN_KEY) setReviewHidden(loadReviewHidden());
      if (key === null || key === RECENT_SEARCHES_KEY) setRecentSearches(loadRecentSearches());
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [phase]);

  return { theme, setTheme };
}

export type DevicePrefs = ReturnType<typeof useDevicePrefs>;
