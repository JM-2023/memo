import { useLayoutEffect, useMemo, useRef } from "react";
import { FACET_ROWS } from "../components/SearchFilter";
import { formatDayLabel } from "../lib/dates";
import { statsDrilldownLabel } from "../lib/statsDrilldown";
import type { Lens } from "./useLens";
import type { SelectionState } from "./useSelectionState";
import { useI18n } from "../lib/i18n";

interface FilterChipsDeps {
  lens: Lens;
  selection: SelectionState;
}

/**
 * The chips in the location trail.
 */
export function useFilterChips({ lens, selection }: FilterChipsDeps) {
  const { locale, tr } = useI18n();
  const { activeDay, filters, statsDrilldown, view } = lens;
  const { selectMode } = selection;

  // Breadcrumb chip text for the date range; reversed ends still read as the
  // span between them (the predicate normalizes the same way).
  const rangeChipLabel = useMemo(() => {
    const { dateFrom, dateTo } = filters;
    if (dateFrom !== null && dateTo !== null) {
      const [lo, hi] = dateFrom <= dateTo ? [dateFrom, dateTo] : [dateTo, dateFrom];
      return lo === hi ? formatDayLabel(lo, locale) : `${formatDayLabel(lo, locale)} – ${formatDayLabel(hi, locale)}`;
    }
    if (dateFrom !== null) return tr(`From ${formatDayLabel(dateFrom, locale)}`, `${formatDayLabel(dateFrom, locale)} 起`);
    if (dateTo !== null) return tr(`Until ${formatDayLabel(dateTo, locale)}`, `${formatDayLabel(dateTo, locale)} 止`);
    return null;
  }, [filters, locale, tr]);
  const statsChipLabel = useMemo(() => (statsDrilldown ? statsDrilldownLabel(statsDrilldown, locale) : null), [statsDrilldown, locale]);

  // Filter-chip entrance choreography, Crumbs-style: chips new this commit
  // cascade in behind the pill on a short capped ripple, while chips already in the trail sit
  // still. The identity list is by lens ("day", "range", facet keys) — the
  // day chip keeps its identity across repicks, so changing days morphs the
  // label in place instead of replaying an entrance. The previous list
  // updates in a layout effect, after the render that compared against it.
  const chipKeys = useMemo(() => {
    if (view !== "memos" || selectMode) return [];
    const keys: string[] = [];
    if (activeDay) keys.push("day");
    if (statsChipLabel) keys.push("stats");
    if (rangeChipLabel) keys.push("range");
    for (const row of FACET_ROWS) if (filters[row.key]) keys.push(row.key);
    return keys;
  }, [view, selectMode, activeDay, statsChipLabel, rangeChipLabel, filters]);
  const prevChipsRef = useRef<string[]>([]);
  const prevChips = prevChipsRef.current;
  useLayoutEffect(() => {
    prevChipsRef.current = chipKeys;
  }, [chipKeys]);
  let newChipCount = 0;
  const chipDelay = (key: string) => (prevChips.includes(key) ? undefined : `${Math.min(newChipCount++, 3) * 0.02}s`);

  return { statsChipLabel, rangeChipLabel, chipDelay, chipKeys };
}

export type FilterChips = ReturnType<typeof useFilterChips>;
