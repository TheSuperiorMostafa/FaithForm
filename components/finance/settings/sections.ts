/**
 * Finance settings panels, linkable as `/dashboard/finance/settings?section=<id>`.
 * Pure so the page, its loading state and the switcher share one list.
 */
export const SETTINGS_SECTIONS = [
  { value: "books", label: "Your books" },
  { value: "funds", label: "Funds" },
  { value: "lines", label: "Categories & lines" },
  { value: "ministries", label: "Ministries" },
  { value: "people", label: "People" },
  { value: "close", label: "Close the books" },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["value"];

export const DEFAULT_SETTINGS_SECTION: SettingsSection = "books";

export function resolveSettingsSection(value: string | string[] | undefined): SettingsSection {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase();
  const match = SETTINGS_SECTIONS.find((section) => section.value === raw);
  return match?.value ?? DEFAULT_SETTINGS_SECTION;
}

/** Panel headings, shared with the loading state so static text renders as real text there too. */
export const PANEL_COPY = {
  books: {
    title: "Your books",
    description: "How your books are kept: the fiscal year, the reconciled date the board sees, and bill timing.",
  },
  funds: {
    title: "Funds",
    description:
      "Every gift and expense belongs to a fund, so money given for a purpose is only spent on that purpose. These are the same funds givers choose in Giving.",
  },
  lines: {
    title: "Categories & lines",
    description:
      "Every gift and expense is recorded to a line, and lines are grouped into categories, like Utilities holding Electric and Water. Accountants call this the chart of accounts.",
  },
  ministries: {
    title: "Ministries",
    description:
      "Optional. Tag spending and budgets with a ministry, like Youth or Worship, to see what each one spends across all your lines.",
  },
  people: {
    title: "People",
    description:
      "Who on your team can open Finance, and what each person can do. Church admins are always treasurers.",
  },
  close: {
    title: "Close the books",
    description:
      "Close each month after you've matched it to the bank statement, so the board's numbers for it are final.",
  },
} as const;

/** "Your books" field labels and help, shared with the loading state. */
export const BOOKS_FIELDS = {
  fiscal: { label: "Fiscal year starts in", help: "Budgets and reports follow your fiscal year." },
  basis: {
    label: "How your books are kept",
    help: "Cash basis: money counts when it comes in or goes out, not when it's promised. Most churches keep their books this way.",
  },
  denomination: {
    label: "Denomination",
    help: "Used for denominational reports later. Changing it doesn't rename your existing lines.",
  },
  reconciled: {
    label: "Books reconciled through",
    help: "Set this once you've matched the bank statement through this date. It's printed on the board packet.",
  },
  horizon: {
    label: "Bills count as committed for the next",
    help: "Days ahead. Bills due in this window are taken out of Available to spend. 7 to 120.",
  },
  reminder: {
    label: "Remind about bills this many days before they're due",
    help: "0 means on the day it's due. Up to 30.",
  },
} as const;

export const PASTOR_GIVING_COPY = {
  label: "Pastor can see individual giving",
  help: "Finance reports always show totals, and donor names stay in Giving. When this is on, a pastor who can open Giving can also see who gave.",
} as const;

export const BALANCE_SHEET_COPY = {
  title: "Bank & balance sheet",
  description: "Bank accounts, money the church owes and net assets. FaithForm keeps most of these up to date on its own.",
} as const;

export const HISTORY_COPY = {
  title: "History",
  description: "The latest 100 changes to the books and these settings, with who made each one.",
} as const;
