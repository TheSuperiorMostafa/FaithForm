import { z } from "zod";

import {
  MEMBER_GENDERS,
  MEMBERSHIP_STATUSES,
  isMemberGender,
  isMembershipStatus,
  type MemberGender,
  type MembershipStatus,
} from "@/lib/people/membership-status";

/**
 * People smart search: a staff member's plain-language question becomes this
 * filter, and only this filter. The model never writes a query and never sees
 * anyone's details; it fills in these fields from the question alone, the
 * result is checked again here, and the search itself runs as an ordinary
 * church-scoped read through the staff member's own session.
 */

export const SMART_SEARCH_QUESTION_MAX = 200;

/** Shown under the empty People search box, so staff know it takes sentences. */
export const SMART_SEARCH_EXAMPLES = [
  "Birthdays this month",
  "Visitors who came since March",
  "Phone starts with 502",
  "Kids under 10",
];

/** Things the directory can be missing for a person. */
export const MISSING_FIELDS = [
  { value: "phone", label: "No phone" },
  { value: "email", label: "No email" },
  { value: "address", label: "No address" },
  { value: "birthdate", label: "No birthday" },
] as const;
export type MissingField = (typeof MISSING_FIELDS)[number]["value"];

/** The same details, for people who have given them. */
const HAS_LABELS: Record<MissingField, string> = {
  phone: "Has phone",
  email: "Has email",
  address: "Has address",
  birthdate: "Has birthday",
};

export const PHONE_MATCHES = [
  { value: "starts", label: "starts with" },
  { value: "ends", label: "ends with" },
  { value: "contains", label: "contains" },
] as const;
export type PhoneMatch = (typeof PHONE_MATCHES)[number]["value"];

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export type PeopleSmartFilter = {
  /** Words that must each appear in a first or last name. */
  name: string | null;
  /** A first or last name starts with this. */
  nameStartsWith: string | null;
  /** Digits in the phone number, as stored or as People shows it. */
  phone: { match: PhoneMatch; digits: string } | null;
  /** Part of the email address, such as "gmail". */
  emailContains: string | null;
  /** Details the people have given. */
  has: MissingField[];
  /** Birthday in any of these months, 1–12. */
  birthdayMonths: number[];
  /** Wedding anniversary in any of these months, 1–12. */
  anniversaryMonths: number[];
  /** Age in whole years, inclusive. */
  ageMin: number | null;
  ageMax: number | null;
  /** City, state, zip or street; the home address matches any of them. */
  places: string[];
  statuses: MembershipStatus[];
  gender: MemberGender | null;
  /** Active or inactive in People. Null means both. */
  active: "active" | "inactive" | null;
  /** Last came on or after this day (`YYYY-MM-DD`). */
  attendedSince: string | null;
  /** Came before, but not since this day (`YYYY-MM-DD`). */
  notAttendedSince: string | null;
  /** No attendance recorded at all. */
  neverAttended: boolean;
  /** Group names as the person typed them; any of them. */
  groups: string[];
  missing: MissingField[];
};

export const EMPTY_SMART_FILTER: PeopleSmartFilter = {
  name: null,
  nameStartsWith: null,
  phone: null,
  emailContains: null,
  has: [],
  birthdayMonths: [],
  anniversaryMonths: [],
  ageMin: null,
  ageMax: null,
  places: [],
  statuses: [],
  gender: null,
  active: null,
  attendedSince: null,
  notAttendedSince: null,
  neverAttended: false,
  groups: [],
  missing: [],
};

// ---------------------------------------------------------------------------
// What the model fills in
// ---------------------------------------------------------------------------

/**
 * Deliberately plain: every field is present and nullable, with no numeric or
 * length constraints, because providers' structured output supports only a
 * subset of JSON Schema. The strict checks happen in `normalizeSmartFilter`.
 */
export const smartSearchModelSchema = z.object({
  understood: z
    .boolean()
    .describe("False when the question is not a request to find people in the church directory."),
  partlyUnsupported: z
    .boolean()
    .describe(
      "True when part of the question asks for something these fields cannot express (giving, notes, family roles, exact birthday days).",
    ),
  name: z.string().nullable().describe("Part of a first or last name, only if the question names someone."),
  nameStartsWith: z
    .string()
    .nullable()
    .describe("Letters a first or last name starts with, for questions like \"names starting with J\"."),
  phoneMatch: z
    .enum(PHONE_MATCHES.map((match) => match.value) as [PhoneMatch, ...PhoneMatch[]])
    .nullable()
    .describe("How phoneDigits must appear in the phone number."),
  phoneDigits: z.string().nullable().describe("Digits only, for questions about phone numbers or area codes."),
  emailContains: z
    .string()
    .nullable()
    .describe("Part of an email address, such as a domain like \"gmail\" or \"yahoo.com\"."),
  has: z
    .array(z.enum(MISSING_FIELDS.map((field) => field.value) as [MissingField, ...MissingField[]]))
    .describe("Details the people have given, for questions like \"people with an email\"."),
  birthdayMonths: z.array(z.number().int()).describe("Birthday months as numbers, January = 1."),
  anniversaryMonths: z
    .array(z.number().int())
    .describe("Wedding anniversary months as numbers, January = 1."),
  ageMin: z.number().int().nullable().describe("Youngest age in whole years, inclusive."),
  ageMax: z.number().int().nullable().describe("Oldest age in whole years, inclusive."),
  places: z
    .array(z.string())
    .describe("City, county, state, zip code or street name that should appear in the home address."),
  statuses: z
    .array(z.enum(MEMBERSHIP_STATUSES.map((status) => status.value) as [MembershipStatus, ...MembershipStatus[]]))
    .describe("Membership statuses to include."),
  gender: z.enum(MEMBER_GENDERS.map((gender) => gender.value) as [MemberGender, ...MemberGender[]]).nullable(),
  active: z.enum(["active", "inactive"]).nullable().describe("Only when the question says active or inactive."),
  attendedSince: z.string().nullable().describe("YYYY-MM-DD. Came to church on or after this day."),
  notAttendedSince: z
    .string()
    .nullable()
    .describe("YYYY-MM-DD. Came before, but has not come on or after this day."),
  neverAttended: z.boolean().describe("True only for people with no attendance at all."),
  groups: z.array(z.string()).describe("Names of groups the people belong to, as written in the question."),
  missing: z
    .array(z.enum(MISSING_FIELDS.map((field) => field.value) as [MissingField, ...MissingField[]]))
    .describe("Details the people have not given."),
});

export type SmartSearchModelOutput = z.infer<typeof smartSearchModelSchema>;

// ---------------------------------------------------------------------------
// Strict checks
// ---------------------------------------------------------------------------

const MAX_TERMS = 5;
const MAX_TERM_LENGTH = 60;
const MAX_AGE = 120;

/**
 * Letters, numbers, spaces and the punctuation found in names and addresses.
 * Everything else is removed, so a term can never carry query syntax
 * (commas, brackets, quotes, wildcards, backslashes).
 */
export function cleanTerm(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s'.#-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TERM_LENGTH)
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function cleanTerms(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const term = cleanTerm(value);
    if (!term || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    result.push(term);
    if (result.length === MAX_TERMS) break;
  }
  return result;
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function cleanDate(value: unknown): string | null {
  return isCalendarDate(value) && value >= "1900-01-01" && value <= "2100-12-31" ? value : null;
}

function cleanAge(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const age = Math.trunc(value);
  return age >= 0 && age <= MAX_AGE ? age : null;
}

function uniqueOf<T>(values: unknown, isValid: (value: unknown) => value is T): T[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(isValid))];
}

function isMonth(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12;
}

function isMissingField(value: unknown): value is MissingField {
  return MISSING_FIELDS.some((field) => field.value === value);
}

/**
 * Anything (the model's answer, or a filter edited in the browser) into a
 * filter that is safe to run. Unknown values are dropped rather than guessed.
 */
export function normalizeSmartFilter(input: unknown): PeopleSmartFilter {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  let ageMin = cleanAge(raw.ageMin);
  let ageMax = cleanAge(raw.ageMax);
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) [ageMin, ageMax] = [ageMax, ageMin];

  const neverAttended = raw.neverAttended === true;
  // "Never came" and "came since …" cannot both be true; never wins because
  // it is the narrower, explicit ask.
  const attendedSince = neverAttended ? null : cleanDate(raw.attendedSince);
  const notAttendedSince = neverAttended ? null : cleanDate(raw.notAttendedSince);

  const name = cleanTerm(raw.name);
  const nameStartsWith = cleanTerm(raw.nameStartsWith)?.split(" ")[0] ?? null;

  // The model answers with phoneMatch/phoneDigits; a filter edited on the
  // page sends phone: { match, digits }. Both mean the same thing.
  const phoneRaw = (raw.phone && typeof raw.phone === "object" ? raw.phone : {}) as Record<string, unknown>;
  const rawDigits = raw.phoneDigits ?? phoneRaw.digits;
  const rawMatch = raw.phoneMatch ?? phoneRaw.match;
  const digits = typeof rawDigits === "string" ? rawDigits.replace(/\D/g, "").slice(0, 15) : "";
  const phoneMatch = PHONE_MATCHES.some((match) => match.value === rawMatch) ? (rawMatch as PhoneMatch) : "contains";

  const email = cleanTerm(raw.emailContains)?.replace(/\s/g, "").toLowerCase() ?? null;

  // A detail cannot be both given and missing; asking for both means neither.
  const missingRaw = uniqueOf(raw.missing, isMissingField);
  const hasRaw = uniqueOf(raw.has, isMissingField);
  const missing = missingRaw.filter((field) => !hasRaw.includes(field));
  const has = hasRaw.filter((field) => !missingRaw.includes(field));

  return {
    name: name ? name.split(" ").slice(0, 3).join(" ") : null,
    nameStartsWith,
    phone: digits ? { match: phoneMatch, digits } : null,
    emailContains: email || null,
    has,
    birthdayMonths: uniqueOf(raw.birthdayMonths, isMonth).sort((a, b) => a - b),
    anniversaryMonths: uniqueOf(raw.anniversaryMonths, isMonth).sort((a, b) => a - b),
    ageMin,
    ageMax,
    places: cleanTerms(raw.places),
    statuses: uniqueOf(raw.statuses, isMembershipStatus),
    gender: isMemberGender(raw.gender) ? raw.gender : null,
    active: raw.active === "active" || raw.active === "inactive" ? raw.active : null,
    attendedSince,
    notAttendedSince,
    neverAttended,
    groups: cleanTerms(raw.groups),
    missing,
  };
}

/**
 * People has one search box. Typing filters names, phones and emails at
 * once; Search (or Enter) also reads what was typed as a question, such as
 * "birthdays in June" or "phone starts with 502", and shows that list.
 *
 * A single word or number that already matches someone is a plain lookup and
 * stays one: nothing is sent anywhere for it.
 */
export function shouldAskQuestion(text: string, instantMatches: number): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2 || trimmed.length > SMART_SEARCH_QUESTION_MAX) return false;
  const words = trimmed.split(/\s+/).length;
  return words > 1 || instantMatches === 0;
}

export function isEmptySmartFilter(filter: PeopleSmartFilter): boolean {
  return describeSmartFilter(filter).length === 0;
}

// ---------------------------------------------------------------------------
// Chips: what the search understood, in plain words
// ---------------------------------------------------------------------------

export type SmartFilterChipKey =
  | "name"
  | "nameStartsWith"
  | "phone"
  | "emailContains"
  | "has"
  | "birthdayMonths"
  | "anniversaryMonths"
  | "age"
  | "places"
  | "statuses"
  | "gender"
  | "active"
  | "attendedSince"
  | "notAttendedSince"
  | "neverAttended"
  | "groups"
  | "missing";

export type SmartFilterChip = { key: SmartFilterChipKey; label: string };

function listWords(values: string[]): string {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} or ${values[values.length - 1]}`;
}

/** "2026-09-01" → "Sep 1, 2026", read on the calendar so no timezone moves it. */
export function formatSearchDate(value: string): string {
  return new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function describeSmartFilter(filter: PeopleSmartFilter): SmartFilterChip[] {
  const chips: SmartFilterChip[] = [];
  if (filter.name) chips.push({ key: "name", label: `Name: ${filter.name}` });
  if (filter.nameStartsWith) {
    chips.push({ key: "nameStartsWith", label: `Name starts with ${filter.nameStartsWith}` });
  }
  if (filter.phone) {
    const how = PHONE_MATCHES.find((match) => match.value === filter.phone!.match)!.label;
    chips.push({ key: "phone", label: `Phone ${how} ${filter.phone.digits}` });
  }
  if (filter.emailContains) chips.push({ key: "emailContains", label: `Email has ${filter.emailContains}` });
  if (filter.birthdayMonths.length > 0) {
    chips.push({
      key: "birthdayMonths",
      label: `Birthday: ${listWords(filter.birthdayMonths.map((month) => MONTH_NAMES[month - 1]))}`,
    });
  }
  if (filter.anniversaryMonths.length > 0) {
    chips.push({
      key: "anniversaryMonths",
      label: `Anniversary: ${listWords(filter.anniversaryMonths.map((month) => MONTH_NAMES[month - 1]))}`,
    });
  }
  if (filter.ageMin !== null || filter.ageMax !== null) {
    const label =
      filter.ageMin !== null && filter.ageMax !== null
        ? filter.ageMin === filter.ageMax
          ? `Age: ${filter.ageMin}`
          : `Age: ${filter.ageMin} to ${filter.ageMax}`
        : filter.ageMax !== null
          ? `Age: ${filter.ageMax} or younger`
          : `Age: ${filter.ageMin} or older`;
    chips.push({ key: "age", label });
  }
  if (filter.places.length > 0) chips.push({ key: "places", label: `Lives in: ${listWords(filter.places)}` });
  if (filter.statuses.length > 0) {
    const labels = filter.statuses.map(
      (value) => MEMBERSHIP_STATUSES.find((status) => status.value === value)?.label ?? value,
    );
    chips.push({ key: "statuses", label: `Status: ${listWords(labels)}` });
  }
  if (filter.gender) {
    chips.push({ key: "gender", label: filter.gender === "male" ? "Men and boys" : "Women and girls" });
  }
  if (filter.active) chips.push({ key: "active", label: filter.active === "active" ? "Active" : "Inactive" });
  if (filter.attendedSince) {
    chips.push({ key: "attendedSince", label: `Came since ${formatSearchDate(filter.attendedSince)}` });
  }
  if (filter.notAttendedSince) {
    chips.push({ key: "notAttendedSince", label: `Not since ${formatSearchDate(filter.notAttendedSince)}` });
  }
  if (filter.neverAttended) chips.push({ key: "neverAttended", label: "Never attended" });
  if (filter.groups.length > 0) chips.push({ key: "groups", label: `Group: ${listWords(filter.groups)}` });
  if (filter.missing.length > 0) {
    const labels = filter.missing.map((value) => MISSING_FIELDS.find((field) => field.value === value)!.label);
    chips.push({ key: "missing", label: listWords(labels) });
  }
  if (filter.has.length > 0) {
    chips.push({ key: "has", label: listWords(filter.has.map((value) => HAS_LABELS[value])) });
  }
  return chips;
}

/** The filter without one chip's part of it. */
export function withoutChip(filter: PeopleSmartFilter, key: SmartFilterChipKey): PeopleSmartFilter {
  switch (key) {
    case "age":
      return { ...filter, ageMin: null, ageMax: null };
    case "birthdayMonths":
    case "anniversaryMonths":
    case "places":
    case "statuses":
    case "groups":
    case "missing":
    case "has":
      return { ...filter, [key]: [] };
    case "neverAttended":
      return { ...filter, neverAttended: false };
    default:
      return { ...filter, [key]: null };
  }
}
