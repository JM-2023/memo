import { Calendar, CalendarRange, ChartNoAxesColumn } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { Dialogs } from "../../app/useDialogs";
import type { Filtering } from "../../app/useFeedFilters";
import type { FilterChips } from "../../app/useFilterChips";
import type { Lens } from "../../app/useLens";
import type { Navigation } from "../../app/useNavigation";
import { formatDayLabel } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { FilterChip } from "../FilterChip";
import { FACET_ROWS, type FilterOpenTarget } from "../SearchFilter";

interface TrailChipsProps {
  dialogs: Dialogs;
  lens: Lens;
  nav: Navigation;
  filtering: Filtering;
  chips: FilterChips;
  setFilterOpenRequest: Dispatch<SetStateAction<number>>;
  setFilterOpenTarget: Dispatch<SetStateAction<FilterOpenTarget>>;
  armFocusFloor: () => void;
}

/**
 * The lenses that narrow the list, each with its own way out.
 */
export function TrailChips({ dialogs, lens, nav, filtering, chips, setFilterOpenRequest, setFilterOpenTarget, armFocusFloor }: TrailChipsProps) {
  const { locale, tr } = useI18n();
  const { setStatsOpen } = dialogs;
  const { activeDay, filters } = lens;
  const { pickDay } = nav;
  const { clearDateRange, clearRefinements, clearStatsDrilldown, toggleFacet } = filtering;
  const { chipDelay, chipKeys, rangeChipLabel, statsChipLabel } = chips;

  return (
    <>
      {activeDay ? (
        <FilterChip
          icon={Calendar}
          label={formatDayLabel(activeDay, locale)}
          clearLabel={tr(`Clear date filter: ${formatDayLabel(activeDay, locale)}`, `清除日期筛选：${formatDayLabel(activeDay, locale)}`)}
          transitionName="day-filter-chip"
          delay={chipDelay("day")}
          onClear={() => {
            armFocusFloor();
            pickDay(null);
          }}
        />
      ) : null}
      {statsChipLabel ? (
        // Its label is the way back into Statistics, opening on the
        // year and place the drill left it at; its × lifts the lens.
        <FilterChip
          icon={ChartNoAxesColumn}
          label={statsChipLabel}
          clearLabel={tr(`Clear statistics filter: ${statsChipLabel}`, `清除统计筛选：${statsChipLabel}`)}
          editLabel={tr(`Back to Statistics: ${statsChipLabel}`, `回到统计：${statsChipLabel}`)}
          transitionName="stats-filter-chip"
          delay={chipDelay("stats")}
          onClear={() => {
            armFocusFloor();
            clearStatsDrilldown();
          }}
          onEdit={() => setStatsOpen(true)}
        />
      ) : null}
      {rangeChipLabel ? (
        <FilterChip
          icon={CalendarRange}
          label={rangeChipLabel}
          clearLabel={tr(`Clear date range: ${rangeChipLabel}`, `清除日期范围：${rangeChipLabel}`)}
          editLabel={tr(`Edit date range: ${rangeChipLabel}`, `编辑日期范围：${rangeChipLabel}`)}
          transitionName="range-filter-chip"
          delay={chipDelay("range")}
          onClear={() => {
            armFocusFloor();
            clearDateRange();
          }}
          onEdit={() => {
            setFilterOpenTarget("range");
            setFilterOpenRequest((n) => n + 1);
          }}
        />
      ) : null}
      {FACET_ROWS.filter((row) => filters[row.key]).map((row) => (
        <FilterChip
          key={row.key}
          icon={row}
          label={tr(row.en, row.zh)}
          clearLabel={tr(`Clear “${row.en}” filter`, `清除「${row.zh}」筛选`)}
          editLabel={tr(`Edit filters: “${row.en}”`, `编辑筛选：「${row.zh}」`)}
          transitionName={`facet-chip-${row.key}`}
          delay={chipDelay(row.key)}
          onClear={() => {
            armFocusFloor();
            toggleFacet(row.key);
          }}
          onEdit={() => {
            setFilterOpenTarget(row.key);
            setFilterOpenRequest((n) => n + 1);
          }}
        />
      ))}
      {/* Two or more lenses: one press lifts them all, keeping the
          tag (where the reader is) and the search text. */}
      {chipKeys.length >= 2 ? (
        <button
          type="button"
          className="filter-clear"
          data-motion="filter-clear"
          aria-label={tr("Clear all filters", "清除全部筛选")}
          onClick={() => {
            armFocusFloor();
            clearRefinements();
          }}
        >
          {tr("Clear", "清除")}
        </button>
      ) : null}
    </>
  );
}
