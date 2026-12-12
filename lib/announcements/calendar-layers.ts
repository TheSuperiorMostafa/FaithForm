/**
 * The Events calendar's layers: the church's own events plus group meetings,
 * service times, birthdays and anniversaries, each in its own colour and each
 * one staff can show or hide.
 *
 * Pure and shared by the server loader and the calendar in the browser. Every
 * date here is a church-local calendar day, `YYYY-MM-DD`, so no time zone can
 * move a birthday to the day before.
 */

import { isYearUnknown } from "@/lib/people/year-unknown";

export const CALENDAR_LAYER_KEYS = ["events", "groups", "services", "birthdays", "anniversaries"] as const;
export type CalendarLayerKey = (typeof CALENDAR_LAYER_KEYS)[number];
/** Layers that come from FaithForm itself rather than the connected calendar. */
export type ExtraLayerKey = Exclude<CalendarLayerKey, "events">;

export type CalendarLayer = {
  key: CalendarLayerKey;
  label: string;
  /** Read by screen readers after the label: what the toggle shows. */
  description: string;
};

export const CALENDAR_LAYERS: readonly CalendarLayer[] = [
  { key: "events", label: "Events", description: "Events from your church calendar and what you have posted" },
  { key: "groups", label: "Groups", description: "Group meetings" },
  { key: "services", label: "Services", description: "Your weekly service times" },
  { key: "birthdays", label: "Birthdays", description: "Birthdays of people in People" },
  { key: "anniversaries", label: "Anniversaries", description: "Wedding anniversaries of people in People" },
];

export function isCalendarLayerKey(value: unknown): value is CalendarLayerKey {
  return typeof value === "string" && (CALENDAR_LAYER_KEYS as readonly string[]).includes(value);
}

/** One thing on one day from a FaithForm layer. Read-only on the calendar. */
export type LayerItem = {
  /** Unique within a month: the source row plus the day. */
  id: string;
  layer: ExtraLayerKey;
  /** Church-local day, `YYYY-MM-DD`. */
  date: string;
  /** Minutes after local midnight, for ordering; null for all-day items. */
  startMinutes: number | null;
  /** "7:00 PM", or null for all-day items. */
  time: string | null;
  title: string;
  /** A second line: a place, "Cancelled", "25 years". */
  detail: string | null;
};

// ---------------------------------------------------------------------------
// Calendar days
// ---------------------------------------------------------------------------

const DATE_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_KEY.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

function toKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function fromKey(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

export function addDays(key: string, days: number): string {
  const date = fromKey(key);
  date.setUTCDate(date.getUTCDate() + days);
  return toKey(date);
}

/** 0 = Sunday. */
export function weekdayOf(key: string): number {
  return fromKey(key).getUTCDay();
}

export function daysBetween(from: string, to: string): number {
  return Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86_400_000);
}

/** The local day of a `Date`, as the browser's calendar grid shows it. */
export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The days a month grid shows: from the Sunday on or before the 1st to the
 * Saturday on or after the last day, matching `getMonthWindow`.
 */
export function monthGridRange(year: number, monthIndex: number): { from: string; to: string } {
  const first = toKey(new Date(Date.UTC(year, monthIndex, 1)));
  const last = toKey(new Date(Date.UTC(year, monthIndex + 1, 0)));
  return { from: addDays(first, -weekdayOf(first)), to: addDays(last, 6 - weekdayOf(last)) };
}

/** Longest range one request may ask for: a six-week grid with room to spare. */
export const MAX_LAYER_RANGE_DAYS = 45;

// ---------------------------------------------------------------------------
// Times
// ---------------------------------------------------------------------------

/** "19:00:00" or "19:00" → minutes after midnight; null when unreadable. */
export function minutesOf(time: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

/** 1140 → "7:00 PM". */
export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const suffix = hours < 12 ? "AM" : "PM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** A moment as a church-local day and minutes, in the given IANA zone. */
export function localDayAndMinutes(iso: string, timeZone: string | null): { date: string; minutes: number } | null {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(instant);
  } catch {
    return localDayAndMinutes(iso, null);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

// ---------------------------------------------------------------------------
// Yearly dates: birthdays and anniversaries
// ---------------------------------------------------------------------------

export type YearlyPerson = {
  id: string;
  name: string;
  /** The original date, `YYYY-MM-DD`. Its year counts the years. */
  date: string;
};

export type YearlyOccurrence = {
  personId: string;
  name: string;
  /** The day it falls on in the range. */
  date: string;
  /** Whole years since the original date on that day; 0 on the day itself. */
  years: number;
  /** The church doesn't know the original year, so `years` means nothing. */
  yearUnknown: boolean;
};

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Each person's month and day, every year the range touches. February 29 falls
 * on February 28 in other years. Days before the original date (a wedding next
 * year, a typo) are left out.
 */
export function expandYearlyDates(people: readonly YearlyPerson[], from: string, to: string): YearlyOccurrence[] {
  if (!isDateKey(from) || !isDateKey(to) || to < from) return [];
  const firstYear = Number(from.slice(0, 4));
  const lastYear = Number(to.slice(0, 4));
  const result: YearlyOccurrence[] = [];
  for (const person of people) {
    if (!isDateKey(person.date)) continue;
    const originalYear = Number(person.date.slice(0, 4));
    const monthDay = person.date.slice(5);
    for (let year = firstYear; year <= lastYear; year++) {
      const day = monthDay === "02-29" && !isLeapYear(year) ? "02-28" : monthDay;
      const date = `${String(year).padStart(4, "0")}-${day}`;
      if (date < from || date > to || date < person.date) continue;
      result.push({ personId: person.id, name: person.name, date, years: year - originalYear, yearUnknown: isYearUnknown(person.date) });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

export function birthdayItems(people: readonly YearlyPerson[], from: string, to: string): LayerItem[] {
  return expandYearlyDates(people, from, to).map((occurrence) => ({
    id: `birthday:${occurrence.personId}:${occurrence.date}`,
    layer: "birthdays",
    date: occurrence.date,
    startMinutes: null,
    time: null,
    title: `${occurrence.name}'s birthday`,
    detail: null,
  }));
}

export function anniversaryItems(people: readonly YearlyPerson[], from: string, to: string): LayerItem[] {
  return expandYearlyDates(people, from, to).map((occurrence) => ({
    id: `anniversary:${occurrence.personId}:${occurrence.date}`,
    layer: "anniversaries",
    date: occurrence.date,
    startMinutes: null,
    time: null,
    title: `${occurrence.name}'s anniversary`,
    detail:
      occurrence.yearUnknown
        ? null
        : occurrence.years === 0
          ? "Wedding day"
          : `${occurrence.years} year${occurrence.years === 1 ? "" : "s"}`,
  }));
}

// ---------------------------------------------------------------------------
// Weekly service times
// ---------------------------------------------------------------------------

export type WeeklyServiceTime = {
  id: string;
  label: string;
  /** 0 = Sunday. */
  day_of_week: number;
  start_time: string;
};

export function serviceTimeItems(times: readonly WeeklyServiceTime[], from: string, to: string): LayerItem[] {
  if (!isDateKey(from) || !isDateKey(to) || to < from) return [];
  const result: LayerItem[] = [];
  for (const time of times) {
    if (!Number.isInteger(time.day_of_week) || time.day_of_week < 0 || time.day_of_week > 6) continue;
    const minutes = minutesOf(time.start_time);
    let day = addDays(from, (time.day_of_week - weekdayOf(from) + 7) % 7);
    for (; day <= to; day = addDays(day, 7)) {
      result.push({
        id: `service:${time.id}:${day}`,
        layer: "services",
        date: day,
        startMinutes: minutes,
        time: minutes === null ? null : formatMinutes(minutes),
        title: time.label.trim() || "Service",
        detail: null,
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Group meeting schedules, beyond the gatherings already generated
// ---------------------------------------------------------------------------

export type GroupScheduleRule = {
  frequency: "weekly" | "biweekly" | "monthly";
  /** 0 = Sunday. */
  day_of_week: number;
  /** 1–4 for the nth weekday, -1 for the last; monthly only. */
  week_of_month: number | null;
  starts_on: string;
  ends_on: string | null;
};

/**
 * The days a group meets between `from` and `to`, inclusive. Mirrors the
 * database's `group_schedule_dates`, which generates real gatherings a few
 * weeks ahead; the calendar uses this only past that horizon.
 */
export function groupScheduleDates(rule: GroupScheduleRule, from: string, to: string): string[] {
  if (!isDateKey(from) || !isDateKey(to) || !isDateKey(rule.starts_on) || to < from) return [];
  if (rule.day_of_week < 0 || rule.day_of_week > 6) return [];
  const ends = rule.ends_on && isDateKey(rule.ends_on) ? rule.ends_on : null;
  const dates: string[] = [];
  const first = addDays(rule.starts_on, (rule.day_of_week - weekdayOf(rule.starts_on) + 7) % 7);

  if (rule.frequency === "weekly" || rule.frequency === "biweekly") {
    const period = rule.frequency === "weekly" ? 7 : 14;
    let day = first;
    if (day < from) day = addDays(day, Math.ceil(daysBetween(day, from) / period) * period);
    for (; day <= to && (!ends || day <= ends); day = addDays(day, period)) dates.push(day);
    return dates;
  }

  const week = rule.week_of_month;
  if (week === null || !(week === -1 || (week >= 1 && week <= 4))) return [];
  const start = from > rule.starts_on ? from : rule.starts_on;
  let year = Number(start.slice(0, 4));
  let month = Number(start.slice(5, 7)) - 1;
  for (;;) {
    const monthStart = toKey(new Date(Date.UTC(year, month, 1)));
    if (monthStart > to) break;
    let candidate: string;
    if (week === -1) {
      const monthEnd = toKey(new Date(Date.UTC(year, month + 1, 0)));
      candidate = addDays(monthEnd, -((weekdayOf(monthEnd) - rule.day_of_week + 7) % 7));
    } else {
      candidate = addDays(monthStart, ((rule.day_of_week - weekdayOf(monthStart) + 7) % 7) + (week - 1) * 7);
    }
    if (candidate >= start && candidate <= to && (!ends || candidate <= ends) && candidate.slice(5, 7) === monthStart.slice(5, 7)) {
      dates.push(candidate);
    }
    month += 1;
    if (month === 12) {
      month = 0;
      year += 1;
    }
  }
  return dates;
}

// ---------------------------------------------------------------------------
// Showing and hiding layers
// ---------------------------------------------------------------------------

export const CALENDAR_LAYER_STORAGE_PREFIX = "faithform:calendar-layers:";

/** Remembered per person and church, so a shared computer keeps each person's choice. */
export function layerStorageKey(userId: string, churchId: string): string {
  return `${CALENDAR_LAYER_STORAGE_PREFIX}${churchId}:${userId}`;
}

/**
 * The layers to show, from what was remembered. Nothing remembered (or
 * something unreadable) shows every layer this person can see. A layer they
 * can see but never chose either way, because it is new, starts shown.
 */
export function shownLayers(
  stored: string | null,
  available: readonly CalendarLayerKey[],
): CalendarLayerKey[] {
  let hidden: unknown = null;
  try {
    hidden = stored ? (JSON.parse(stored) as { hidden?: unknown }).hidden : null;
  } catch {
    hidden = null;
  }
  const hiddenKeys = new Set(Array.isArray(hidden) ? hidden.filter(isCalendarLayerKey) : []);
  return available.filter((key) => !hiddenKeys.has(key));
}

/** What to remember: the hidden layers, so new layers default to shown. */
export function serializeLayers(shown: readonly CalendarLayerKey[], available: readonly CalendarLayerKey[]): string {
  return JSON.stringify({ hidden: available.filter((key) => !shown.includes(key)) });
}

export function toggleLayer(
  shown: readonly CalendarLayerKey[],
  key: CalendarLayerKey,
  available: readonly CalendarLayerKey[],
): CalendarLayerKey[] {
  if (!available.includes(key)) return [...shown];
  const next = shown.includes(key) ? shown.filter((value) => value !== key) : [...shown, key];
  return available.filter((value) => next.includes(value));
}

/** One day's layer items that are switched on, timed ones in order, all-day ones first. */
export function layerItemsForDay(
  items: readonly LayerItem[],
  date: string,
  shown: readonly CalendarLayerKey[],
): LayerItem[] {
  const order = (layer: CalendarLayerKey) => CALENDAR_LAYER_KEYS.indexOf(layer);
  return items
    .filter((item) => item.date === date && shown.includes(item.layer))
    .sort((a, b) => {
      const allDayA = a.startMinutes === null;
      const allDayB = b.startMinutes === null;
      if (allDayA !== allDayB) return allDayA ? -1 : 1;
      return (
        (a.startMinutes ?? 0) - (b.startMinutes ?? 0) ||
        order(a.layer) - order(b.layer) ||
        a.title.localeCompare(b.title)
      );
    });
}
