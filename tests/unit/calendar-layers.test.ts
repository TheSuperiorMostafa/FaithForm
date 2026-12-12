import assert from "node:assert/strict";
import test from "node:test";

import {
  CALENDAR_LAYER_KEYS,
  anniversaryItems,
  birthdayItems,
  expandYearlyDates,
  formatMinutes,
  groupScheduleDates,
  isDateKey,
  layerItemsForDay,
  layerStorageKey,
  localDayAndMinutes,
  minutesOf,
  monthGridRange,
  serializeLayers,
  serviceTimeItems,
  shownLayers,
  toggleLayer,
  type CalendarLayerKey,
  type LayerItem,
} from "../../lib/announcements/calendar-layers";

// ---------------------------------------------------------------------------
// Days and times
// ---------------------------------------------------------------------------

test("calendar days are real dates only", () => {
  assert.equal(isDateKey("2026-02-28"), true);
  assert.equal(isDateKey("2026-02-29"), false);
  assert.equal(isDateKey("2028-02-29"), true);
  assert.equal(isDateKey("2026-6-1"), false);
  assert.equal(isDateKey(null), false);
});

test("the month grid runs Sunday to Saturday around the month", () => {
  // June 2026 starts on a Monday and ends on a Tuesday.
  assert.deepEqual(monthGridRange(2026, 5), { from: "2026-05-31", to: "2026-07-04" });
  // February 2026 starts on a Sunday and ends on a Saturday: no spill.
  assert.deepEqual(monthGridRange(2026, 1), { from: "2026-02-01", to: "2026-02-28" });
  // December rolls into January.
  assert.deepEqual(monthGridRange(2026, 11), { from: "2026-11-29", to: "2027-01-02" });
});

test("times read and print the way churches write them", () => {
  assert.equal(minutesOf("19:00:00"), 1140);
  assert.equal(minutesOf("9:30"), 570);
  assert.equal(minutesOf("25:00"), null);
  assert.equal(minutesOf(null), null);
  assert.equal(formatMinutes(0), "12:00 AM");
  assert.equal(formatMinutes(570), "9:30 AM");
  assert.equal(formatMinutes(720), "12:00 PM");
  assert.equal(formatMinutes(1140), "7:00 PM");
});

test("a moment lands on the church's own day", () => {
  // 1am UTC on June 2 is still the evening of June 1 in Chicago.
  assert.deepEqual(localDayAndMinutes("2026-06-02T01:00:00Z", "America/Chicago"), { date: "2026-06-01", minutes: 1200 });
  assert.deepEqual(localDayAndMinutes("2026-06-02T01:00:00Z", null), { date: "2026-06-02", minutes: 60 });
  // An unknown zone falls back to UTC rather than failing.
  assert.deepEqual(localDayAndMinutes("2026-06-02T01:00:00Z", "Not/AZone"), { date: "2026-06-02", minutes: 60 });
  assert.equal(localDayAndMinutes("not a date", null), null);
});

// ---------------------------------------------------------------------------
// Birthdays and anniversaries recur yearly on the person's month and day
// ---------------------------------------------------------------------------

test("yearly dates recur on the month and day, counting the years", () => {
  const people = [
    { id: "a", name: "Ruth Boaz", date: "1985-06-14" },
    { id: "b", name: "Anna Lee", date: "1990-07-01" },
    { id: "c", name: "Mark Paul", date: "2001-05-20" },
  ];
  const june = monthGridRange(2026, 5);
  assert.deepEqual(expandYearlyDates(people, june.from, june.to), [
    { personId: "a", name: "Ruth Boaz", date: "2026-06-14", years: 41, yearUnknown: false },
    // The grid's first July days belong to the June view too.
    { personId: "b", name: "Anna Lee", date: "2026-07-01", years: 36, yearUnknown: false },
  ]);
});

test("a range across New Year finds both years", () => {
  const people = [
    { id: "a", name: "New Year", date: "2000-01-01" },
    { id: "b", name: "Year End", date: "1999-12-31" },
  ];
  const result = expandYearlyDates(people, "2026-12-27", "2027-01-02");
  assert.deepEqual(
    result.map((item) => [item.date, item.years]),
    [
      ["2026-12-31", 27],
      ["2027-01-01", 27],
    ],
  );
});

test("February 29 falls on February 28 outside leap years", () => {
  const people = [{ id: "a", name: "Leap Day", date: "2000-02-29" }];
  assert.deepEqual(expandYearlyDates(people, "2026-02-01", "2026-02-28").map((item) => item.date), ["2026-02-28"]);
  assert.deepEqual(expandYearlyDates(people, "2028-02-01", "2028-03-04").map((item) => item.date), ["2028-02-29"]);
});

test("nothing before the original date, and bad dates are skipped", () => {
  const people = [
    { id: "a", name: "Wed Soon", date: "2026-06-20" },
    { id: "b", name: "Bad", date: "2026-02-30" },
    { id: "c", name: "Earlier", date: "2027-06-10" },
  ];
  assert.deepEqual(
    expandYearlyDates(people, "2026-06-01", "2026-06-30").map((item) => [item.personId, item.years]),
    [["a", 0]],
  );
  assert.deepEqual(expandYearlyDates(people, "2026-06-30", "2026-06-01"), []);
});

test("birthdays and anniversaries become all-day calendar items", () => {
  const people = [{ id: "a", name: "Ruth Boaz", date: "2008-06-21" }];
  assert.deepEqual(birthdayItems(people, "2026-06-01", "2026-06-30"), [
    {
      id: "birthday:a:2026-06-21",
      layer: "birthdays",
      date: "2026-06-21",
      startMinutes: null,
      time: null,
      title: "Ruth Boaz's birthday",
      detail: null,
    },
  ]);
  const [anniversary] = anniversaryItems(people, "2026-06-01", "2026-06-30");
  assert.equal(anniversary.layer, "anniversaries");
  assert.equal(anniversary.title, "Ruth Boaz's anniversary");
  assert.equal(anniversary.detail, "18 years");
  assert.equal(anniversaryItems([{ id: "b", name: "Newly Wed", date: "2025-06-21" }], "2026-06-01", "2026-06-30")[0].detail, "1 year");
  assert.equal(anniversaryItems([{ id: "c", name: "Today", date: "2026-06-21" }], "2026-06-01", "2026-06-30")[0].detail, "Wedding day");
});

// ---------------------------------------------------------------------------
// Weekly services and group schedules
// ---------------------------------------------------------------------------

test("weekly service times land on every matching weekday", () => {
  const items = serviceTimeItems(
    [
      { id: "s1", label: "Sunday Worship", day_of_week: 0, start_time: "10:30:00" },
      { id: "s2", label: " ", day_of_week: 3, start_time: "19:00" },
      { id: "bad", label: "Broken", day_of_week: 9, start_time: "10:00" },
    ],
    "2026-05-31",
    "2026-06-13",
  );
  assert.deepEqual(
    items.map((item) => [item.date, item.title, item.time]),
    [
      ["2026-05-31", "Sunday Worship", "10:30 AM"],
      ["2026-06-07", "Sunday Worship", "10:30 AM"],
      ["2026-06-03", "Service", "7:00 PM"],
      ["2026-06-10", "Service", "7:00 PM"],
    ],
  );
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
});

test("group schedules match the database's weekly, biweekly and monthly rules", () => {
  const weekly = { frequency: "weekly" as const, day_of_week: 2, week_of_month: null, starts_on: "2026-01-01", ends_on: null };
  assert.deepEqual(groupScheduleDates(weekly, "2026-06-01", "2026-06-20"), ["2026-06-02", "2026-06-09", "2026-06-16"]);

  // Biweekly counts from the first meeting on or after starts_on (Tue Jan 6).
  const biweekly = { ...weekly, frequency: "biweekly" as const };
  assert.deepEqual(groupScheduleDates(biweekly, "2026-06-01", "2026-06-30"), ["2026-06-09", "2026-06-23"]);

  const ended = { ...weekly, ends_on: "2026-06-10" };
  assert.deepEqual(groupScheduleDates(ended, "2026-06-01", "2026-06-30"), ["2026-06-02", "2026-06-09"]);

  const notYet = { ...weekly, starts_on: "2026-06-15" };
  assert.deepEqual(groupScheduleDates(notYet, "2026-06-01", "2026-06-30"), ["2026-06-16", "2026-06-23", "2026-06-30"]);

  // Second Thursday, and the last Friday, of each month.
  const second = { frequency: "monthly" as const, day_of_week: 4, week_of_month: 2, starts_on: "2026-01-01", ends_on: null };
  assert.deepEqual(groupScheduleDates(second, "2026-05-31", "2026-07-31"), ["2026-06-11", "2026-07-09"]);
  const last = { ...second, day_of_week: 5, week_of_month: -1 };
  assert.deepEqual(groupScheduleDates(last, "2026-05-31", "2026-07-04"), ["2026-06-26"]);
  assert.deepEqual(groupScheduleDates({ ...second, week_of_month: null }, "2026-06-01", "2026-06-30"), []);
});

// ---------------------------------------------------------------------------
// Showing and hiding layers
// ---------------------------------------------------------------------------

const ALL: CalendarLayerKey[] = [...CALENDAR_LAYER_KEYS];

test("with nothing remembered, every available layer shows", () => {
  assert.deepEqual(shownLayers(null, ALL), ALL);
  assert.deepEqual(shownLayers("not json", ALL), ALL);
  assert.deepEqual(shownLayers(JSON.stringify({ hidden: "groups" }), ALL), ALL);
  // Staff without People never get birthdays, whatever was stored.
  assert.deepEqual(shownLayers(null, ["events", "services"]), ["events", "services"]);
});

test("hidden layers are remembered, and new layers start shown", () => {
  const shown = toggleLayer(ALL, "birthdays", ALL);
  assert.deepEqual(shown, ["events", "groups", "services", "anniversaries"]);
  const stored = serializeLayers(shown, ALL);
  assert.deepEqual(JSON.parse(stored), { hidden: ["birthdays"] });
  assert.deepEqual(shownLayers(stored, ALL), shown);
  // Someone who chose before Groups was turned on still sees Groups.
  const before = serializeLayers(["events"], ["events", "services"]);
  assert.deepEqual(shownLayers(before, ["events", "groups", "services"]), ["events", "groups"]);
  // Unknown keys in storage are ignored.
  assert.deepEqual(shownLayers(JSON.stringify({ hidden: ["secret", "events"] }), ["events", "services"]), ["services"]);
});

test("toggling keeps the fixed layer order and ignores layers not available", () => {
  assert.deepEqual(toggleLayer(["services"], "events", ALL), ["events", "services"]);
  assert.deepEqual(toggleLayer(["events"], "events", ALL), []);
  assert.deepEqual(toggleLayer(["events"], "birthdays", ["events", "services"]), ["events"]);
});

test("the remembered choice is per person and per church", () => {
  assert.notEqual(layerStorageKey("user-1", "church-1"), layerStorageKey("user-2", "church-1"));
  assert.notEqual(layerStorageKey("user-1", "church-1"), layerStorageKey("user-1", "church-2"));
});

test("a day lists only shown layers, all-day first, then by time", () => {
  const item = (patch: Partial<LayerItem> & Pick<LayerItem, "id" | "layer">): LayerItem => ({
    date: "2026-06-14",
    startMinutes: null,
    time: null,
    title: patch.id,
    detail: null,
    ...patch,
  });
  const items = [
    item({ id: "evening group", layer: "groups", startMinutes: 1140 }),
    item({ id: "worship", layer: "services", startMinutes: 630 }),
    item({ id: "birthday", layer: "birthdays" }),
    item({ id: "anniversary", layer: "anniversaries" }),
    item({ id: "other day", layer: "services", startMinutes: 600, date: "2026-06-15" }),
  ];
  assert.deepEqual(
    layerItemsForDay(items, "2026-06-14", ALL).map((value) => value.id),
    ["birthday", "anniversary", "worship", "evening group"],
  );
  assert.deepEqual(
    layerItemsForDay(items, "2026-06-14", ["events", "services"]).map((value) => value.id),
    ["worship"],
  );
  assert.deepEqual(layerItemsForDay(items, "2026-06-14", []), []);
});
