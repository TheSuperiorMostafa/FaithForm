import assert from "node:assert/strict";
import test from "node:test";

import { normalizeSmartFilter } from "../../lib/people/smart-search/filter";
import { MAX_SUGGESTIONS, monthsBefore, suggestSearches } from "../../lib/people/smart-search/suggest";

const TODAY = "2026-12-06";
const labels = (text: string) => suggestSearches(text, TODAY).map((suggestion) => suggestion.label);

test("half a word already offers birthdays, before the sentence is finished", () => {
  for (const text of ["birt", "birthday", "Birthdays", "bday"]) {
    assert.deepEqual(labels(text), [
      "Birthdays this month (December)",
      "Birthdays next month (January)",
      "Choose a month for birthdays",
    ]);
  }
  const [thisMonth, , choose] = suggestSearches("birthday", TODAY);
  assert.deepEqual(thisMonth.filter?.birthdayMonths, [12]);
  assert.equal(choose.edit, "birthdayMonths");
});

test("a month in the words becomes that month", () => {
  assert.deepEqual(labels("birthdays in june"), ["Birthdays in June"]);
  assert.deepEqual(labels("birthday sept"), ["Birthdays in September"]);
  assert.deepEqual(labels("anniversaries in may"), ["Anniversaries in May"]);
  // Words that only start like a month are not months.
  assert.equal(labels("birthday decide")[0], "Birthdays this month (December)");
});

test("phone words and numbers offer phone searches", () => {
  assert.deepEqual(labels("phone starts with 1"), ["Phone starts with 1"]);
  assert.deepEqual(labels("502"), ["Phone starts with 502", "Phone ends with 502"]);
  assert.deepEqual(labels("phone"), ["Phone starts with…", "People with no phone"]);
  assert.deepEqual(labels("no phone"), ["People with no phone"]);
  assert.deepEqual(suggestSearches("502", TODAY)[0].filter?.phone, { match: "starts", digits: "502" });
  // Ages are not phone numbers.
  assert.ok(!labels("kids under 10").some((label) => label.startsWith("Phone")));
});

test("places, zip codes, email providers and statuses", () => {
  assert.deepEqual(labels("people who live in somerset"), ["Lives in Somerset"]);
  assert.deepEqual(labels("08873"), ["Phone starts with 08873", "Phone ends with 08873", "Lives in 08873"]);
  assert.deepEqual(labels("live"), ["Lives in…"]);
  assert.deepEqual(labels("gmail"), ["Email has gmail"]);
  assert.deepEqual(labels("visitors"), ["Visitors"]);
  assert.deepEqual(labels("mem"), ["Members"]);
  assert.deepEqual(labels("haven't come in a month"), [
    "Haven't come in a month",
    "Haven't come in 3 months",
    "Came in the last month",
  ]);
});

test("groups take the name before the word group, and are not mistaken for places", () => {
  assert.deepEqual(labels("members in the youth group"), ["Members", "In the Youth group", "In a group…"]);
  assert.deepEqual(labels("choir"), ["In the Choir group", "In a group…"]);
});

test("names and short words offer nothing, so a plain lookup stays plain", () => {
  assert.deepEqual(labels("John"), []);
  assert.deepEqual(labels("Mary Smith"), []);
  assert.deepEqual(labels("a"), []);
  assert.deepEqual(labels("no"), []);
  assert.deepEqual(labels(""), []);
});

test("never more than a handful, and every filter survives the strict check unchanged", () => {
  const texts = ["birthday anniversary phone email kids adults men women members visitors", "birthday", "502", "live in bath", "choir", "never"];
  for (const text of texts) {
    const suggestions = suggestSearches(text, TODAY);
    assert.ok(suggestions.length <= MAX_SUGGESTIONS);
    for (const suggestion of suggestions) {
      if (suggestion.filter) assert.deepEqual(normalizeSmartFilter(suggestion.filter), suggestion.filter, suggestion.label);
    }
  }
});

test("months before today clamp to the end of shorter months", () => {
  assert.equal(monthsBefore("2026-12-06", 1), "2026-11-06");
  assert.equal(monthsBefore("2026-12-06", 3), "2026-09-06");
  assert.equal(monthsBefore("2026-03-31", 1), "2026-02-28");
  assert.equal(monthsBefore("2026-01-15", 1), "2025-12-15");
});

test("ordinary words don't trigger searches they only start like", () => {
  assert.deepEqual(labels("people who have birt"), [
    "Birthdays this month (December)",
    "Birthdays next month (January)",
    "Choose a month for birthdays",
  ]);
  assert.deepEqual(labels("people who havent come"), [
    "Haven't come in a month",
    "Haven't come in 3 months",
    "Came in the last month",
  ]);
});
