import assert from "node:assert/strict";
import test from "node:test";

import {
  buildWeeklyAnnouncementQueue,
  standaloneToEmailEvents,
  type StandaloneEmailRow,
} from "@/lib/announcements/weekly-email";
import type { CalendarEventPreview } from "@/lib/integrations/types";
import { getWeeklyEmailWindowInTimeZone } from "@/lib/utils/calendar";

const TZ = "America/New_York";
// Monday Dec 7, 2026, 9am in New York.
const MONDAY = new Date("2026-12-07T14:00:00Z");

function event(id: string, startAt: string): CalendarEventPreview {
  return { googleEventId: id, calendarId: "cal", title: id, location: "", startAt, endAt: null };
}

test("Monday's email covers the coming Sunday's week, keyed by the drafting Monday", () => {
  const week = getWeeklyEmailWindowInTimeZone(MONDAY, TZ);
  assert.equal(week.weekStartKey, "2026-12-07");
  assert.equal(week.announceFromISO, "2026-12-13T05:00:00.000Z");
  assert.equal(week.weekLabel.replace(/\s/g, " "), "Dec 13 – Dec 19, 2026");
});

test("on the Sunday it is read out, the email still covers that Sunday onward", () => {
  const week = getWeeklyEmailWindowInTimeZone(new Date("2026-12-13T15:00:00Z"), TZ);
  assert.equal(week.weekStartKey, "2026-12-07");
  assert.equal(week.announceFromISO, "2026-12-13T05:00:00.000Z");
});

test("events earlier in the drafting week are left out of the queue", () => {
  const queue = buildWeeklyAnnouncementQueue(
    [
      event("tue-coffee", "2026-12-08T15:00:00Z"),
      event("sat-breakfast", "2026-12-12T13:30:00Z"),
      event("sun-dinner", "2026-12-13T17:30:00Z"),
      event("tue-next", "2026-12-15T15:00:00Z"),
    ],
    {},
    MONDAY,
    TZ,
    new Set(["tue-coffee", "sun-dinner"]),
  );
  assert.deepEqual(
    queue.map((item) => item.googleEventId),
    ["sun-dinner", "tue-next"],
  );
  assert.equal(queue[0].includeInWeeklyEmail, true);
});

test("dated announcements before the Sunday are left out; undated posts still ride along", () => {
  const week = getWeeklyEmailWindowInTimeZone(MONDAY, TZ);
  const base: StandaloneEmailRow = {
    title: "",
    body: null,
    start_at: "",
    end_at: null,
    all_day: false,
    event_location: null,
    push_to_team: true,
    published_at: "2026-12-03T16:00:00Z",
    undated: false,
  };
  const events = standaloneToEmailEvents(
    [
      { ...base, title: "Wednesday", start_at: "2026-12-09T23:30:00Z" },
      { ...base, title: "Next Wednesday", start_at: "2026-12-16T23:30:00Z" },
      { ...base, title: "Office closed", start_at: "2026-12-03T00:00:00Z", undated: true },
    ],
    MONDAY,
    week.weekStartISO,
    week.announceFromISO,
  );
  assert.deepEqual(
    events.map((item) => item.title),
    ["Next Wednesday", "Office closed"],
  );
});
