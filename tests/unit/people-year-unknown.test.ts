import assert from "node:assert/strict";
import test from "node:test";

import { anniversaryItems, birthdayItems } from "@/lib/announcements/calendar-layers";
import { parseBirthdate } from "@/lib/people/import-members";
import { isYearUnknown } from "@/lib/people/year-unknown";

const today = new Date("2026-12-12T12:00:00Z");

test("a day without a year imports with the year unknown", () => {
  assert.equal(parseBirthdate("January 5", today), "1904-01-05");
  assert.equal(parseBirthdate("Sept 14th", today), "1904-09-14");
  assert.equal(parseBirthdate("14 March", today), "1904-03-14");
  assert.equal(parseBirthdate("3/14", today), "1904-03-14");
  assert.equal(parseBirthdate("February 29", today), "1904-02-29");
  assert.equal(parseBirthdate("Smarch 3", today), null);
  assert.equal(parseBirthdate("February 30", today), null);
  // Dates with a year are unchanged.
  assert.equal(parseBirthdate("March 14, 1985", today), "1985-03-14");
  assert.equal(parseBirthdate("3/14/85", today), "1985-03-14");
});

test("isYearUnknown only matches the unknown-year marker", () => {
  assert.equal(isYearUnknown("1904-06-18"), true);
  assert.equal(isYearUnknown("1985-06-18"), false);
  assert.equal(isYearUnknown(null), false);
});

test("the calendar never counts years for an anniversary whose year is unknown", () => {
  const people = [
    { id: "a", name: "Brent Piatt", date: "1904-08-30" },
    { id: "b", name: "Ruth Boaz", date: "1990-08-30" },
  ];
  const items = anniversaryItems(people, "2026-08-01", "2026-08-31");
  assert.deepEqual(
    items.map((item) => [item.title, item.detail]),
    [
      ["Brent Piatt's anniversary", null],
      ["Ruth Boaz's anniversary", "36 years"],
    ],
  );
  assert.equal(birthdayItems(people, "2026-08-01", "2026-08-31").length, 2);
});
