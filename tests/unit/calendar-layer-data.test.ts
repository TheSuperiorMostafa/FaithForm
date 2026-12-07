import "../support/stub-server-only";

import assert from "node:assert/strict";
import test from "node:test";

import {
  availableCalendarLayers,
  buildLayerItems,
  validLayerRange,
  type LayerScheduleRow,
} from "../../lib/announcements/calendar-layer-data";
import type { FeatureAccess } from "../../lib/features/access";

const access = (...allowed: string[]) => ({ allowed }) as unknown as FeatureAccess;

test("each layer follows the area it comes from", () => {
  assert.deepEqual(availableCalendarLayers(null), ["events", "services"]);
  assert.deepEqual(availableCalendarLayers(access("announcements")), ["events", "services"]);
  assert.deepEqual(availableCalendarLayers(access("announcements", "groups")), ["events", "groups", "services"]);
  assert.deepEqual(availableCalendarLayers(access("announcements", "people")), [
    "events",
    "services",
    "birthdays",
    "anniversaries",
  ]);
});

test("a range must be real days, in order, and no longer than a month grid", () => {
  assert.deepEqual(validLayerRange("2026-11-29", "2027-01-09"), { from: "2026-11-29", to: "2027-01-09" });
  assert.equal(validLayerRange("2026-12-10", "2026-12-01"), null);
  assert.equal(validLayerRange("2026-01-01", "2026-06-01"), null);
  assert.equal(validLayerRange("2026-02-30", "2026-03-10"), null);
  assert.equal(validLayerRange(null, "2026-03-10"), null);
});

test("people's dates never appear without People access, even if rows were passed", () => {
  const members = [{ id: "m1", first_name: "Ruth", last_name: "Hale", birthdate: "1960-12-10", anniversary: "1985-12-12" }];
  const without = buildLayerItems(["events", "services"], "2026-12-01", "2026-12-31", "2026-12-06", { members });
  assert.equal(without.length, 0);

  const withPeople = buildLayerItems(
    ["events", "services", "birthdays", "anniversaries"],
    "2026-12-01",
    "2026-12-31",
    "2026-12-06",
    { members },
  );
  assert.deepEqual(
    withPeople.map((item) => [item.layer, item.date, item.title, item.detail]),
    [
      ["birthdays", "2026-12-10", "Ruth Hale's birthday", null],
      ["anniversaries", "2026-12-12", "Ruth Hale's anniversary", "41 years"],
    ],
  );
});

test("group meetings: real gatherings in the church's time, then the schedule past them", () => {
  const groupNames = new Map([["g1", "Tuesday Bible Study"]]);
  const schedule: LayerScheduleRow = {
    id: "s1",
    group_id: "g1",
    frequency: "weekly",
    day_of_week: 2,
    week_of_month: null,
    starts_on: "2026-01-06",
    ends_on: null,
    start_time: "19:30:00",
    generated_through: "2026-12-22",
  };
  const items = buildLayerItems(["events", "groups", "services"], "2026-11-29", "2027-01-09", "2026-12-06", {
    groupNames,
    groupEvents: [
      {
        id: "e1",
        group_id: "g1",
        schedule_id: "s1",
        title: null,
        starts_at: "2026-12-09T00:30:00Z",
        timezone: "America/New_York",
        location_name: "Fellowship hall",
        status: "scheduled",
        generated_for: "2026-12-08",
      },
      {
        id: "e2",
        group_id: "g1",
        schedule_id: "s1",
        title: null,
        starts_at: "2026-12-16T00:30:00Z",
        timezone: "America/New_York",
        location_name: null,
        status: "cancelled",
        generated_for: "2026-12-15",
      },
      {
        id: "e3",
        group_id: "archived-group",
        schedule_id: null,
        title: "Old group",
        starts_at: "2026-12-10T00:30:00Z",
        timezone: "America/New_York",
        location_name: null,
        status: "scheduled",
        generated_for: null,
      },
    ],
    schedules: [schedule],
  });

  assert.deepEqual(
    items.map((item) => [item.id, item.date, item.time, item.title, item.detail]),
    [
      ["group-event:e1", "2026-12-08", "7:30 PM", "Tuesday Bible Study", "Fellowship hall"],
      ["group-event:e2", "2026-12-15", "7:30 PM", "Tuesday Bible Study", "Cancelled"],
      // Past the last gathering already made, and never before today.
      ["group-schedule:s1:2026-12-29", "2026-12-29", "7:30 PM", "Tuesday Bible Study", null],
      ["group-schedule:s1:2027-01-05", "2027-01-05", "7:30 PM", "Tuesday Bible Study", null],
    ],
  );

  const noGroups = buildLayerItems(["events", "services"], "2026-11-29", "2027-01-09", "2026-12-06", {
    groupNames,
    schedules: [schedule],
  });
  assert.equal(noGroups.length, 0);
});

test("a schedule with nothing made yet projects from today, not from the start of the grid", () => {
  const items = buildLayerItems(["events", "groups"], "2026-11-29", "2026-12-31", "2026-12-06", {
    groupNames: new Map([["g1", "Men's breakfast"]]),
    schedules: [
      {
        id: "s2",
        group_id: "g1",
        frequency: "monthly",
        day_of_week: 6,
        week_of_month: 1,
        starts_on: "2026-01-01",
        ends_on: null,
        start_time: "08:00",
        generated_through: null,
      },
    ],
  });
  // December's first Saturday is the 5th, before today: nothing to draw.
  assert.deepEqual(items, []);
});
