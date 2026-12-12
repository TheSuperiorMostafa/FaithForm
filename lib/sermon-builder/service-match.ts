/**
 * Which scheduled service a sermon belongs to, worked out from its date or
 * its title, so the slides can be linked without anyone choosing the service.
 * Pure (no database), so the rules are easy to test.
 *
 * The rules are deliberately cautious: a link is only suggested when exactly
 * one service fits. Two services that day (a 9am and an 11am), or a date
 * pointing one way and a title the other, means "ask a person", never guess.
 */

export type ServiceCandidate = {
  id: string;
  title: string;
  /** ISO timestamp of when the service starts. */
  starts_at: string;
};

export type ServiceMatch = {
  event: ServiceCandidate;
  reason: "date" | "title" | "date_and_title";
};

/** The service's calendar day (YYYY-MM-DD) in the church's own time zone. */
export function serviceLocalDate(startsAt: string, timeZone: string): string | null {
  const instant = new Date(startsAt);
  if (!Number.isFinite(instant.getTime())) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
  } catch {
    return null;
  }
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** "  Faith, Over FEAR! " and "faith over fear" are the same title. */
export function normalizeServiceTitle(title: string | null | undefined): string {
  return (title ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The one service this sermon fits, or null when none or more than one does.
 *
 * - A service that matches on both the date and the title wins outright, as
 *   long as it is the only one.
 * - Otherwise the date matches and the title matches are pooled; exactly one
 *   service in the pool is a match, anything else is ambiguous.
 */
export function pickServiceForSermon(input: {
  sermonTitle: string | null | undefined;
  /** The sermon's date, YYYY-MM-DD, or null when it has none. */
  sermonDate: string | null | undefined;
  events: ServiceCandidate[];
  timeZone: string;
}): ServiceMatch | null {
  const date = input.sermonDate && /^\d{4}-\d{2}-\d{2}$/.test(input.sermonDate) ? input.sermonDate : null;
  const title = normalizeServiceTitle(input.sermonTitle);

  const byDate = new Set<string>();
  const byTitle = new Set<string>();
  for (const event of input.events) {
    if (date && serviceLocalDate(event.starts_at, input.timeZone) === date) byDate.add(event.id);
    if (title && normalizeServiceTitle(event.title) === title) byTitle.add(event.id);
  }

  const find = (id: string) => input.events.find((event) => event.id === id)!;

  const both = [...byDate].filter((id) => byTitle.has(id));
  if (both.length === 1) return { event: find(both[0]!), reason: "date_and_title" };
  if (both.length > 1) return null;

  const pool = new Set([...byDate, ...byTitle]);
  if (pool.size !== 1) return null;
  const [id] = [...pool];
  return { event: find(id!), reason: byDate.has(id!) ? "date" : "title" };
}
