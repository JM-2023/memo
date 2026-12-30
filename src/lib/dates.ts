/** Local-timezone date key, e.g. "2026-07-09". All grouping uses local days. */
export function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function dateKeyOf(iso: string): string {
  return dateKey(new Date(iso));
}

function localDateOfKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** One formatter per locale and shape: every card stamps its time through
    here and the heatmap labels hundreds of cells per render, and building an
    Intl.DateTimeFormat costs far more than formatting with one. */
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
};

export function formatTime(iso: string, locale = "en-US"): string {
  return dateFormat(locale, TIME_OPTIONS).format(new Date(iso));
}

export function formatDayLabel(key: string, locale = "en-US"): string {
  return dateFormat(locale, { month: "short", day: "numeric" }).format(localDateOfKey(key));
}

/**
 * A week's name: "Dec 21 – 27", "Nov 30 – Dec 6". Days carry no year anywhere
 * in the app, but Intl puts one on each end of a range that crosses New Year
 * ("Dec 28, 2026 – Jan 3, 2027"), near twice what a week's name has room
 * for. That week takes the shape Intl gives a week crossing a month within
 * a year, filled with its own months and days: "Dec 28 – Jan 3".
 */
export function formatWeekRange(start: Date, end: Date, locale = "en-US"): string {
  const formatter = dateFormat(locale, { month: "short", day: "numeric" });
  if (start.getFullYear() === end.getFullYear()) return formatter.formatRange(start, end);
  // Each end's fields as a range spells them (zh-CN ranges are numeric,
  // "12/28", where a lone day reads "12月28日").
  const from = new Map<string, string>();
  const to = new Map<string, string>();
  for (const part of formatter.formatRangeToParts(start, end)) {
    if (part.source === "startRange") from.set(part.type, part.value);
    else if (part.source === "endRange") to.set(part.type, part.value);
  }
  return formatter
    .formatRangeToParts(new Date(2026, 0, 31), new Date(2026, 1, 1))
    .map((part) => (part.type === "literal" ? part.value : ((part.source === "endRange" ? to : from).get(part.type) ?? part.value)))
    .join("");
}

/** A localized weekday for a local date key, parsed part-wise to prevent UTC day drift. */
export function weekdayLabel(key: string, locale = "en-US"): string {
  return dateFormat(locale, { weekday: "short" }).format(localDateOfKey(key));
}

/** `month` is zero-based, matching `Date#getMonth()`. */
export function formatMonthYear(year: number, month: number, locale = "en-US"): string {
  return dateFormat(locale, { year: "numeric", month: "long" }).format(new Date(year, month, 1));
}

export function formatYear(year: number, locale = "en-US"): string {
  return dateFormat(locale, { year: "numeric" }).format(new Date(year, 0, 1));
}

/** Monday-based start of the week containing `date`. */
export function startOfWeek(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - offset);
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** Whole local days between two dates (a ≤ b), inclusive of both endpoints. */
export function daysBetweenInclusive(a: Date, b: Date): number {
  const start = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const end = new Date(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000)) + 1;
}
