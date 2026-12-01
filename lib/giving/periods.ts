/**
 * The date ranges Giving talks about: this week, this month, this year.
 *
 * A church week starts on Sunday, so "This week" always includes the most
 * recent Sunday's offering. Dates are the calendar dates a person picks
 * (`YYYY-MM-DD`), which is also what the gifts page puts in its URL.
 */

import { shiftYmd, toYMD, zonedDateTimeToUtcMs } from "@/lib/utils/dates";

export function startOfWeek(now: Date = new Date()): Date {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}

export function startOfMonth(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1);
}

export function startOfYear(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), 0, 1);
}

/** `YYYY-MM-DD` in local time (not UTC, which would shift the day). */
export function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export type RangePreset = "week" | "month" | "year";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
];

export function rangeForPreset(
  preset: RangePreset,
  now: Date = new Date(),
): { dateFrom: string; dateTo: string } {
  const from =
    preset === "week" ? startOfWeek(now) : preset === "month" ? startOfMonth(now) : startOfYear(now);
  return { dateFrom: toDateInput(from), dateTo: toDateInput(now) };
}

/**
 * Which chip is lit for the dates in the URL: a preset when the dates match
 * one exactly, "custom" for any other dates, and null for no dates at all.
 */
export function detectRangePreset(
  dateFrom: string | null | undefined,
  dateTo: string | null | undefined,
  now: Date = new Date(),
): RangePreset | "custom" | null {
  if (!dateFrom && !dateTo) return null;
  for (const { value } of RANGE_PRESETS) {
    const range = rangeForPreset(value, now);
    if (range.dateFrom === dateFrom && range.dateTo === dateTo) return value;
  }
  return "custom";
}

// ---------------------------------------------------------------------------
// Church-time boundaries (server side)
// ---------------------------------------------------------------------------
//
// The totals are worked out on the server, which runs in UTC. Midnight UTC is
// 7 PM the evening before in New York, so a month counted from the server's
// own midnight turned over hours early: on the last evening of a month "This
// month" dropped to $0, and gifts given that evening were counted in the next
// month. Every boundary below is midnight in the church's own time zone.

const FALLBACK_TIME_ZONE = "America/New_York";

function safeTimeZone(timeZone: string | null | undefined): string {
  const zone = timeZone?.trim() || FALLBACK_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

/** Midnight at the start of a `YYYY-MM-DD` day in the church's time zone, as an ISO instant. */
export function churchMidnightIso(ymd: string, timeZone: string | null | undefined): string {
  return new Date(zonedDateTimeToUtcMs(ymd, "00:00", safeTimeZone(timeZone))).toISOString();
}

export type GivingPeriodStarts = { day: string; week: string; month: string; year: string };

/**
 * When today, this week (from Sunday), this month and this year began for the
 * church, as ISO instants to compare gift times against.
 */
export function givingPeriodStarts(
  now: Date,
  timeZone: string | null | undefined,
): GivingPeriodStarts {
  const zone = safeTimeZone(timeZone);
  const today = toYMD(now, zone);
  const [year, month] = today.split("-");
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  return {
    day: churchMidnightIso(today, zone),
    week: churchMidnightIso(shiftYmd(today, -weekday), zone),
    month: churchMidnightIso(`${year}-${month}-01`, zone),
    year: churchMidnightIso(`${year}-01-01`, zone),
  };
}

const DATE_INPUT = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The gifts page's picked dates as the instants to search between (both
 * inclusive): midnight starting the first day to the last millisecond of the
 * last day, in the church's time zone. Anything that isn't a `YYYY-MM-DD`
 * date is left out.
 */
export function giftDateRangeIso(
  dateFrom: string | null | undefined,
  dateTo: string | null | undefined,
  timeZone: string | null | undefined,
): { dateFrom?: string; dateTo?: string } {
  return {
    dateFrom: dateFrom && DATE_INPUT.test(dateFrom) ? churchMidnightIso(dateFrom, timeZone) : undefined,
    dateTo:
      dateTo && DATE_INPUT.test(dateTo)
        ? new Date(Date.parse(churchMidnightIso(shiftYmd(dateTo, 1), timeZone)) - 1).toISOString()
        : undefined,
  };
}
