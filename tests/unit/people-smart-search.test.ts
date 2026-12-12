import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { UserFacingError } from "../../lib/errors/user-error";
import {
  EMPTY_SMART_FILTER,
  cleanTerm,
  describeSmartFilter,
  isEmptySmartFilter,
  shouldAskQuestion,
  normalizeSmartFilter,
  smartSearchModelSchema,
  withoutChip,
  type PeopleSmartFilter,
} from "../../lib/people/smart-search/filter";
import {
  addressHasPlace,
  applySmartFilter,
  birthdateRange,
  matchesSmartFilter,
  phoneMatches,
  searchPeople,
  yearsBefore,
  type FilterableQuery,
  type SmartSearchRow,
} from "../../lib/people/smart-search/query";

const CHURCH = "11111111-1111-4111-8111-111111111111";
const TODAY = "2026-12-06";

function filterOf(patch: Partial<PeopleSmartFilter>): PeopleSmartFilter {
  return { ...EMPTY_SMART_FILTER, ...patch };
}

// ---------------------------------------------------------------------------
// The question → filter schema
// ---------------------------------------------------------------------------

const modelAnswer = {
  understood: true,
  partlyUnsupported: false,
  name: null,
  birthdayMonths: [6],
  anniversaryMonths: [],
  nameStartsWith: null,
  phoneMatch: null,
  phoneDigits: null,
  emailContains: null,
  has: [],
  ageMin: null,
  ageMax: null,
  places: ["Somerset"],
  statuses: ["member"],
  gender: null,
  active: null,
  attendedSince: null,
  notAttendedSince: "2026-09-01",
  neverAttended: false,
  groups: [],
  missing: [],
};

test("the model schema accepts a full answer and rejects values outside its lists", () => {
  assert.equal(smartSearchModelSchema.safeParse(modelAnswer).success, true);
  assert.equal(smartSearchModelSchema.safeParse({ ...modelAnswer, statuses: ["admin"] }).success, false);
  assert.equal(smartSearchModelSchema.safeParse({ ...modelAnswer, missing: ["notes"] }).success, false);
  const withoutPlaces: Partial<typeof modelAnswer> = { ...modelAnswer };
  delete withoutPlaces.places;
  assert.equal(smartSearchModelSchema.safeParse(withoutPlaces).success, false);
});

test("a model answer normalizes into the filter staff see", () => {
  const filter = normalizeSmartFilter(smartSearchModelSchema.parse(modelAnswer));
  assert.deepEqual(filter, filterOf({ birthdayMonths: [6], places: ["Somerset"], statuses: ["member"], notAttendedSince: "2026-09-01" }));
  assert.deepEqual(
    describeSmartFilter(filter).map((chip) => chip.label),
    ["Birthday: June", "Lives in: Somerset", "Status: Member", "Not since Sep 1, 2026"],
  );
});

test("normalizing drops what is out of range instead of guessing", () => {
  const filter = normalizeSmartFilter({
    birthdayMonths: [13, 0, 6, 6, 1.5, "7", 2],
    ageMin: 30,
    ageMax: 10,
    statuses: ["member", "owner", "visitor"],
    gender: "other",
    active: "yes",
    attendedSince: "2026-02-30",
    notAttendedSince: "September",
    missing: ["phone", "notes", "phone"],
  });
  assert.deepEqual(filter.birthdayMonths, [2, 6]);
  assert.equal(filter.ageMin, 10);
  assert.equal(filter.ageMax, 30);
  assert.deepEqual(filter.statuses, ["member", "visitor"]);
  assert.equal(filter.gender, null);
  assert.equal(filter.active, null);
  assert.equal(filter.attendedSince, null);
  assert.equal(filter.notAttendedSince, null);
  assert.deepEqual(filter.missing, ["phone"]);
  assert.equal(normalizeSmartFilter({ ageMin: -4, ageMax: 400 }).ageMin, null);
  assert.equal(normalizeSmartFilter({ ageMin: -4, ageMax: 400 }).ageMax, null);
});

test("never attended overrides attendance dates", () => {
  const filter = normalizeSmartFilter({ neverAttended: true, attendedSince: "2026-01-01", notAttendedSince: "2026-09-01" });
  assert.equal(filter.neverAttended, true);
  assert.equal(filter.attendedSince, null);
  assert.equal(filter.notAttendedSince, null);
});

test("terms lose anything that could be query syntax", () => {
  assert.equal(cleanTerm('Somerset"),id.neq.(x'), "Somerset id.neq. x");
  assert.equal(cleanTerm("100%_*\\"), "100");
  assert.equal(cleanTerm("  St. John's  "), "St. John's");
  assert.equal(cleanTerm("((,,))"), null);
  assert.equal(cleanTerm(42), null);
  const filter = normalizeSmartFilter({ places: ["Bath", "bath", "", "a,b", 7, "x".repeat(200), "c", "d", "e"], name: "Mary Ann Lee Smith" });
  assert.deepEqual(filter.places, ["Bath", "a b", "x".repeat(60), "c", "d"]);
  assert.equal(filter.name, "Mary Ann Lee");
});

test("garbage and empty answers are an empty filter", () => {
  for (const input of [null, undefined, "drop table", 5, [], {}]) {
    assert.equal(isEmptySmartFilter(normalizeSmartFilter(input)), true);
  }
});

test("chips describe ages, groups and missing details and can be removed one at a time", () => {
  const filter = filterOf({ ageMax: 9, groups: ["Youth", "Choir"], missing: ["email", "birthdate"], gender: "female" });
  assert.deepEqual(
    describeSmartFilter(filter).map((chip) => chip.label),
    ["Age: 9 or younger", "Women and girls", "Group: Youth or Choir", "No email or No birthday"],
  );
  assert.equal(describeSmartFilter(filterOf({ ageMin: 13, ageMax: 19 }))[0].label, "Age: 13 to 19");
  assert.equal(describeSmartFilter(filterOf({ ageMin: 66 }))[0].label, "Age: 66 or older");
  const withoutAge = withoutChip(filter, "age");
  assert.equal(withoutAge.ageMax, null);
  assert.deepEqual(withoutChip(filter, "groups").groups, []);
  assert.equal(withoutChip(filter, "gender").gender, null);
  assert.deepEqual(withoutAge.groups, ["Youth", "Choir"]);
});

// ---------------------------------------------------------------------------
// The query builder
// ---------------------------------------------------------------------------

type Call = [string, ...unknown[]];

class RecordingQuery implements FilterableQuery<RecordingQuery> {
  calls: Call[] = [];
  private add(call: Call) {
    this.calls.push(call);
    return this;
  }
  eq(column: string, value: unknown) { return this.add(["eq", column, value]); }
  neq(column: string, value: unknown) { return this.add(["neq", column, value]); }
  in(column: string, values: readonly unknown[]) { return this.add(["in", column, values]); }
  is(column: string, value: null | boolean) { return this.add(["is", column, value]); }
  not(column: string, operator: string, value: unknown) { return this.add(["not", column, operator, value]); }
  or(filters: string) { return this.add(["or", filters]); }
  gt(column: string, value: unknown) { return this.add(["gt", column, value]); }
  lte(column: string, value: unknown) { return this.add(["lte", column, value]); }
}

test("every query is scoped to the church before anything else", () => {
  const query = applySmartFilter(new RecordingQuery(), CHURCH, filterOf({ places: ["Somerset"] }), TODAY);
  assert.deepEqual(query.calls[0], ["eq", "church_id", CHURCH]);
  assert.equal(query.calls.filter((call) => call[1] === "church_id").length, 1);
  assert.throws(() => applySmartFilter(new RecordingQuery(), "", filterOf({}), TODAY));
});

test("the builder turns each part of the filter into its database condition", () => {
  const query = applySmartFilter(
    new RecordingQuery(),
    CHURCH,
    filterOf({
      name: "Mary Lee",
      places: ["Somerset", "St. Louis"],
      statuses: ["member", "regular_attender"],
      gender: "male",
      active: "active",
      ageMin: 10,
      ageMax: 17,
      missing: ["phone", "birthdate"],
    }),
    TODAY,
  );
  assert.deepEqual(query.calls, [
    ["eq", "church_id", CHURCH],
    ["eq", "is_active", true],
    ["in", "membership_status", ["member", "regular_attender"]],
    ["eq", "gender", "male"],
    ["or", 'first_name.ilike."%Mary%",last_name.ilike."%Mary%"'],
    ["or", 'first_name.ilike."%Lee%",last_name.ilike."%Lee%"'],
    ["or", 'address.ilike."%Somerset%",address.ilike."%St. Louis%"'],
    ["not", "birthdate", "is", null],
    ["lte", "birthdate", "2016-12-06"],
    ["gt", "birthdate", "2008-12-06"],
    // Birthdays without a known year never count toward an age.
    ["gt", "birthdate", "1904-12-31"],
    ["or", 'phone.is.null,phone.eq.""'],
    ["is", "birthdate", null],
  ]);
});

test("an Unknown status also finds people with no status recorded", () => {
  const query = applySmartFilter(new RecordingQuery(), CHURCH, filterOf({ statuses: ["visitor", "unknown"] }), TODAY);
  assert.deepEqual(query.calls[1], ["or", "membership_status.in.(visitor,unknown),membership_status.is.null"]);
});

test("a birthday month needs a birthday but sets no age range", () => {
  const query = applySmartFilter(new RecordingQuery(), CHURCH, filterOf({ birthdayMonths: [6] }), TODAY);
  assert.deepEqual(query.calls.slice(1), [["not", "birthdate", "is", null]]);
});

test("ages are worked out from today's date, inclusive at both ends", () => {
  // Under 10: born after 2016-12-06. Someone born that day is 10 today.
  assert.deepEqual(birthdateRange(TODAY, null, 9), { onOrBefore: null, after: "2016-12-06" });
  // 65 and older: born on or before 1961-12-06.
  assert.deepEqual(birthdateRange(TODAY, 65, null), { onOrBefore: "1961-12-06", after: null });
  assert.equal(yearsBefore("2028-02-29", 1), "2027-02-28");
  assert.equal(yearsBefore("2028-02-29", 4), "2024-02-29");
});

// ---------------------------------------------------------------------------
// Checks after the read
// ---------------------------------------------------------------------------

function row(patch: Partial<SmartSearchRow>): SmartSearchRow {
  return {
    id: "m1",
    first_name: "Ruth",
    last_name: "Moab",
    phone: null,
    email: null,
    address: null,
    birthdate: null,
    membership_status: "member",
    gender: null,
    is_active: true,
    ...patch,
  };
}

test("birthday months match on the month of the stored birthday", () => {
  const june = filterOf({ birthdayMonths: [6, 7] });
  assert.equal(matchesSmartFilter(row({ birthdate: "1980-06-30" }), june), true);
  assert.equal(matchesSmartFilter(row({ birthdate: "1980-07-01" }), june), true);
  assert.equal(matchesSmartFilter(row({ birthdate: "1980-08-01" }), june), false);
  assert.equal(matchesSmartFilter(row({ birthdate: null }), june), false);
});

test("anniversary months match on the month of the stored anniversary", () => {
  const june = filterOf({ anniversaryMonths: [6] });
  assert.equal(matchesSmartFilter(row({ anniversary: "2008-06-21" }), june), true);
  assert.equal(matchesSmartFilter(row({ anniversary: "2008-07-01", birthdate: "1980-06-01" }), june), false);
  assert.equal(matchesSmartFilter(row({ anniversary: null }), june), false);
  assert.deepEqual(
    describeSmartFilter(filterOf({ anniversaryMonths: [6, 12] })).map((chip) => chip.label),
    ["Anniversary: June or December"],
  );
  assert.deepEqual(normalizeSmartFilter({ anniversaryMonths: [12, 6, 13, "6"] }).anniversaryMonths, [6, 12]);
  assert.deepEqual(withoutChip(filterOf({ anniversaryMonths: [6] }), "anniversaryMonths").anniversaryMonths, []);
});

test("an anniversary month needs an anniversary in the database read", () => {
  const query = applySmartFilter(new RecordingQuery(), CHURCH, filterOf({ anniversaryMonths: [6] }), TODAY);
  assert.deepEqual(query.calls.slice(1), [["not", "anniversary", "is", null]]);
});

test("places match whole words of the address", () => {
  assert.equal(addressHasPlace("12 Main St, Somerset, NJ 08873, USA", "somerset"), true);
  assert.equal(addressHasPlace("12 Main St, Somerset, NJ 08873, USA", "NJ"), true);
  assert.equal(addressHasPlace("12 Main St, Somerset, NJ 08873-1234", "08873"), true);
  assert.equal(addressHasPlace("4 Bathurst Rd, Leeds", "Bath"), false);
  assert.equal(addressHasPlace("1 Park Ave, St. Louis, MO", "St. Louis"), true);
  assert.equal(addressHasPlace(null, "Bath"), false);
  const filter = filterOf({ places: ["Bath", "Leeds"] });
  assert.equal(matchesSmartFilter(row({ address: "4 Bathurst Rd, Leeds" }), filter), true);
  assert.equal(matchesSmartFilter(row({ address: "4 Bathurst Rd, York" }), filter), false);
});

test("attendance: since, not since (only people who came before), and never", () => {
  const lastAttended = new Map<string, string | null>([
    ["lapsed", "2026-08-30"],
    ["recent", "2026-11-29"],
  ]);
  const notSince = filterOf({ notAttendedSince: "2026-09-01" });
  assert.equal(matchesSmartFilter(row({ id: "lapsed" }), notSince, { lastAttended }), true);
  assert.equal(matchesSmartFilter(row({ id: "recent" }), notSince, { lastAttended }), false);
  assert.equal(matchesSmartFilter(row({ id: "never" }), notSince, { lastAttended }), false);

  const since = filterOf({ attendedSince: "2026-11-29" });
  assert.equal(matchesSmartFilter(row({ id: "recent" }), since, { lastAttended }), true);
  assert.equal(matchesSmartFilter(row({ id: "lapsed" }), since, { lastAttended }), false);

  const never = filterOf({ neverAttended: true });
  assert.equal(matchesSmartFilter(row({ id: "never" }), never, { lastAttended }), true);
  assert.equal(matchesSmartFilter(row({ id: "recent" }), never, { lastAttended }), false);
});

test("groups match only people in the resolved groups", () => {
  const filter = filterOf({ groups: ["Youth"] });
  assert.equal(matchesSmartFilter(row({ id: "a" }), filter, { groupMemberIds: new Set(["a"]) }), true);
  assert.equal(matchesSmartFilter(row({ id: "b" }), filter, { groupMemberIds: new Set(["a"]) }), false);
  assert.equal(matchesSmartFilter(row({ id: "a" }), filter, {}), false);
});

// ---------------------------------------------------------------------------
// The whole search, against a fake Supabase client
// ---------------------------------------------------------------------------

type TableData = Record<string, unknown[]>;

function fakeSupabase(tables: TableData) {
  const reads: { table: string; calls: Call[] }[] = [];
  const client = {
    from(table: string) {
      const read = { table, calls: [] as Call[] };
      reads.push(read);
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "in", "is", "not", "or", "gt", "lte", "order", "limit"]) {
        chain[method] = (...args: unknown[]) => {
          read.calls.push([method, ...args]);
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => unknown) => resolve({ data: tables[table] ?? [], error: null });
      return chain;
    },
  };
  return { client: client as unknown as SupabaseClient, reads };
}

const people: SmartSearchRow[] = [
  row({ id: "a", first_name: "Anna", birthdate: "1990-06-02", address: "1 Elm St, Somerset, NJ" }),
  row({ id: "b", first_name: "Ben", birthdate: "1985-06-20", address: "2 Oak St, Somerset, NJ" }),
  row({ id: "c", first_name: "Cara", birthdate: "1970-01-15", address: "3 Ash St, Somerset, NJ" }),
];

test("searchPeople combines the read, attendance and groups, all within the church", async () => {
  const { client, reads } = fakeSupabase({
    members: people,
    groups: [{ id: "g1", name: "Youth Group" }],
    group_memberships: [{ member_id: "a" }, { member_id: "b" }, { member_id: "c" }],
  });
  const presence = new Map([
    ["a", { days: 4, last: "2026-08-01" }],
    ["b", { days: 9, last: "2026-11-29" }],
  ]);
  const result = await searchPeople(
    client,
    { churchId: CHURCH, filter: filterOf({ birthdayMonths: [6], groups: ["youth"], notAttendedSince: "2026-09-01" }), today: TODAY },
    { loadPresence: async (_db, churchId) => (churchId === CHURCH ? presence : null), canReadGroups: true },
  );
  assert.deepEqual(result, { memberIds: ["a"], unknownGroups: [] });

  assert.deepEqual(reads.map((read) => read.table).sort(), ["group_memberships", "groups", "members"]);
  for (const read of reads) {
    const scoped = read.calls.filter((call) => call[0] === "eq" && call[1] === "church_id");
    assert.deepEqual(scoped, [["eq", "church_id", CHURCH]], `${read.table} is scoped to the church`);
  }
  const memberships = reads.find((read) => read.table === "group_memberships")!;
  assert.ok(memberships.calls.some((call) => call[0] === "in" && call[1] === "group_id"));
  assert.ok(memberships.calls.some((call) => call[0] === "eq" && call[1] === "status" && call[2] === "active"));
});

test("searchPeople names groups that do not exist", async () => {
  const { client } = fakeSupabase({ members: people, groups: [], group_memberships: [] });
  const result = await searchPeople(
    client,
    { churchId: CHURCH, filter: filterOf({ groups: ["Choir"] }), today: TODAY },
    { canReadGroups: true },
  );
  assert.deepEqual(result, { memberIds: [], unknownGroups: ["Choir"] });
});

test("searchPeople refuses rather than guesses when attendance or groups can't be read", async () => {
  const { client } = fakeSupabase({ members: people });
  await assert.rejects(
    searchPeople(
      client,
      { churchId: CHURCH, filter: filterOf({ notAttendedSince: "2026-09-01" }), today: TODAY },
      { loadPresence: async () => null },
    ),
    UserFacingError,
  );
  await assert.rejects(
    searchPeople(client, { churchId: CHURCH, filter: filterOf({ groups: ["Youth"] }), today: TODAY }, { canReadGroups: false }),
    UserFacingError,
  );
});

test("searchPeople reads no attendance or groups when the filter doesn't need them", async () => {
  const { client, reads } = fakeSupabase({ members: people });
  let presenceLoads = 0;
  const result = await searchPeople(
    client,
    { churchId: CHURCH, filter: filterOf({ places: ["Somerset"] }), today: TODAY },
    { loadPresence: async () => { presenceLoads += 1; return new Map(); } },
  );
  assert.deepEqual(result.memberIds, ["a", "b", "c"]);
  assert.equal(presenceLoads, 0);
  assert.deepEqual(reads.map((read) => read.table), ["members"]);
});

// ---------------------------------------------------------------------------
// Phone, email, names and given details
// ---------------------------------------------------------------------------

test("a phone question becomes digits and how they must match", () => {
  const answer = smartSearchModelSchema.parse({ ...modelAnswer, birthdayMonths: [], places: [], statuses: [], notAttendedSince: null, phoneMatch: "starts", phoneDigits: "1" });
  const filter = normalizeSmartFilter(answer);
  assert.deepEqual(filter.phone, { match: "starts", digits: "1" });
  assert.deepEqual(describeSmartFilter(filter).map((chip) => chip.label), ["Phone starts with 1"]);
  assert.deepEqual(normalizeSmartFilter({ phoneDigits: "(502) 555-" }).phone, { match: "contains", digits: "502555" });
  assert.equal(normalizeSmartFilter({ phoneMatch: "starts", phoneDigits: "abc" }).phone, null);
  assert.equal(normalizeSmartFilter({ phoneMatch: "regex", phoneDigits: "5" }).phone?.match, "contains");
  assert.equal(withoutChip(filter, "phone").phone, null);
});

test("phone digits match the number as stored and as People shows it", () => {
  assert.equal(phoneMatches("+15025551234", { match: "starts", digits: "1" }), true);
  assert.equal(phoneMatches("+15025551234", { match: "starts", digits: "502" }), true);
  assert.equal(phoneMatches("+15025551234", { match: "starts", digits: "1502" }), true);
  assert.equal(phoneMatches("+15025551234", { match: "starts", digits: "555" }), false);
  assert.equal(phoneMatches("+15025551234", { match: "ends", digits: "1234" }), true);
  assert.equal(phoneMatches("+15025551234", { match: "contains", digits: "5551" }), true);
  assert.equal(phoneMatches("+441632960123", { match: "starts", digits: "44" }), true);
  assert.equal(phoneMatches(null, { match: "contains", digits: "1" }), false);
  assert.equal(phoneMatches("  ", { match: "contains", digits: "1" }), false);
  const filter = filterOf({ phone: { match: "starts", digits: "1" } });
  assert.equal(matchesSmartFilter(row({ phone: "+15025551234" }), filter), true);
  assert.equal(matchesSmartFilter(row({ phone: null }), filter), false);
});

test("name starts, email and given details become database conditions", () => {
  const query = applySmartFilter(
    new RecordingQuery(),
    CHURCH,
    filterOf({ nameStartsWith: "Mc", emailContains: "gmail.com", has: ["email", "birthdate"], phone: { match: "starts", digits: "502" } }),
    TODAY,
  );
  assert.deepEqual(query.calls, [
    ["eq", "church_id", CHURCH],
    ["not", "email", "is", null],
    ["neq", "email", ""],
    ["not", "birthdate", "is", null],
    ["or", 'first_name.ilike."Mc%",last_name.ilike."Mc%"'],
    ["or", 'email.ilike."%gmail.com%"'],
    ["not", "phone", "is", null],
  ]);
});

test("email, name start and given details are cleaned, and a detail can't be both given and missing", () => {
  const filter = normalizeSmartFilter({
    emailContains: " Gmail.COM, ",
    nameStartsWith: "Mc Donald",
    has: ["email", "phone", "notes"],
    missing: ["phone", "address"],
  });
  assert.equal(filter.emailContains, "gmail.com");
  assert.equal(filter.nameStartsWith, "Mc");
  assert.deepEqual(filter.has, ["email"]);
  assert.deepEqual(filter.missing, ["address"]);
  assert.deepEqual(
    describeSmartFilter(filter).map((chip) => chip.label),
    ["Name starts with Mc", "Email has gmail.com", "No address", "Has email"],
  );
});

test("one search box: plain lookups stay instant, anything else is searched", () => {
  assert.equal(shouldAskQuestion("John", 3), false);
  assert.equal(shouldAskQuestion("502", 2), false);
  assert.equal(shouldAskQuestion("Somerset", 0), true);
  assert.equal(shouldAskQuestion("birthdays in June", 0), true);
  assert.equal(shouldAskQuestion("John Smith", 1), true);
  assert.equal(shouldAskQuestion("phone starts with 1", 4), true);
  assert.equal(shouldAskQuestion("J", 0), false);
  assert.equal(shouldAskQuestion("   ", 0), false);
  assert.equal(shouldAskQuestion("x ".repeat(150), 0), false);
});

test("a phone filter edited on the page survives the strict check", () => {
  const edited = filterOf({ phone: { match: "ends", digits: "1234" } });
  assert.deepEqual(normalizeSmartFilter(edited).phone, { match: "ends", digits: "1234" });
  assert.deepEqual(normalizeSmartFilter(JSON.parse(JSON.stringify(edited))), edited);
});
