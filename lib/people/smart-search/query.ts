import type { SupabaseClient } from "@supabase/supabase-js";

import { getDaysPresentByMember } from "@/lib/attendance/presence";
import { UserFacingError } from "@/lib/errors/user-error";
import { UNKNOWN_YEAR_LAST_DATE } from "@/lib/people/year-unknown";
import { formatUsPhoneDisplay } from "@/lib/sms/phone";
import { cleanTerm, type PeopleSmartFilter } from "@/lib/people/smart-search/filter";

/**
 * Runs a smart-search filter as an ordinary read of one church's People,
 * through the caller's own Supabase session so row security applies. Every
 * query names the church first; nothing here takes a church from the filter.
 *
 * What PostgREST can say (status, gender, active, address and name words,
 * age as a birthday range, missing details) narrows the read in the
 * database. Birthday month, attendance and groups are then checked here on
 * the rows that came back.
 */

/** Only what the checks below need. The page already has everything else. */
export const SMART_SEARCH_COLUMNS =
  "id, first_name, last_name, phone, email, address, birthdate, membership_status, gender, is_active";

/** Above the largest directory FaithForm serves; a safety cap, not a page size. */
export const SMART_SEARCH_ROW_LIMIT = 10_000;

export type SmartSearchRow = {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  birthdate: string | null;
  /** Only read when the filter asks for anniversary months (migration 0189). */
  anniversary?: string | null;
  membership_status: string | null;
  gender: string | null;
  is_active: boolean;
};

/** The PostgREST filter calls the builder uses. Supabase's builder satisfies it. */
export interface FilterableQuery<Q> {
  eq(column: string, value: unknown): Q;
  neq(column: string, value: unknown): Q;
  in(column: string, values: readonly unknown[]): Q;
  is(column: string, value: null | boolean): Q;
  not(column: string, operator: string, value: unknown): Q;
  or(filters: string): Q;
  gt(column: string, value: unknown): Q;
  lte(column: string, value: unknown): Q;
}

/** Quoted so commas, dots and spaces in a term stay part of the value. */
function ilikeAny(columns: string[], term: string): string {
  // cleanTerm already removed quotes, backslashes, commas, brackets and the
  // ilike wildcards % and _, so the term cannot escape its quotes.
  const safe = cleanTerm(term);
  if (!safe) throw new Error("Search term is empty after cleaning.");
  return columns.map((column) => `${column}.ilike."%${safe}%"`).join(",");
}

/** `YYYY-MM-DD` minus whole years; Feb 29 falls back to Feb 28. */
export function yearsBefore(today: string, years: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const target = year - years;
  const lastDay = new Date(Date.UTC(target, month, 0)).getUTCDate();
  return `${String(target).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/**
 * Birthdays that make someone between `ageMin` and `ageMax` today, inclusive:
 * born on or before today minus ageMin years, and after today minus
 * (ageMax + 1) years.
 */
export function birthdateRange(
  today: string,
  ageMin: number | null,
  ageMax: number | null,
): { onOrBefore: string | null; after: string | null } {
  return {
    onOrBefore: ageMin !== null ? yearsBefore(today, ageMin) : null,
    after: ageMax !== null ? yearsBefore(today, ageMax + 1) : null,
  };
}

export function applySmartFilter<Q extends FilterableQuery<Q>>(
  query: Q,
  churchId: string,
  filter: PeopleSmartFilter,
  today: string,
): Q {
  if (!churchId) throw new Error("A church is required to search People.");
  let q = query.eq("church_id", churchId);

  if (filter.active) q = q.eq("is_active", filter.active === "active");
  if (filter.statuses.length > 0) {
    // People list a missing status as Unknown, so the search does too.
    q = filter.statuses.includes("unknown")
      ? q.or(`membership_status.in.(${filter.statuses.join(",")}),membership_status.is.null`)
      : q.in("membership_status", filter.statuses);
  }
  if (filter.gender) q = q.eq("gender", filter.gender);

  if (filter.name) {
    // Every word in a first or last name: "John Smith" needs both.
    for (const word of filter.name.split(" ")) {
      q = q.or(ilikeAny(["first_name", "last_name"], word));
    }
  }

  if (filter.places.length > 0) {
    q = q.or(filter.places.map((place) => ilikeAny(["address"], place)).join(","));
  }

  if (filter.birthdayMonths.length > 0 || filter.ageMin !== null || filter.ageMax !== null) {
    q = q.not("birthdate", "is", null);
    const range = birthdateRange(today, filter.ageMin, filter.ageMax);
    if (range.onOrBefore) q = q.lte("birthdate", range.onOrBefore);
    if (range.after) q = q.gt("birthdate", range.after);
    // A birthday whose year isn't known says nothing about age.
    if (filter.ageMin !== null || filter.ageMax !== null) q = q.gt("birthdate", UNKNOWN_YEAR_LAST_DATE);
  }

  if (filter.anniversaryMonths.length > 0) q = q.not("anniversary", "is", null);

  for (const field of filter.missing) {
    q = field === "birthdate" ? q.is("birthdate", null) : q.or(`${field}.is.null,${field}.eq.""`);
  }
  for (const field of filter.has) {
    q = q.not(field, "is", null);
    if (field !== "birthdate") q = q.neq(field, "");
  }

  if (filter.nameStartsWith) {
    const start = cleanTerm(filter.nameStartsWith);
    if (start) q = q.or(`first_name.ilike."${start}%",last_name.ilike."${start}%"`);
  }
  if (filter.emailContains) q = q.or(ilikeAny(["email"], filter.emailContains));
  // The digits are checked below, against the number as stored and as shown.
  if (filter.phone) q = q.not("phone", "is", null);

  return q;
}

/**
 * Phone digits as People shows the number (502-555-1234) and as it is stored
 * (+15025551234), so "starts with 502" and "starts with 1502" both work.
 */
export function phoneMatches(
  phone: string | null,
  wanted: NonNullable<PeopleSmartFilter["phone"]>,
): boolean {
  if (!phone?.trim()) return false;
  const stored = phone.replace(/\D/g, "");
  const shown = (formatUsPhoneDisplay(phone) ?? phone).replace(/\D/g, "");
  return [stored, shown].some((digits) =>
    wanted.match === "starts"
      ? digits.startsWith(wanted.digits)
      : wanted.match === "ends"
        ? digits.endsWith(wanted.digits)
        : digits.includes(wanted.digits),
  );
}

/** Whole-word match, so "Bath" finds "Bath, ME" but not "Bathurst Rd". */
export function addressHasPlace(address: string | null, place: string): boolean {
  if (!address) return false;
  const escaped = place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(address);
}

export type SmartSearchContext = {
  /** Last day each person was at church, by member id. */
  lastAttended?: Map<string, string | null> | null;
  /** People in any of the named groups. */
  groupMemberIds?: Set<string> | null;
};

/** The checks the database read could not do. */
export function matchesSmartFilter(
  row: SmartSearchRow,
  filter: PeopleSmartFilter,
  context: SmartSearchContext = {},
): boolean {
  if (filter.birthdayMonths.length > 0) {
    const month = row.birthdate ? Number(row.birthdate.slice(5, 7)) : NaN;
    if (!filter.birthdayMonths.includes(month)) return false;
  }

  if (filter.anniversaryMonths.length > 0) {
    const month = row.anniversary ? Number(row.anniversary.slice(5, 7)) : NaN;
    if (!filter.anniversaryMonths.includes(month)) return false;
  }

  if (filter.phone && !phoneMatches(row.phone, filter.phone)) return false;

  if (filter.places.length > 0 && !filter.places.some((place) => addressHasPlace(row.address, place))) {
    return false;
  }

  if (filter.attendedSince || filter.notAttendedSince || filter.neverAttended) {
    const last = context.lastAttended?.get(row.id) ?? null;
    if (filter.neverAttended && last) return false;
    if (filter.attendedSince && (!last || last < filter.attendedSince)) return false;
    if (filter.notAttendedSince && (!last || last >= filter.notAttendedSince)) return false;
  }

  if (filter.groups.length > 0 && !context.groupMemberIds?.has(row.id)) return false;

  return true;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

export type GroupMatch = { memberIds: Set<string>; unknownGroups: string[] };

/**
 * People in any group whose name contains one of the terms. Read through the
 * caller's session: row security only shows Groups to staff who hold it.
 */
export async function findGroupMembers(
  supabase: SupabaseClient,
  churchId: string,
  terms: string[],
): Promise<GroupMatch> {
  const { data: groups, error } = await supabase
    .from("groups")
    .select("id, name")
    .eq("church_id", churchId)
    .neq("status", "deleted")
    .or(terms.map((term) => ilikeAny(["name"], term)).join(","))
    .limit(200);
  if (error) throw error;

  const found = (groups ?? []) as { id: string; name: string }[];
  const unknownGroups = terms.filter(
    (term) => !found.some((group) => group.name.toLowerCase().includes(term.toLowerCase())),
  );
  if (found.length === 0) return { memberIds: new Set(), unknownGroups };

  const { data: memberships, error: membershipError } = await supabase
    .from("group_memberships")
    .select("member_id")
    .eq("church_id", churchId)
    .in(
      "group_id",
      found.map((group) => group.id),
    )
    .eq("status", "active")
    .not("member_id", "is", null)
    .limit(SMART_SEARCH_ROW_LIMIT);
  if (membershipError) throw membershipError;

  return {
    memberIds: new Set(((memberships ?? []) as { member_id: string }[]).map((row) => row.member_id)),
    unknownGroups,
  };
}

// ---------------------------------------------------------------------------
// The whole search
// ---------------------------------------------------------------------------

type MemberRead = FilterableQuery<MemberRead> &
  PromiseLike<{ data: unknown[] | null; error: unknown }> & {
    order(column: string, options: { ascending: boolean }): MemberRead;
    limit(count: number): MemberRead;
  };

export type SmartSearchResult = {
  memberIds: string[];
  /** Group names in the filter that match no group in this church. */
  unknownGroups: string[];
};

export type SmartSearchDeps = {
  loadPresence?: typeof getDaysPresentByMember;
  /** False when the caller lacks the Groups feature. */
  canReadGroups?: boolean;
};

export async function searchPeople(
  supabase: SupabaseClient,
  opts: { churchId: string; filter: PeopleSmartFilter; today: string },
  deps: SmartSearchDeps = {},
): Promise<SmartSearchResult> {
  const { churchId, filter, today } = opts;
  const needsAttendance = Boolean(filter.attendedSince || filter.notAttendedSince || filter.neverAttended);
  const needsGroups = filter.groups.length > 0;

  if (needsGroups && deps.canReadGroups === false) {
    throw new UserFacingError(
      "Searching by group needs access to Groups. Remove the group, or ask your church admin for Groups access.",
    );
  }

  // Supabase's fully typed builder is too deep for the generic helper.
  // The anniversary column is read only when asked for, so a database without
  // 0189 still answers every other question.
  const columns = filter.anniversaryMonths.length > 0 ? `${SMART_SEARCH_COLUMNS}, anniversary` : SMART_SEARCH_COLUMNS;
  const members = supabase.from("members").select(columns) as unknown as MemberRead;
  const read = applySmartFilter(
    members,
    churchId,
    filter,
    today,
  )
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .limit(SMART_SEARCH_ROW_LIMIT);

  const [membersResult, presence, groups] = await Promise.all([
    read,
    needsAttendance ? (deps.loadPresence ?? getDaysPresentByMember)(supabase, churchId) : Promise.resolve(null),
    needsGroups ? findGroupMembers(supabase, churchId, filter.groups) : Promise.resolve(null),
  ]);

  if (membersResult.error) throw membersResult.error;
  if (needsAttendance && !presence) {
    // Without attendance every "hasn't come since" answer would be wrong.
    throw new UserFacingError("Attendance couldn't be checked just now. Try again, or remove the attendance part.");
  }

  const lastAttended = presence
    ? new Map([...presence].map(([memberId, value]) => [memberId, value.last]))
    : null;
  const rows = (membersResult.data ?? []) as unknown as SmartSearchRow[];

  return {
    memberIds: rows
      .filter((row) => matchesSmartFilter(row, filter, { lastAttended, groupMemberIds: groups?.memberIds ?? null }))
      .map((row) => row.id),
    unknownGroups: groups?.unknownGroups ?? [],
  };
}
