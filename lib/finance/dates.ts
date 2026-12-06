/**
 * Finance dates are calendar dates ("2027-03-31"), never instants. All math
 * here is on UTC-midnight values so no time zone can move a day.
 */

export type Ymd = string;

export function parseYmd(value: Ymd): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toYmd(date: Date): Ymd {
  return date.toISOString().slice(0, 10);
}

export function isYmd(value: unknown): value is Ymd {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return toYmd(parseYmd(value)) === value;
}

export function addDays(value: Ymd, days: number): Ymd {
  const date = parseYmd(value);
  date.setUTCDate(date.getUTCDate() + days);
  return toYmd(date);
}

/** Adds months from an anchor without drifting: Jan 31 + 1 → Feb 28, + 2 → Mar 31. */
export function addMonths(value: Ymd, months: number): Ymd {
  const [y, m, d] = value.split("-").map(Number);
  const targetMonthIndex = m - 1 + months;
  const year = y + Math.floor(targetMonthIndex / 12);
  const month = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toYmd(new Date(Date.UTC(year, month, Math.min(d, lastDay))));
}

export function startOfMonth(value: Ymd): Ymd {
  return `${value.slice(0, 7)}-01`;
}

export function endOfMonth(value: Ymd): Ymd {
  return addDays(addMonths(startOfMonth(value), 1), -1);
}

export function daysBetween(from: Ymd, to: Ymd): number {
  return Math.round((parseYmd(to).getTime() - parseYmd(from).getTime()) / 86_400_000);
}

/** Today in the church's time zone. */
export function todayIn(timeZone: string, now = new Date()): Ymd {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parts;
}

const MONTH_FORMAT = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const SHORT_MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const DAY_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const DAY_SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function formatMonth(value: Ymd): string {
  return MONTH_FORMAT.format(parseYmd(value));
}

export function formatShortMonth(value: Ymd): string {
  return SHORT_MONTH.format(parseYmd(value));
}

export function formatDay(value: Ymd, options: { withYear?: boolean } = {}): string {
  return (options.withYear === false ? DAY_SHORT : DAY_FORMAT).format(parseYmd(value));
}

// ---------------------------------------------------------------------------
// Fiscal years. A fiscal year is named for the year it ends in: with a July
// start, "FY 2027" runs July 2026 – June 2027. With a January start it is
// simply the calendar year.
// ---------------------------------------------------------------------------

export type DateRange = { from: Ymd; to: Ymd };

export function fiscalYearRange(fiscalYear: number, startMonth: number): DateRange {
  const startYear = startMonth === 1 ? fiscalYear : fiscalYear - 1;
  const from = `${startYear}-${String(startMonth).padStart(2, "0")}-01`;
  return { from, to: addDays(addMonths(from, 12), -1) };
}

export function fiscalYearOf(value: Ymd, startMonth: number): number {
  const [y, m] = value.split("-").map(Number);
  if (startMonth === 1) return y;
  return m >= startMonth ? y + 1 : y;
}

/** 1-based month of the fiscal year (1 = the fiscal year's first month). */
export function fiscalPeriodOf(value: Ymd, startMonth: number): number {
  const m = Number(value.slice(5, 7));
  return ((m - startMonth + 12) % 12) + 1;
}

/** The first day of fiscal period `period` (1..12). */
export function fiscalPeriodStart(fiscalYear: number, startMonth: number, period: number): Ymd {
  return addMonths(fiscalYearRange(fiscalYear, startMonth).from, period - 1);
}

export function fiscalLabel(fiscalYear: number, startMonth: number): string {
  if (startMonth === 1) return String(fiscalYear);
  return `FY ${fiscalYear}`;
}

export type PeriodPreset = "month" | "quarter" | "ytd" | "year" | "custom";

/**
 * The range a report preset covers, ending on `asOf`'s month (quarter and
 * year are fiscal). `month` is the calendar month containing asOf.
 */
export function presetRange(preset: Exclude<PeriodPreset, "custom">, asOf: Ymd, startMonth: number): DateRange {
  const fy = fiscalYearOf(asOf, startMonth);
  const year = fiscalYearRange(fy, startMonth);
  if (preset === "month") return { from: startOfMonth(asOf), to: endOfMonth(asOf) };
  if (preset === "year") return year;
  if (preset === "ytd") return { from: year.from, to: endOfMonth(asOf) };
  const period = fiscalPeriodOf(asOf, startMonth);
  const quarterStart = Math.floor((period - 1) / 3) * 3 + 1;
  const from = fiscalPeriodStart(fy, startMonth, quarterStart);
  return { from, to: addDays(addMonths(from, 3), -1) };
}

/** Each month start in [from, to]. */
export function monthsIn(range: DateRange): Ymd[] {
  const months: Ymd[] = [];
  let cursor = startOfMonth(range.from);
  while (cursor <= range.to) {
    months.push(cursor);
    cursor = addMonths(cursor, 1);
  }
  return months;
}
