import {
  EMPTY_SMART_FILTER,
  MONTH_NAMES,
  type PeopleSmartFilter,
  type SmartFilterChipKey,
} from "@/lib/people/smart-search/filter";

/**
 * As-you-type suggestions for the People search box, like Gmail's search
 * chips or GitHub's filter hints: a word such as "birth" or "phone" offers
 * the ready-made searches it is the start of, before the sentence is
 * finished. Plain keyword matching on the device; nothing is sent anywhere
 * until a suggestion is chosen, and choosing one runs a fixed filter (no AI).
 */

export type SearchSuggestion = {
  id: string;
  label: string;
} & (
  | { filter: PeopleSmartFilter; edit?: never }
  /** Opens the filter form at this part, for choices that need a value. */
  | { edit: SmartFilterChipKey; filter?: never }
);

export const MAX_SUGGESTIONS = 6;

const MONTH_ABBREVIATIONS = MONTH_NAMES.map((month) => month.slice(0, 3).toLowerCase());

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * True when a typed word is a word in the list, or the start of one ("birt"
 * for "birthday"). Starts need three letters, so "a" or "no" alone match
 * nothing by accident.
 */
function mentions(words: string[], ...keywords: string[]): boolean {
  return words.some((word) =>
    keywords.some(
      (keyword) => word === keyword || (word.length >= 3 && !EXACT_ONLY.has(keyword) && keyword.startsWith(word)),
    ),
  );
}

/** Keywords whose starts are ordinary words: "have" is not "haven't". */
const EXACT_ONLY = new Set(["havent", "hasnt", "new", "since", "come", "came", "man", "men", "mail"]);

function monthIn(words: string[]): number | null {
  for (const word of words) {
    if (word.length < 3) continue;
    const full = MONTH_NAMES.findIndex((month) => month.toLowerCase() === word);
    if (full !== -1) return full + 1;
    const short = MONTH_ABBREVIATIONS.indexOf(word.slice(0, 3));
    // "mar" is March, but "may" must be the whole word, and words that only
    // start like a month ("decide", "Augustine") are not months.
    if (short !== -1 && (word.length === 3 || MONTH_NAMES[short].toLowerCase().startsWith(word))) return short + 1;
  }
  return null;
}

function monthAfter(today: string, offset: number): number {
  const month = Number(today.slice(5, 7));
  return ((month - 1 + offset) % 12) + 1;
}

/** `YYYY-MM-DD` a number of whole months before today, clamped to the month's last day. */
export function monthsBefore(today: string, months: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const index = year * 12 + (month - 1) - months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

function titleCase(text: string): string {
  return text.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

const STOP_WORDS = new Set([
  "the", "a", "an", "in", "at", "of", "who", "people", "group", "groups", "live", "lives", "living",
  "this", "next", "last", "month", "months", "week", "weeks", "year", "years", "since", "town", "city",
]);

const GROUP_WORDS = ["group", "groups", "choir", "team", "class", "ministry"];

/** The words after "in", for "people in Somerset" or "live in Bath". */
function placeAfterIn(words: string[]): string | null {
  const index = words.lastIndexOf("in");
  if (index === -1) return null;
  const place = words.slice(index + 1).filter((word) => !STOP_WORDS.has(word) && monthIn([word]) === null);
  return place.length > 0 ? titleCase(place.slice(0, 3).join(" ")) : null;
}

function filterWith(patch: Partial<PeopleSmartFilter>): PeopleSmartFilter {
  return { ...EMPTY_SMART_FILTER, ...patch };
}

export function suggestSearches(text: string, today: string): SearchSuggestion[] {
  const words = tokens(text);
  if (words.length === 0 || text.trim().length < 2) return [];
  const out: SearchSuggestion[] = [];
  const add = (suggestion: SearchSuggestion) => {
    if (!out.some((existing) => existing.id === suggestion.id)) out.push(suggestion);
  };
  const named = monthIn(words);
  const digits = words.filter((word) => /^\d+$/.test(word)).join("");
  const thisMonth = monthAfter(today, 0);
  const nextMonth = monthAfter(today, 1);

  const monthSuggestions = (
    key: "birthdayMonths" | "anniversaryMonths",
    noun: string,
  ) => {
    if (named) {
      add({ id: `${key}-${named}`, label: `${noun} in ${MONTH_NAMES[named - 1]}`, filter: filterWith({ [key]: [named] }) });
      return;
    }
    add({ id: `${key}-this`, label: `${noun} this month (${MONTH_NAMES[thisMonth - 1]})`, filter: filterWith({ [key]: [thisMonth] }) });
    add({ id: `${key}-next`, label: `${noun} next month (${MONTH_NAMES[nextMonth - 1]})`, filter: filterWith({ [key]: [nextMonth] }) });
    add({ id: `${key}-choose`, label: `Choose a month for ${noun.toLowerCase()}`, edit: key });
  };

  if (mentions(words, "birthday", "birthdays", "bday", "bdays", "born")) monthSuggestions("birthdayMonths", "Birthdays");
  if (mentions(words, "anniversary", "anniversaries", "wedding", "married")) {
    monthSuggestions("anniversaryMonths", "Anniversaries");
  }

  const without = mentions(words, "no", "without", "missing");
  // A number alone is a phone search; "kids under 10" is not.
  const onlyNumbers = words.every((word) => /^\d+$/.test(word));
  if (mentions(words, "phone", "phones", "number", "cell", "mobile") || onlyNumbers) {
    if (digits) {
      add({ id: "phone-starts", label: `Phone starts with ${digits}`, filter: filterWith({ phone: { match: "starts", digits } }) });
      if (digits.length >= 2) {
        add({ id: "phone-ends", label: `Phone ends with ${digits}`, filter: filterWith({ phone: { match: "ends", digits } }) });
      }
    } else if (without) {
      add({ id: "missing-phone", label: "People with no phone", filter: filterWith({ missing: ["phone"] }) });
    } else {
      add({ id: "phone-choose", label: "Phone starts with…", edit: "phone" });
      add({ id: "missing-phone", label: "People with no phone", filter: filterWith({ missing: ["phone"] }) });
    }
  }

  const provider = words.find((word) => ["gmail", "yahoo", "hotmail", "outlook", "icloud", "aol"].includes(word));
  if (provider) {
    add({ id: `email-${provider}`, label: `Email has ${provider}`, filter: filterWith({ emailContains: provider }) });
  } else if (mentions(words, "email", "emails", "mail")) {
    add({ id: "missing-email", label: "People with no email", filter: filterWith({ missing: ["email"] }) });
    add({ id: "has-email", label: "People with an email", filter: filterWith({ has: ["email"] }) });
  }

  const zip = words.find((word) => /^\d{5}$/.test(word));
  const place = mentions(words, ...GROUP_WORDS) ? null : placeAfterIn(words);
  if (zip) add({ id: `place-${zip}`, label: `Lives in ${zip}`, filter: filterWith({ places: [zip] }) });
  if (place) add({ id: `place-${place}`, label: `Lives in ${place}`, filter: filterWith({ places: [place] }) });
  if (mentions(words, "live", "lives", "living", "address", "city", "town", "zip", "street")) {
    if (without) add({ id: "missing-address", label: "People with no address", filter: filterWith({ missing: ["address"] }) });
    if (!place && !zip) add({ id: "place-choose", label: "Lives in…", edit: "places" });
  }

  if (mentions(words, "member", "members", "membership")) {
    add({ id: "status-member", label: "Members", filter: filterWith({ statuses: ["member"] }) });
  }
  if (mentions(words, "visitor", "visitors", "guest", "guests")) {
    add({ id: "status-visitor", label: "Visitors", filter: filterWith({ statuses: ["visitor"] }) });
  }
  if (mentions(words, "newcomer", "newcomers", "new")) {
    add({ id: "status-newcomer", label: "Newcomers", filter: filterWith({ statuses: ["newcomer"] }) });
  }
  if (mentions(words, "regular", "regulars")) {
    add({ id: "status-regular", label: "Regular attenders", filter: filterWith({ statuses: ["regular_attender"] }) });
  }
  if (mentions(words, "former")) {
    add({ id: "status-former", label: "Former members", filter: filterWith({ statuses: ["former"] }) });
  }

  if (mentions(words, "kid", "kids", "child", "children", "teen", "teens", "teenager", "teenagers")) {
    add({ id: "age-children", label: "Children (17 and under)", filter: filterWith({ ageMax: 17 }) });
    add({ id: "age-teens", label: "Teenagers (13 to 19)", filter: filterWith({ ageMin: 13, ageMax: 19 }) });
  }
  if (mentions(words, "adult", "adults", "senior", "seniors", "elderly", "older")) {
    add({ id: "age-adults", label: "Adults (18 and over)", filter: filterWith({ ageMin: 18 }) });
    add({ id: "age-65", label: "65 and older", filter: filterWith({ ageMin: 65 }) });
  }
  if (mentions(words, "men", "man", "male", "boys", "brothers")) {
    add({ id: "gender-male", label: "Men and boys", filter: filterWith({ gender: "male" }) });
  }
  if (mentions(words, "women", "woman", "female", "girls", "ladies", "sisters")) {
    add({ id: "gender-female", label: "Women and girls", filter: filterWith({ gender: "female" }) });
  }

  if (mentions(words, "never")) {
    add({ id: "never-attended", label: "Never attended", filter: filterWith({ neverAttended: true }) });
  } else if (mentions(words, "attend", "attended", "attending", "attendance", "came", "come", "coming", "absent", "havent", "lapsed", "since")) {
    add({ id: "not-since-1", label: "Haven't come in a month", filter: filterWith({ notAttendedSince: monthsBefore(today, 1) }) });
    add({ id: "not-since-3", label: "Haven't come in 3 months", filter: filterWith({ notAttendedSince: monthsBefore(today, 3) }) });
    add({ id: "came-1", label: "Came in the last month", filter: filterWith({ attendedSince: monthsBefore(today, 1) }) });
  }

  if (mentions(words, "inactive")) {
    add({ id: "inactive", label: "Inactive people", filter: filterWith({ active: "inactive" }) });
  }

  if (mentions(words, ...GROUP_WORDS)) {
    // The words just before "group" ("youth group"), or the group word
    // itself when it is a name ("choir").
    const at = words.findIndex((word) => word === "group" || word === "groups");
    const name =
      at > 0
        ? words.slice(Math.max(0, at - 2), at).filter((word) => !STOP_WORDS.has(word))
        : words.filter((word) => ["choir", "team", "class", "ministry"].includes(word)).slice(0, 1);
    if (name.length > 0) {
      const groupName = titleCase(name.join(" "));
      add({ id: `group-${groupName}`, label: `In the ${groupName} group`, filter: filterWith({ groups: [groupName] }) });
    }
    add({ id: "group-choose", label: "In a group…", edit: "groups" });
  }

  return out.slice(0, MAX_SUGGESTIONS);
}
