/**
 * Pure helpers for Spending: split arithmetic, vendor memory, the
 * restricted-fund guardrail (spec §6.8), list filters and bill schedules.
 * No I/O here, so the dialog and the server action agree, and the unit tests
 * cover them directly.
 */

import { nextDueAfter } from "@/lib/finance/bills";
import { addDays, addMonths, endOfMonth, startOfMonth, type DateRange, type Ymd } from "@/lib/finance/dates";
import { formatCents, parseDollarsToCents } from "@/lib/finance/money";
import type { Account, BillFrequency, Fund, TotalsRow, Vendor } from "@/lib/finance/types";

// ---------------------------------------------------------------------------
// Splits
// ---------------------------------------------------------------------------

export type SplitDraft = {
  accountId: string;
  fundId: string;
  ministryId: string;
  /** What the person typed, in dollars. */
  amount: string;
};

export type CleanSplit = {
  accountId: string;
  fundId: string;
  ministryId: string | null;
  amountCents: number;
};

/** Cents still to place: total minus the split rows typed so far (unparseable rows count as 0). */
export function splitRemaining(totalCents: number | null, splits: Pick<SplitDraft, "amount">[]): number {
  const placed = splits.reduce((sum, s) => sum + (parseDollarsToCents(s.amount) ?? 0), 0);
  return (totalCents ?? 0) - placed;
}

/** "$12.00 left to place", "$3.50 over the total", "Adds up". */
export function remainingLabel(remainingCents: number): string {
  if (remainingCents === 0) return "Adds up to the total";
  if (remainingCents > 0) return `${formatCents(remainingCents)} left to place`;
  return `${formatCents(-remainingCents)} over the total`;
}

export type SplitResult = { ok: true; splits: CleanSplit[] } | { ok: false; error: string };

/**
 * Checks split rows against the total: every row needs a line, a fund and an
 * amount above zero, and the rows must add up to the total exactly.
 */
export function validateSplits(totalCents: number | null, splits: SplitDraft[]): SplitResult {
  if (!totalCents || totalCents <= 0) return { ok: false, error: "Enter the amount, more than $0." };
  if (splits.length === 0) return { ok: false, error: "Choose a line for this expense." };
  if (splits.length > 50) return { ok: false, error: "Split it across 50 lines or fewer." };
  const clean: CleanSplit[] = [];
  for (const [index, split] of splits.entries()) {
    const label = splits.length > 1 ? `Row ${index + 1}: ` : "";
    if (!split.accountId) return { ok: false, error: `${label}Choose a line.` };
    if (!split.fundId) return { ok: false, error: `${label}Choose a fund.` };
    const cents = splits.length === 1 && !split.amount.trim() ? totalCents : parseDollarsToCents(split.amount);
    if (cents === null || cents <= 0) return { ok: false, error: `${label}Enter an amount more than $0.` };
    clean.push({ accountId: split.accountId, fundId: split.fundId, ministryId: split.ministryId || null, amountCents: cents });
  }
  const sum = clean.reduce((s, x) => s + x.amountCents, 0);
  if (sum !== totalCents) {
    const diff = totalCents - sum;
    return {
      ok: false,
      error:
        diff > 0
          ? `The rows add up to ${formatCents(sum)}. Place the other ${formatCents(diff)} so they match the total.`
          : `The rows add up to ${formatCents(sum)}, which is ${formatCents(-diff)} more than the total.`,
    };
  }
  return { ok: true, splits: clean };
}

// ---------------------------------------------------------------------------
// Vendor memory
// ---------------------------------------------------------------------------

/** The line to pre-fill for a vendor: its last-used line, if that line can still take expenses. */
export function vendorPrefillLine(
  vendor: Pick<Vendor, "defaultAccountId"> | null | undefined,
  accounts: Pick<Account, "id" | "type" | "isCategory" | "isActive">[],
): string | null {
  if (!vendor?.defaultAccountId) return null;
  const line = accounts.find((a) => a.id === vendor.defaultAccountId);
  if (!line || line.isCategory || !line.isActive || line.type !== "expense") return null;
  return line.id;
}

/** Case-insensitive, trimmed vendor match (the database's unique key is lower(btrim(name))). */
export function vendorKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function findVendorByName<T extends Pick<Vendor, "name">>(vendors: T[], name: string): T | null {
  const key = vendorKey(name);
  if (!key) return null;
  return vendors.find((v) => vendorKey(v.name) === key) ?? null;
}

// ---------------------------------------------------------------------------
// Restricted-fund guardrail (spec §6.8): warn, never block.
// ---------------------------------------------------------------------------

/**
 * Each fund's money on hand: the sum of its asset and liability rows over all
 * time (debit +). Funds with no rows are absent (treat as 0).
 */
export function fundCashFromTotals(
  totals: Pick<TotalsRow, "accountId" | "fundId" | "amountCents">[],
  accounts: Pick<Account, "id" | "type">[],
): Record<string, number> {
  const balanceSheet = new Set(accounts.filter((a) => a.type === "asset" || a.type === "liability").map((a) => a.id));
  const cash: Record<string, number> = {};
  for (const row of totals) {
    if (!balanceSheet.has(row.accountId)) continue;
    cash[row.fundId] = (cash[row.fundId] ?? 0) + row.amountCents;
  }
  return cash;
}

const STOP_WORDS = new Set(["fund", "the", "and", "of", "for", "a", "an", "&"]);

function significantWords(name: string): string[] {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

/**
 * Plain-language warnings for an expense about to be saved. Spending per fund
 * is grouped from the split rows so a split across funds is checked fund by fund.
 */
export function guardrailWarnings(input: {
  splits: { accountId: string; fundId: string; amountCents: number }[];
  funds: Pick<Fund, "id" | "name" | "restriction" | "isActive">[];
  accounts: Pick<Account, "id" | "name">[];
  fundCash: Record<string, number>;
}): string[] {
  const warnings: string[] = [];
  const perFund = new Map<string, number>();
  for (const split of input.splits) {
    if (!split.fundId || split.amountCents <= 0) continue;
    perFund.set(split.fundId, (perFund.get(split.fundId) ?? 0) + split.amountCents);
  }

  for (const [fundId, spend] of perFund) {
    const fund = input.funds.find((f) => f.id === fundId);
    if (!fund || fund.restriction === "unrestricted") continue;
    const before = input.fundCash[fundId] ?? 0;
    const after = before - spend;
    if (after < 0) {
      warnings.push(
        `${fund.name} has ${formatCents(Math.max(0, before))} on hand. This would leave it ${formatCents(-after)} short. Money set aside for a purpose shouldn't go below zero, so check the fund before you save.`,
      );
    }
  }

  const otherFunds = input.funds.filter((f) => f.isActive && f.restriction !== "unrestricted");
  const seen = new Set<string>();
  for (const split of input.splits) {
    const fund = input.funds.find((f) => f.id === split.fundId);
    if (!fund || fund.restriction !== "unrestricted") continue;
    const line = input.accounts.find((a) => a.id === split.accountId);
    if (!line) continue;
    const lineWords = new Set(significantWords(line.name));
    for (const other of otherFunds) {
      const key = `${line.id}:${other.id}`;
      if (seen.has(key)) continue;
      const words = significantWords(other.name);
      if (words.length && words.some((w) => lineWords.has(w))) {
        seen.add(key);
        warnings.push(
          `${line.name} is often paid from the ${other.name} fund. You chose ${fund.name}. That's fine if it's right; otherwise change the fund.`,
        );
      }
    }
  }
  return warnings;
}

// ---------------------------------------------------------------------------
// List filters (in the URL)
// ---------------------------------------------------------------------------

export const EXPENSE_RANGES = [
  { value: "month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All" },
] as const;

export type ExpenseRange = (typeof EXPENSE_RANGES)[number]["value"];

export type ExpenseFilters = {
  range: ExpenseRange;
  categoryId: string | null;
  fundId: string | null;
  vendorId: string | null;
  ministryId: string | null;
  missingReceipt: boolean;
  /** How many rows to show (25 at a time). */
  show: number;
};

export const EXPENSE_PAGE_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseExpenseFilters(query: Record<string, string | string[] | undefined>): ExpenseFilters {
  const range = one(query.range);
  const id = (key: string) => {
    const v = one(query[key]);
    return isUuid(v) ? v : null;
  };
  const show = Number.parseInt(one(query.show) ?? "", 10);
  return {
    range: EXPENSE_RANGES.some((r) => r.value === range) ? (range as ExpenseRange) : "all",
    categoryId: id("category"),
    fundId: id("fund"),
    vendorId: id("vendor"),
    ministryId: id("ministry"),
    missingReceipt: one(query.receipt) === "missing",
    show: Number.isFinite(show) && show > 0 ? Math.min(Math.ceil(show / EXPENSE_PAGE_SIZE) * EXPENSE_PAGE_SIZE, 1000) : EXPENSE_PAGE_SIZE,
  };
}

/** Back to query-string form; defaults are left out so URLs stay short. */
export function expenseFiltersToQuery(filters: Partial<ExpenseFilters>): string {
  const params = new URLSearchParams();
  if (filters.range && filters.range !== "all") params.set("range", filters.range);
  if (filters.categoryId) params.set("category", filters.categoryId);
  if (filters.fundId) params.set("fund", filters.fundId);
  if (filters.vendorId) params.set("vendor", filters.vendorId);
  if (filters.ministryId) params.set("ministry", filters.ministryId);
  if (filters.missingReceipt) params.set("receipt", "missing");
  if (filters.show && filters.show > EXPENSE_PAGE_SIZE) params.set("show", String(filters.show));
  return params.toString();
}

/** Calendar range for a preset in the church's "today". `all` has no bounds. */
export function expenseRangeDates(range: ExpenseRange, today: Ymd): DateRange | null {
  if (range === "month") return { from: startOfMonth(today), to: endOfMonth(today) };
  if (range === "last_month") {
    const from = addMonths(startOfMonth(today), -1);
    return { from, to: endOfMonth(from) };
  }
  if (range === "year") return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  return null;
}

// ---------------------------------------------------------------------------
// Bill schedules
// ---------------------------------------------------------------------------

/**
 * The next owed due date when a bill is created or its schedule is edited.
 *
 * - New bill: the first due date, or the first one from today on when the
 *   start is in the past (no backlog of overdue dates).
 * - Edited bill: counted from the anchor after the last paid or skipped date,
 *   so paid history stays paid. Without any, a due date that was already
 *   overdue stays owed.
 */
export function scheduleNextDue(input: {
  firstDueDate: Ymd;
  frequency: BillFrequency;
  endDate: Ymd | null;
  today: Ymd;
  lastSettled?: Ymd | null;
  previousNextDue?: Ymd | null;
}): Ymd | null {
  const yesterday = addDays(input.today, -1);
  let after = yesterday;
  if (input.lastSettled) after = input.lastSettled;
  else if (input.previousNextDue && input.previousNextDue < input.today) after = addDays(input.previousNextDue, -1);
  return nextDueAfter(input.firstDueDate, input.frequency, input.endDate, after);
}

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024;

export const RECEIPT_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
};

export const RECEIPT_ACCEPT = Object.keys(RECEIPT_TYPES).concat([".heic", ".pdf"]).join(",");

/** Browsers often report HEIC with an empty type: fall back to the extension. */
export function receiptMime(file: { type: string; name: string }): string | null {
  if (RECEIPT_TYPES[file.type]) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (!file.type || file.type === "application/octet-stream") {
    if (ext === "heic" || ext === "heif") return "image/heic";
    if (ext === "pdf") return "application/pdf";
    if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
  }
  if (file.type === "image/heif") return "image/heic";
  return null;
}

/** A sentence for a file that can't be a receipt, or null when it is fine. */
export function receiptProblem(file: { type: string; name: string; size: number }): string | null {
  if (!receiptMime(file)) return "Receipts can be a photo (JPG, PNG, WebP, HEIC) or a PDF.";
  if (file.size <= 0) return "That file is empty. Choose another.";
  if (file.size > RECEIPT_MAX_BYTES) return "Receipts must be 4MB or smaller.";
  return null;
}
