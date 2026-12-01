import assert from "node:assert/strict";
import test from "node:test";

import { giftDateRangeIso, givingPeriodStarts } from "@/lib/giving/periods";

// The server runs in UTC. These instants are chosen so that UTC and the
// church's own calendar disagree about the day, week, month or year.

test("on the last evening of a month, This month is still that month for a US church", () => {
  // 8 PM Monday Nov 30 in New York is already Tuesday Dec 1 in UTC.
  const now = new Date("2026-12-01T01:00:00Z");
  const starts = givingPeriodStarts(now, "America/New_York");
  assert.equal(starts.month, "2026-11-01T04:00:00.000Z");
  assert.equal(starts.day, "2026-11-30T05:00:00.000Z");
  assert.equal(starts.week, "2026-11-29T05:00:00.000Z");
  assert.equal(starts.year, "2026-01-01T05:00:00.000Z");
  // A gift given that evening counts in this month, not the next.
  assert.ok(Date.parse("2026-12-01T00:30:00Z") >= Date.parse(starts.month));
});

test("a new month begins at the church's midnight, not UTC's", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  assert.equal(givingPeriodStarts(now, "America/Los_Angeles").month, "2026-12-01T08:00:00.000Z");
  assert.equal(givingPeriodStarts(now, "UTC").month, "2026-12-01T00:00:00.000Z");
  // East of UTC the church's month starts before UTC's.
  assert.equal(givingPeriodStarts(now, "Asia/Tokyo").month, "2026-11-30T15:00:00.000Z");
});

test("daylight saving is applied to each boundary on its own date", () => {
  // In April, New York is on EDT (UTC-4) but January 1 was EST (UTC-5).
  const starts = givingPeriodStarts(new Date("2026-04-15T16:00:00Z"), "America/New_York");
  assert.equal(starts.month, "2026-04-01T04:00:00.000Z");
  assert.equal(starts.year, "2026-01-01T05:00:00.000Z");
});

test("the week starts on Sunday, and can start in last year", () => {
  // Saturday Jan 2 2027, morning in Chicago.
  const starts = givingPeriodStarts(new Date("2027-01-02T15:00:00Z"), "America/Chicago");
  assert.equal(starts.week, "2026-12-27T06:00:00.000Z");
  assert.equal(starts.year, "2027-01-01T06:00:00.000Z");
});

test("a missing or unknown time zone falls back instead of throwing", () => {
  const now = new Date("2026-12-01T15:00:00Z");
  assert.equal(givingPeriodStarts(now, null).month, givingPeriodStarts(now, "America/New_York").month);
  assert.equal(givingPeriodStarts(now, "Not/AZone").month, givingPeriodStarts(now, "America/New_York").month);
});

test("picked gift dates cover whole church days, including the evening of the last day", () => {
  const range = giftDateRangeIso("2026-11-01", "2026-11-30", "America/New_York");
  assert.equal(range.dateFrom, "2026-11-01T04:00:00.000Z");
  assert.equal(range.dateTo, "2026-12-01T04:59:59.999Z");
  // 9 PM on Nov 30 in New York is inside the range.
  assert.ok(Date.parse("2026-12-01T02:00:00Z") <= Date.parse(range.dateTo!));
  assert.deepEqual(giftDateRangeIso("bad", null, "America/New_York"), { dateFrom: undefined, dateTo: undefined });
});
