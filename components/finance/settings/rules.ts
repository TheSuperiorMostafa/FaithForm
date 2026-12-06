import { addDays, addMonths, endOfMonth, startOfMonth, type Ymd } from "@/lib/finance/dates";
import type { Account, Fund, FundRestriction } from "@/lib/finance/types";

/**
 * Pure rules for Finance settings, shared by the page (to explain what can't
 * be done) and the server actions (to refuse it). No I/O here.
 */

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

export function monthName(month: number): string {
  return MONTH_NAMES[(month - 1 + 12) % 12] ?? "January";
}

// ---------------------------------------------------------------------------
// Categories & lines
// ---------------------------------------------------------------------------

type AccountLike = Pick<Account, "id" | "parentId" | "name" | "type" | "isCategory" | "isActive" | "systemKey" | "sortOrder">;

/** Why this line or category can't be turned off, or null when it can. */
export function deactivateBlock(account: AccountLike, accounts: AccountLike[]): string | null {
  if (account.systemKey) {
    return `FaithForm records to ${account.name} on its own (gifts, fees, bank activity or opening balances), so it stays on.`;
  }
  if (account.isCategory) {
    const activeLines = accounts.filter((a) => a.parentId === account.id && a.isActive);
    if (activeLines.length > 0) {
      return `Turn off the lines in ${account.name} first. ${activeLines.length === 1 ? "1 line is" : `${activeLines.length} lines are`} still on.`;
    }
  }
  return null;
}

/** Why this line can't be turned back on, or null when it can. */
export function reactivateBlock(account: AccountLike, accounts: AccountLike[]): string | null {
  if (!account.parentId) return null;
  const parent = accounts.find((a) => a.id === account.parentId);
  if (parent && !parent.isActive) return `Turn ${parent.name} back on first.`;
  return null;
}

/** Where a line is used. Any of these means it stays, so its history stays whole. */
export type AccountUsage = {
  ledgerEntries: boolean;
  budgetLines: boolean;
  bills: boolean;
  expenseSplits: boolean;
  /** Spending paid from this account (bank and card lines). */
  paidFrom?: boolean;
  /** Lines under this category, on or off. */
  childLines: boolean;
};

/** Why this line or category can't be deleted, or null when it can. */
export function deleteBlock(account: Pick<Account, "name" | "systemKey" | "isCategory">, usage: AccountUsage): string | null {
  if (account.systemKey) {
    return `FaithForm records to ${account.name} on its own, so it can't be deleted.`;
  }
  if (account.isCategory && usage.childLines) {
    return `${account.name} still holds lines. Delete or move them first, or turn the category off instead.`;
  }
  const off = "You can turn it off instead, and its history stays in your reports.";
  if (usage.ledgerEntries) return `${account.name} has amounts in the books, so it can't be deleted. ${off}`;
  if (usage.expenseSplits || usage.paidFrom) return `Spending is recorded to ${account.name}, so it can't be deleted. ${off}`;
  if (usage.bills) return `A bill uses ${account.name}, so it can't be deleted. Change the bill first, or turn the line off.`;
  if (usage.budgetLines) return `A budget uses ${account.name}, so it can't be deleted. ${off}`;
  return null;
}

/** Lines under the same category (or top-level categories of the same type), in display order. */
export function siblingsOf<T extends AccountLike>(account: T, accounts: T[]): T[] {
  return accounts
    .filter((a) =>
      account.parentId ? a.parentId === account.parentId : !a.parentId && a.type === account.type,
    )
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/**
 * New sort orders after moving one line up or down among its siblings, or
 * null when it is already at that end. Every sibling gets a clean, spaced
 * order so ties from seeding never make a move look like it did nothing.
 */
export function reorderedSiblings(
  account: AccountLike,
  accounts: AccountLike[],
  direction: "up" | "down",
): { id: string; sortOrder: number }[] | null {
  const siblings = siblingsOf(account, accounts);
  const index = siblings.findIndex((a) => a.id === account.id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= siblings.length) return null;
  const order = siblings.slice();
  [order[index], order[target]] = [order[target], order[index]];
  return order.map((a, i) => ({ id: a.id, sortOrder: (i + 1) * 10 }));
}

/** The sort order for a new line placed last among its siblings. */
export function nextSortOrder(siblings: Pick<Account, "sortOrder">[]): number {
  return siblings.reduce((max, a) => Math.max(max, a.sortOrder), 0) + 10;
}

// ---------------------------------------------------------------------------
// Funds
// ---------------------------------------------------------------------------

/** The main (default) fund takes undesignated gifts, so it stays unrestricted. */
export function restrictionBlock(fund: Pick<Fund, "name" | "isDefault">, next: FundRestriction): string | null {
  if (fund.isDefault && next !== "unrestricted") {
    return `${fund.name} is your main fund: gifts go there when no fund is chosen, so it stays available for anything.`;
  }
  return null;
}

export function fundDeactivateBlock(fund: Pick<Fund, "name" | "isDefault">, otherActiveFunds: number): string | null {
  if (fund.isDefault) {
    return `${fund.name} is your main fund, so it stays on. Choose a different main fund in Giving first.`;
  }
  if (otherActiveFunds < 1) return "You need at least one fund that's on.";
  return null;
}

/** Same rules as Giving's fund slugs: lowercase words joined by hyphens. */
export function slugifyFundName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** A slug not already used by this church: "building", "building-2", … */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, 80 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 70)}-${Date.now().toString(36)}`;
}

// ---------------------------------------------------------------------------
// Closing the books
// ---------------------------------------------------------------------------

export type NextClose = {
  /** Last day of the month that would be closed next. */
  periodEnd: Ymd;
  /** True once that month has ended in the church's time zone. */
  canClose: boolean;
};

/**
 * The next month to close: the month after the latest close, or the month the
 * books started in, or (with no start date) last month.
 */
export function nextMonthToClose(closedThrough: Ymd | null, booksStartDate: Ymd | null, today: Ymd): NextClose {
  let periodEnd: Ymd;
  if (closedThrough) periodEnd = endOfMonth(addDays(closedThrough, 1));
  else if (booksStartDate) periodEnd = endOfMonth(booksStartDate);
  else periodEnd = endOfMonth(addMonths(startOfMonth(today), -1));
  return { periodEnd, canClose: periodEnd < today };
}

export function isMonthEnd(value: Ymd): boolean {
  return endOfMonth(value) === value;
}
