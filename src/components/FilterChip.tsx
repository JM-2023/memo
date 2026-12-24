import { X, type LucideIcon } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { LiveIcon, type LiveMark } from "./LiveIcon";
import { bindTruncationTip, useOptionalTip } from "./truncationTip";

interface FilterChipProps {
  /** Lens-type glyph — the same icon as the filter's source row (heatmap day,
      panel facet), so the chip reads as that row's compact echo in the trail.
      A facet's is live: filled, in its own hue. */
  icon: LucideIcon | LiveMark;
  label: string;
  /** Accessible name for removing this lens. */
  clearLabel: string;
  /** Unique name, as the chip's motion key (lib/chromeMotion.ts). It makes
      the chip glide when the breadcrumb before it changes width, hand its
      label over in place when that changes (repicking a heatmap day), and
      fold back on removal. */
  transitionName: string;
  /** Entrance stagger when several chips mount in one commit (a saved preset
      restoring day + facets at once); a lone chip enters immediately. */
  delay?: string;
  onClear: () => void;
  /** Hands the reader back to the panel the lens came from. With it, the chip
      splits into two targets — label to edit, nub to remove; without it the
      whole chip is the remove button (a heatmap day has no panel to reopen). */
  onEdit?: () => void;
  /** Accessible name for the edit half; required with onEdit. */
  editLabel?: string;
}

/**
 * One active feed lens, riding behind the location pill: the breadcrumb says
 * WHERE, the chips say THROUGH WHAT. A chip whose lens lives in the filter
 * panel opens that panel from its label and removes the lens from its ×; a
 * chip with no panel behind it (a heatmap day) is one large remove button,
 * with the × glyph kept as the affordance cue.
 *
 * The entrance delay is frozen at mount, TrailCrumb-style: the stagger is
 * derived from which chips are new this commit, and re-deriving it on a later
 * render (once the previous chip list has moved on) would retime a finished
 * entrance. Only a real remount legitimately restarts it.
 */
export function FilterChip({ icon, label, clearLabel, transitionName, delay, onClear, onEdit, editLabel }: FilterChipProps) {
  const [entranceDelay] = useState(delay);
  // A label the chip's width cuts short shows in full in the bubble.
  const truncationTip = bindTruncationTip(useOptionalTip(), label, ".filter-chip-label");
  const style: CSSProperties | undefined = entranceDelay ? { animationDelay: entranceDelay } : undefined;
  const hue = "live" in icon ? icon.hue : undefined;
  let glyph: ReactNode;
  if ("live" in icon) glyph = <LiveIcon name={icon.live} on size={15} />;
  else {
    const Icon = icon;
    glyph = <Icon size={13} aria-hidden="true" />;
  }
  if (!onEdit) {
    return (
      <button type="button" className="filter-chip" style={style} data-hue={hue} data-motion={transitionName} aria-label={clearLabel} onClick={onClear} {...truncationTip}>
        {glyph}
        <span className="filter-chip-label">{label}</span>
        <X size={12} className="filter-chip-x" aria-hidden="true" />
      </button>
    );
  }
  return (
    <span className="filter-chip is-editable" style={style} data-hue={hue} data-motion={transitionName}>
      <button type="button" className="filter-chip-main" aria-label={editLabel} onClick={onEdit} {...truncationTip}>
        {glyph}
        <span className="filter-chip-label">{label}</span>
      </button>
      <button type="button" className="filter-chip-x" aria-label={clearLabel} onClick={onClear}>
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  );
}
