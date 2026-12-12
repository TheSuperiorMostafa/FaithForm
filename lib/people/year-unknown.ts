/**
 * Birthdays and anniversaries whose year the church doesn't know.
 *
 * `members.birthdate` and `members.anniversary` are full dates, but churches
 * often only have "March 14". Those are stored in 1904: a leap year (so
 * February 29 is kept) inside the 1900-and-later range People accepts, and
 * older than any age FaithForm searches for. Code that reads the year (ages,
 * "12 years" on the calendar) checks `isYearUnknown` first.
 */
export const UNKNOWN_YEAR = 1904;

/** The last stored date that means "year unknown": dates on or before it carry no real year. */
export const UNKNOWN_YEAR_LAST_DATE = `${UNKNOWN_YEAR}-12-31`;

export function isYearUnknown(date: string | null | undefined): boolean {
  return typeof date === "string" && date.slice(0, 4) === String(UNKNOWN_YEAR);
}
