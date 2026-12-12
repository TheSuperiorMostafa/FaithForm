import { UNKNOWN_YEAR } from "@/lib/people/year-unknown";
import { toE164 } from "@/lib/sms/phone";
import {
  isMemberGender,
  isMembershipStatus,
  type MemberGender,
  type MembershipStatus,
} from "@/lib/people/membership-status";

/**
 * Importing a church's member spreadsheet into People.
 *
 * Pure and shared: the browser uses it to guess which column is which and to
 * preview every row before anything is saved, and the server runs the same
 * `normalizeImportPerson` again on what arrives, so a hand-crafted request
 * gets exactly the checks the preview showed.
 */

export const IMPORT_FIELDS = [
  { value: "skip", label: "Don't import" },
  { value: "fullName", label: "Full name" },
  { value: "firstName", label: "First name" },
  { value: "lastName", label: "Last name" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "address", label: "Address (all on one line)" },
  { value: "street", label: "Street address" },
  { value: "street2", label: "Address line 2" },
  { value: "city", label: "City" },
  { value: "state", label: "State" },
  { value: "zip", label: "ZIP code" },
  { value: "birthdate", label: "Birthday" },
  { value: "anniversary", label: "Wedding anniversary" },
  { value: "gender", label: "Gender" },
  { value: "status", label: "Church status" },
  { value: "family", label: "Family name" },
  { value: "familyRole", label: "Role in family" },
  { value: "notes", label: "Notes" },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]["value"];

/** Fields only one column can fill. Notes and phone/email may come from several. */
const SINGLE_COLUMN_FIELDS: ImportField[] = [
  "fullName", "firstName", "lastName", "address", "street", "street2", "city", "state", "zip",
  "birthdate", "anniversary", "gender", "status", "family", "familyRole",
];

export const MAX_IMPORT_PEOPLE = 5000;
export const IMPORT_BATCH_SIZE = 250;
export const MAX_NOTES_LENGTH = 4000;

export type FamilyRole = "guardian" | "dependent" | "other";

/** One person as sent to the server and as checked there. */
export type ImportPersonInput = {
  /** The spreadsheet row number, for messages. Header is row 1. */
  row: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  birthdate: string;
  anniversary: string;
  gender: string;
  status: string;
  family: string;
  familyRole: string;
  notes: string;
};

export type ImportPerson = {
  row: number;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  birthdate: string | null;
  anniversary: string | null;
  gender: MemberGender | null;
  status: MembershipStatus | null;
  family: string | null;
  familyRole: FamilyRole;
  notes: string | null;
};

export type NormalizedImport =
  | { ok: true; person: ImportPerson; warnings: string[] }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Guessing columns from the header row
// ---------------------------------------------------------------------------

function headerKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const HEADER_PATTERNS: [ImportField, RegExp][] = [
  ["skip", /^(id|member id|person id|individual id|record id|#|no|number|row|photo|photo url|image|picture|avatar|created|created at|date created|updated|updated at|last modified|last updated)$/],
  ["anniversary", /(anniversary|wedding|date married|married on|marriage date|date of marriage)/],
  // Details that look like a known field but are not one: kept in notes.
  ["notes", /(marital|married|spouse|occupation|employer|school|grade|allerg|emergency|opt in|opt out|unsubscribe|phone type|email type|preferred contact)/],
  ["firstName", /^(first|first name|firstname|given name|given|fname|forename|preferred name|preferred first name|nickname|nick name|goes by)$/],
  ["lastName", /^(last|last name|lastname|surname|family name|lname)$/],
  ["fullName", /^(name|full name|fullname|member|member name|person|person name|display name|individual|individual name|contact|contact name|names)$/],
  ["email", /(^|\s)(e ?mail|email address|e mail address)(\s|$)/],
  ["phone", /(^|\s)(phone|mobile|cell|cellphone|telephone|tel|contact number)(\s|$)/],
  ["street2", /(line 2|address 2|address2|street 2|apt|apartment|suite|unit)$/],
  ["street", /(street|line 1|address 1|address1)/],
  ["city", /(^|\s)(city|town)$/],
  ["state", /(^|\s)(state|province|st)$/],
  ["zip", /(^|\s)(zip|zip code|zipcode|postal|postal code|postcode|post code)$/],
  ["address", /(^|\s)address(\s|$)/],
  ["birthdate", /(birth|bday|b day|dob|born)/],
  ["gender", /^(gender|sex|m f)$/],
  ["familyRole", /(family role|household role|role in family|relationship|family position|position in family|household position)/],
  ["family", /^(family|household|family name|household name|family group|household id|family id)$/],
  ["status", /(status|membership|member type|church status|category|attender)/],
  ["notes", /(note|comment|remark|prayer|pastoral|description|about|info)/],
];

/** Best guess for each column. The church confirms or changes every one. */
export function guessImportMapping(headers: string[]): ImportField[] {
  const used = new Set<ImportField>();
  return headers.map((header) => {
    const key = headerKey(header);
    if (!key) return "skip";
    for (const [field, pattern] of HEADER_PATTERNS) {
      if (!pattern.test(key)) continue;
      if (field === "skip") return "skip";
      // A second "Phone" or "Email" column (home and cell) is fine — the
      // first usable one wins. A second last-name column is not, so the
      // later one is left for the church to decide.
      if (SINGLE_COLUMN_FIELDS.includes(field) && used.has(field)) return "notes";
      used.add(field);
      return field;
    }
    return "notes";
  });
}

export type MappingProblem = string | null;

export function mappingProblem(mapping: ImportField[]): MappingProblem {
  const has = (field: ImportField) => mapping.includes(field);
  if (!has("firstName") && !has("fullName")) {
    return "Choose which column has each person's name — a First name column or a Full name column.";
  }
  for (const field of SINGLE_COLUMN_FIELDS) {
    if (mapping.filter((value) => value === field).length > 1) {
      const label = IMPORT_FIELDS.find((option) => option.value === field)?.label ?? field;
      return `Two columns are set to “${label}”. Choose one.`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Turning one spreadsheet row into one person's fields
// ---------------------------------------------------------------------------

function clean(value: string | undefined | null): string {
  return (value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Collects a row into the shape sent to the server. Columns set to "notes"
 * (every column FaithForm has no field for, unless the church says not to
 * import it) become "Header: value" lines, so nothing the church kept is lost.
 */
export function rowToImportInput(
  headers: string[],
  row: string[],
  mapping: ImportField[],
  rowNumber: number,
): ImportPersonInput {
  const pick = (field: ImportField) => {
    const index = mapping.indexOf(field);
    return index === -1 ? "" : clean(row[index]);
  };

  let firstName = pick("firstName");
  let lastName = pick("lastName");
  const fullName = pick("fullName");
  if (fullName && (!firstName || !lastName)) {
    const split = splitFullName(fullName);
    if (!firstName) firstName = split.firstName;
    if (!lastName) lastName = split.lastName;
  }

  let address = pick("address");
  if (!address) {
    const street = [pick("street"), pick("street2")].filter(Boolean).join(", ");
    const city = pick("city");
    const stateZip = [pick("state"), pick("zip")].filter(Boolean).join(" ");
    address = [street, city, stateZip].filter(Boolean).join(", ");
  }

  // Home and cell: the first column holding a usable value wins, and any
  // other numbers or addresses are kept in notes rather than dropped.
  const contact = (field: "email" | "phone", usable: (value: string) => boolean) => {
    const entries = mapping
      .flatMap((value, index) => (value === field ? [{ header: clean(headers[index]), value: clean(row[index]) }] : []))
      .filter((entry) => entry.value);
    const chosen = entries.find((entry) => usable(entry.value)) ?? entries[0];
    const extras = entries.filter((entry) => entry !== chosen).map((entry) => `${entry.header || field}: ${entry.value}`);
    return { value: chosen?.value ?? "", extras };
  };
  const email = contact("email", (value) => firstEmail(value) !== null);
  const phone = contact("phone", (value) => firstPhone(value) !== null);

  const noteLines: string[] = [];
  mapping.forEach((field, index) => {
    const value = clean(row[index]);
    if (!value || field !== "notes") return;
    const header = clean(headers[index]) || `Column ${index + 1}`;
    noteLines.push(/^notes?$/i.test(header) ? value : `${header}: ${value}`);
  });
  noteLines.push(...email.extras, ...phone.extras);

  return {
    row: rowNumber,
    firstName,
    lastName,
    email: email.value,
    phone: phone.value,
    address,
    birthdate: pick("birthdate"),
    anniversary: pick("anniversary"),
    gender: pick("gender"),
    status: pick("status"),
    family: pick("family"),
    familyRole: pick("familyRole"),
    notes: noteLines.join("\n"),
  };
}

const NAME_SUFFIXES = /^(jr|sr|ii|iii|iv|v|md|phd|dds|esq)\.?$/i;
const NAME_PREFIXES = /^(mr|mrs|ms|miss|dr|rev|pastor|pr|elder|deacon|bro|sis|brother|sister)\.?$/i;

/** "Smith, John" or "John A. Smith Jr." → first and last. */
export function splitFullName(name: string): { firstName: string; lastName: string } {
  const value = clean(name);
  if (!value) return { firstName: "", lastName: "" };
  if (value.includes(",")) {
    const [last, ...rest] = value.split(",");
    const first = clean(rest.join(" "));
    if (first && !NAME_SUFFIXES.test(first)) return { firstName: first, lastName: clean(last) };
  }
  const parts = value.split(" ").filter(Boolean);
  while (parts.length > 1 && NAME_PREFIXES.test(parts[0])) parts.shift();
  const suffix: string[] = [];
  while (parts.length > 2 && NAME_SUFFIXES.test(parts[parts.length - 1])) suffix.unshift(parts.pop()!);
  if (parts.length === 1) return { firstName: parts[0], lastName: suffix.join(" ") };
  const last = parts.pop()!;
  return { firstName: parts.join(" "), lastName: [last, ...suffix].join(" ") };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function firstEmail(value: string): string | null {
  for (const candidate of value.split(/[;,\s/|]+/)) {
    const email = candidate.replace(/^mailto:/i, "").replace(/^<|>$/g, "").trim().toLowerCase();
    if (email && EMAIL_PATTERN.test(email) && email.length <= 254) return email;
  }
  return null;
}

function firstPhone(value: string): string | null {
  for (const candidate of value.split(/[;,/|\n]+|\s{2,}/)) {
    const withoutExtension = candidate.replace(/\s*(?:x|ext\.?|extension)\s*\d+\s*$/i, "");
    // Labels people type in the cell: "Cell: 270-555-0100", "(m) 270…".
    const stripped = withoutExtension.replace(/^[^\d+(]*?(?=[+(\d])/, "");
    const phone = toE164(stripped);
    if (phone) return phone;
  }
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function isoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function fullYear(year: number, today: Date): number {
  if (year >= 100) return year;
  // Two-digit years: a birthday is never in the future.
  const century = Math.floor(today.getUTCFullYear() / 100) * 100;
  return century + year > today.getUTCFullYear() ? century - 100 + year : century + year;
}

/**
 * Birthdays as churches type them: 1985-03-14, 3/14/1985, 3/14/85,
 * March 14, 1985, 14 Mar 1985, or an Excel day number. US month-first order
 * is assumed for slashes unless the first number cannot be a month. A day
 * without a year (March 14, 14 March, 3/14) is kept with the year unknown
 * (see lib/people/year-unknown.ts).
 */
export function parseBirthdate(value: string, today = new Date()): string | null {
  const text = clean(value).replace(/(\d)(st|nd|rd|th)\b/gi, "$1");
  if (!text) return null;
  let result: string | null = null;
  let match: RegExpMatchArray | null;
  if ((match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/))) {
    result = isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  } else if ((match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?:\s.*)?$/))) {
    let month = Number(match[1]);
    let day = Number(match[2]);
    if (month > 12 && day <= 12) [month, day] = [day, month];
    result = isoDate(fullYear(Number(match[3]), today), month, day);
  } else if ((match = text.match(/^([a-z]+)\.?\s+(\d{1,2}),?\s+(\d{2}|\d{4})$/i))) {
    const month = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
    result = month ? isoDate(fullYear(Number(match[3]), today), month, Number(match[2])) : null;
  } else if ((match = text.match(/^(\d{1,2})\s+([a-z]+)\.?,?\s+(\d{2}|\d{4})$/i))) {
    const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    result = month ? isoDate(fullYear(Number(match[3]), today), month, Number(match[1])) : null;
  } else if ((match = text.match(/^([a-z]+)\.?\s+(\d{1,2})$/i))) {
    const month = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
    result = month ? isoDate(UNKNOWN_YEAR, month, Number(match[2])) : null;
  } else if ((match = text.match(/^(\d{1,2})\s+([a-z]+)\.?$/i))) {
    const month = MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1;
    result = month ? isoDate(UNKNOWN_YEAR, month, Number(match[1])) : null;
  } else if ((match = text.match(/^(\d{1,2})[/.](\d{1,2})$/))) {
    let month = Number(match[1]);
    let day = Number(match[2]);
    if (month > 12 && day <= 12) [month, day] = [day, month];
    result = isoDate(UNKNOWN_YEAR, month, day);
  } else if (/^\d{4,5}(\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text));
    if (serial > 60 && serial < 2_958_465) {
      result = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
    }
  }
  if (!result) return null;
  const todayIso = today.toISOString().slice(0, 10);
  if (result > todayIso || result < "1900-01-01") return null;
  return result;
}

export function parseGender(value: string): MemberGender | null {
  const key = headerKey(value);
  if (/^(m|male|man|boy|men|mr)$/.test(key)) return "male";
  if (/^(f|female|woman|girl|women|mrs|ms|miss)$/.test(key)) return "female";
  return isMemberGender(key) ? key : null;
}

export function parseStatus(value: string): MembershipStatus | null {
  const key = headerKey(value);
  if (!key) return null;
  if (isMembershipStatus(key.replace(/ /g, "_"))) return key.replace(/ /g, "_") as MembershipStatus;
  if (/(former|inactive|left|moved|transferred|deceased|removed|withdrawn|past|previous)/.test(key)) return "former";
  if (/(regular|attender|attendee|attending|regular attender|active attender)/.test(key)) return "regular_attender";
  if (/(new|newcomer|first time|first timer|new member class|prospect)/.test(key)) return "newcomer";
  if (/(visitor|guest|visiting)/.test(key)) return "visitor";
  if (/(member|active member|full member|baptized member|active|yes)/.test(key)) return "member";
  return null;
}

export function parseFamilyRole(value: string, birthdate: string | null, today = new Date()): FamilyRole {
  const key = headerKey(value);
  if (/(child|son|daughter|kid|dependent|minor|grandchild|grandson|granddaughter|stepchild|youth|student|infant|baby)/.test(key)) return "dependent";
  if (/(head|husband|wife|spouse|parent|mother|father|mom|dad|guardian|adult|primary|partner)/.test(key)) return "guardian";
  if (!key && birthdate) {
    const eighteen = new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()))
      .toISOString()
      .slice(0, 10);
    if (birthdate > eighteen) return "dependent";
  }
  // Pickup and check-in rights follow "guardian", so an adult whose role the
  // sheet does not say is left as "other" for staff to confirm.
  return "other";
}

/**
 * Validates and cleans one person. Problems that only lose one detail (a
 * phone that is not a phone) are warnings and the person is still added;
 * a row with no name at all is refused.
 */
export function normalizeImportPerson(input: ImportPersonInput, today = new Date()): NormalizedImport {
  const firstName = clean(input.firstName).slice(0, 100);
  const lastName = clean(input.lastName).slice(0, 100);
  if (!firstName) {
    return { ok: false, error: lastName ? "No first name." : "No name." };
  }
  const warnings: string[] = [];

  const emailText = clean(input.email);
  const email = emailText ? firstEmail(emailText) : null;
  if (emailText && !email) warnings.push(`“${emailText}” isn't an email address, so it was left out.`);

  const phoneText = clean(input.phone);
  const phone = phoneText ? firstPhone(phoneText) : null;
  if (phoneText && !phone) warnings.push(`“${phoneText}” isn't a full phone number, so it was left out.`);

  const birthText = clean(input.birthdate);
  const birthdate = birthText ? parseBirthdate(birthText, today) : null;
  if (birthText && !birthdate) warnings.push(`“${birthText}” isn't a birthday FaithForm can read, so it was left out.`);

  // Same formats and limits as a birthday: a real date, not in the future.
  const anniversaryText = clean(input.anniversary);
  const anniversary = anniversaryText ? parseBirthdate(anniversaryText, today) : null;
  if (anniversaryText && !anniversary) {
    warnings.push(`“${anniversaryText}” isn't an anniversary FaithForm can read, so it was left out.`);
  }

  const genderText = clean(input.gender);
  const gender = genderText ? parseGender(genderText) : null;
  if (genderText && !gender) warnings.push(`Gender “${genderText}” was left blank.`);

  const statusText = clean(input.status);
  const status = statusText ? parseStatus(statusText) : null;
  if (statusText && !status) warnings.push(`Status “${statusText}” was set to Unknown.`);

  const family = clean(input.family).slice(0, 120) || null;
  const address = clean(input.address).slice(0, 300) || null;
  const notes = (input.notes ?? "")
    .split("\n")
    .map(clean)
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_NOTES_LENGTH) || null;

  return {
    ok: true,
    warnings,
    person: {
      row: Number.isInteger(input.row) ? input.row : 0,
      firstName,
      lastName,
      email,
      phone,
      address,
      birthdate,
      anniversary,
      gender,
      status,
      family,
      familyRole: parseFamilyRole(input.familyRole ?? "", birthdate, today),
      notes,
    },
  };
}

// ---------------------------------------------------------------------------
// Finding people already in FaithForm
// ---------------------------------------------------------------------------

export type ExistingPerson = {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
};

function nameKey(first: string, last: string): string {
  return `${first} ${last}`.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export class DuplicateIndex<T extends ExistingPerson = ExistingPerson> {
  private byEmail = new Map<string, T>();
  private byPhone = new Map<string, T>();
  private byName = new Map<string, T[]>();

  constructor(people: Iterable<T> = []) {
    for (const person of people) this.add(person);
  }

  add(person: T) {
    const email = person.email?.toLowerCase();
    const phone = toE164(person.phone);
    if (email && !this.byEmail.has(email)) this.byEmail.set(email, person);
    if (phone && !this.byPhone.has(phone)) this.byPhone.set(phone, person);
    const key = nameKey(person.first_name, person.last_name);
    if (key) this.byName.set(key, [...(this.byName.get(key) ?? []), person]);
  }

  /**
   * Same email, else same phone, else same name — unless both records carry
   * an email or phone and they differ, which is two people sharing a name.
   * A shared family phone or email is not enough on its own when the names
   * differ: spouses often share both.
   */
  find(person: Pick<ImportPerson, "firstName" | "lastName" | "email" | "phone">): T | null {
    const key = nameKey(person.firstName, person.lastName);
    const sameName = (candidate: T) => nameKey(candidate.first_name, candidate.last_name) === key;
    const firstNameMatches = (candidate: T) =>
      nameKey(candidate.first_name, "") === nameKey(person.firstName, "");
    if (person.email) {
      const match = this.byEmail.get(person.email);
      if (match && (sameName(match) || firstNameMatches(match))) return match;
    }
    if (person.phone) {
      const match = this.byPhone.get(person.phone);
      if (match && (sameName(match) || firstNameMatches(match))) return match;
    }
    for (const candidate of this.byName.get(key) ?? []) {
      const candidateEmail = candidate.email?.toLowerCase() ?? null;
      const candidatePhone = toE164(candidate.phone);
      const emailConflict = Boolean(person.email && candidateEmail && person.email !== candidateEmail);
      const phoneConflict = Boolean(person.phone && candidatePhone && person.phone !== candidatePhone);
      if (!emailConflict && !phoneConflict) return candidate;
    }
    return null;
  }
}

/** A template churches can download and fill in. */
export const IMPORT_TEMPLATE_HEADERS = [
  "First Name", "Last Name", "Email", "Phone", "Street", "City", "State", "ZIP",
  "Birthday", "Anniversary", "Gender", "Status", "Family", "Family Role", "Notes",
];

export const IMPORT_TEMPLATE_EXAMPLE = [
  "Jane", "Doe", "jane@example.com", "270-555-0100", "123 Main St", "Bowling Green", "KY", "42101",
  "3/14/1985", "6/21/2008", "Female", "Member", "Doe Family", "Spouse", "Sings in the choir",
];
