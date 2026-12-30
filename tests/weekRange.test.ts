import { describe, expect, it } from "vitest";
import { addDays, dateFormat, formatWeekRange, startOfWeek } from "../src/lib/dates";

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date);
const intl = (locale: string) => dateFormat(locale, { month: "short", day: "numeric" });

describe("formatWeekRange", () => {
  it("names a week inside one year as Intl does", () => {
    for (const locale of ["en-US", "zh-CN"]) {
      expect(formatWeekRange(day(2026, 12, 21), day(2026, 12, 27), locale)).toBe(intl(locale).formatRange(day(2026, 12, 21), day(2026, 12, 27)));
      expect(formatWeekRange(day(2026, 11, 30), day(2026, 12, 6), locale)).toBe(intl(locale).formatRange(day(2026, 11, 30), day(2026, 12, 6)));
    }
    expect(formatWeekRange(day(2026, 12, 21), day(2026, 12, 27), "en-US")).toMatch(/^Dec 21\s–\s27$/);
  });

  it("leaves the years off the week that holds New Year", () => {
    // Intl's own range for it is "Dec 28, 2026 – Jan 3, 2027": the sidebar's
    // heatmap title had no room for it and lost both ends.
    expect(intl("en-US").formatRange(day(2026, 12, 28), day(2027, 1, 3))).toMatch(/2026.*2027/);
    // The shape of a week that crosses a month, separator and all.
    const crossMonth = formatWeekRange(day(2026, 11, 30), day(2026, 12, 6), "en-US");
    const separator = crossMonth.slice("Nov 30".length, -"Dec 6".length);
    expect(crossMonth).toBe(`Nov 30${separator}Dec 6`);
    expect(formatWeekRange(day(2026, 12, 28), day(2027, 1, 3), "en-US")).toBe(`Dec 28${separator}Jan 3`);
  });

  it("does the same in Chinese, in the shape its other weeks have", () => {
    const label = formatWeekRange(day(2026, 12, 28), day(2027, 1, 3), "zh-CN");
    expect(label).not.toMatch(/20\d\d/);
    expect(label.split(/\D+/).filter(Boolean)).toEqual(["12", "28", "1", "3"]);
    // Whatever stands between the numbers is what a week crossing a month has there.
    const crossMonth = formatWeekRange(day(2026, 11, 30), day(2026, 12, 6), "zh-CN");
    expect(label.replace(/\d+/g, "#")).toBe(crossMonth.replace(/\d+/g, "#"));
  });

  it("holds for every New Year, whichever weekday it falls on", () => {
    for (let year = 2020; year <= 2040; year += 1) {
      const start = startOfWeek(day(year, 1, 1));
      const end = addDays(start, 6);
      for (const locale of ["en-US", "zh-CN"]) {
        const label = formatWeekRange(start, end, locale);
        expect(label, `${locale} ${year}`).not.toMatch(/\d{4}/);
        // No longer than the longest week inside a year ("Sep 28 – Oct 4").
        expect(label.length, `${locale} ${year}: ${label}`).toBeLessThanOrEqual(15);
      }
    }
  });
});
