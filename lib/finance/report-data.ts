import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  addDays,
  endOfMonth,
  fiscalLabel,
  fiscalYearOf,
  formatDay,
  formatMonth,
  isYmd,
  presetRange,
  startOfMonth,
  type DateRange,
  type PeriodPreset,
  type Ymd,
} from "@/lib/finance/dates";
import {
  actualByAccount,
  balanceSheet,
  budgetByAccount,
  fundBalances,
  incomeExpenseStatement,
  type CategoryBlock,
  type FundBalance,
  type IncomeExpenseStatement,
  type Line,
} from "@/lib/finance/reports";
import { loadAccounts, loadFunds, loadMinistries, loadSettings } from "@/lib/finance/server";
import {
  PAYMENT_METHOD_LABELS,
  type Account,
  type BudgetLineRow,
  type FinanceSettings,
  type Fund,
  type FundRestriction,
  type Ministry,
  type PaymentMethod,
  type TotalsRow,
} from "@/lib/finance/types";

/**
 * One code path for every Finance report: the Reports page, the PDF and CSV
 * downloads and the board packet all load figures here. The pure builders
 * (`build*`) turn ledger aggregates into the plain, serialisable shapes the
 * tables, PDFs and spreadsheets draw; the loaders fetch and call them.
 *
 * Reports are aggregate only. Nothing here reads a donor or a gift.
 */

// ---------------------------------------------------------------------------
// Report query (shareable URL params)
// ---------------------------------------------------------------------------

export const REPORT_KINDS = ["income-expense", "fund-balances", "expense-detail", "balance-sheet"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_TITLES: Record<ReportKind, string> = {
  "income-expense": "Income & Expense",
  "fund-balances": "Fund Balances",
  "expense-detail": "Expense Detail",
  "balance-sheet": "Statement of Financial Position",
};

export const REPORT_SHORT_LABELS: Record<ReportKind, string> = {
  "income-expense": "Income & Expense",
  "fund-balances": "Fund Balances",
  "expense-detail": "Expense detail",
  "balance-sheet": "Balance Sheet",
};

export const PERIOD_PRESETS: readonly { value: PeriodPreset; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "ytd", label: "Year to date" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom range" },
];

export const EXPENSE_GROUPS = ["category", "vendor", "ministry"] as const;
export type ExpenseGroupBy = (typeof EXPENSE_GROUPS)[number];

export const EXPENSE_GROUP_LABELS: Record<ExpenseGroupBy, string> = {
  category: "Category",
  vendor: "Vendor",
  ministry: "Ministry",
};

export type ReportQuery = {
  report: ReportKind;
  preset: PeriodPreset;
  /** The month the period ends in, as its last day. */
  asOf: Ymd;
  /** The range the report covers. For the balance sheet, from = to = asOf. */
  range: DateRange;
  fundId: string | null;
  ministryId: string | null;
  groupBy: ExpenseGroupBy;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Custom ranges longer than this are cut to it, so a typo can't load decades. */
const MAX_CUSTOM_DAYS = 3 * 366;

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function param(source: ParamSource, key: string): string | null {
  if (source instanceof URLSearchParams) return source.get(key);
  const value = source[key];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * Reads report URL params, falling back to safe defaults for anything
 * missing or malformed (a shared link never errors, it just shows the
 * nearest sensible report).
 */
export function parseReportQuery(source: ParamSource, options: { today: Ymd; startMonth: number }): ReportQuery {
  const rawReport = param(source, "report");
  const report: ReportKind = (REPORT_KINDS as readonly string[]).includes(rawReport ?? "")
    ? (rawReport as ReportKind)
    : "income-expense";

  const rawPreset = param(source, "period");
  const preset: PeriodPreset = PERIOD_PRESETS.some((p) => p.value === rawPreset)
    ? (rawPreset as PeriodPreset)
    : report === "income-expense"
      ? "ytd"
      : "month";

  const rawAsOf = param(source, "asOf");
  const asOfStart = rawAsOf && /^\d{4}-\d{2}$/.test(rawAsOf) && isYmd(`${rawAsOf}-01`) ? `${rawAsOf}-01` : null;
  const asOf = endOfMonth(asOfStart ?? options.today);

  let range: DateRange;
  if (report === "balance-sheet") {
    range = { from: asOf, to: asOf };
  } else if (preset === "custom") {
    const from = param(source, "from");
    const to = param(source, "to");
    if (from && to && isYmd(from) && isYmd(to)) {
      const [a, b] = from <= to ? [from, to] : [to, from];
      const capped = addDays(a, MAX_CUSTOM_DAYS);
      range = { from: a, to: b > capped ? capped : b };
    } else {
      range = presetRange("ytd", asOf, options.startMonth);
    }
  } else {
    range = presetRange(preset, asOf, options.startMonth);
  }

  const fund = param(source, "fund");
  const ministry = param(source, "ministry");
  const rawGroup = param(source, "groupBy");
  return {
    report,
    preset: report === "balance-sheet" ? "month" : preset,
    asOf,
    range,
    fundId: fund && UUID.test(fund) ? fund.toLowerCase() : null,
    ministryId: ministry && UUID.test(ministry) ? ministry.toLowerCase() : null,
    groupBy: (EXPENSE_GROUPS as readonly string[]).includes(rawGroup ?? "") ? (rawGroup as ExpenseGroupBy) : "category",
  };
}

/** The URL params for a query: the inverse of parseReportQuery. */
export function reportQueryParams(query: ReportQuery): URLSearchParams {
  const params = new URLSearchParams();
  params.set("report", query.report);
  params.set("asOf", query.asOf.slice(0, 7));
  if (query.report !== "balance-sheet") params.set("period", query.preset);
  if (query.report !== "balance-sheet" && query.preset === "custom") {
    params.set("from", query.range.from);
    params.set("to", query.range.to);
  }
  if (query.report === "income-expense") {
    if (query.fundId) params.set("fund", query.fundId);
    if (query.ministryId) params.set("ministry", query.ministryId);
  }
  if (query.report === "expense-detail") params.set("groupBy", query.groupBy);
  return params;
}

/** "November 2026", "Jan 1 – Nov 30, 2026", "As of November 30, 2026". */
export function periodLabel(range: DateRange): string {
  if (range.from === range.to) return formatDay(range.to);
  if (range.from === startOfMonth(range.from) && range.to === endOfMonth(range.from)) return formatMonth(range.from);
  const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
  return `${formatDay(range.from, { withYear: !sameYear })} – ${formatDay(range.to)}`;
}

export function reportFileName(report: ReportKind, range: DateRange, extension: "pdf" | "csv"): string {
  const slug = report === "balance-sheet" ? "statement-of-financial-position" : report;
  const when = range.from === range.to ? `as-of-${range.to}` : `${range.from}-to-${range.to}`;
  return `${slug}-${when}.${extension}`;
}

// ---------------------------------------------------------------------------
// View shapes (serialisable; the UI, PDF, CSV and board packet draw these)
// ---------------------------------------------------------------------------

export type LineFigures = {
  key: string;
  name: string;
  actualCents: number;
  budgetCents: number;
  varianceCents: number;
  /** Rounded to one decimal; null when there is no budget to compare with. */
  variancePct: number | null;
  favorable: boolean;
};

export type CategoryFigures = LineFigures & { lines: LineFigures[] };

export type StatementFigures = {
  from: Ymd;
  to: Ymd;
  hasBudget: boolean;
  /** Why budget columns are hidden or partial, in plain words. */
  budgetNote: string | null;
  income: CategoryFigures[];
  expense: CategoryFigures[];
  totalIncome: LineFigures;
  totalExpense: LineFigures;
  net: { actualCents: number; budgetCents: number; varianceCents: number };
};

export type FundRowFigures = {
  key: string;
  name: string;
  restriction: FundRestriction;
  beginningCents: number;
  incomeCents: number;
  expenseCents: number;
  transfersCents: number;
  adjustmentsCents: number;
  endingCents: number;
};

export type FundTotals = Omit<FundRowFigures, "key" | "name" | "restriction">;

export type FundBalancesFigures = {
  from: Ymd;
  to: Ymd;
  funds: FundRowFigures[];
  /** Show the "Opening balances & adjustments" column only when it has something. */
  showAdjustments: boolean;
  total: FundTotals;
  /** Unrestricted funds. */
  available: FundTotals;
  /** Board-designated and donor-restricted funds. */
  setAside: FundTotals;
};

export type BalanceSheetFigures = {
  asOf: Ymd;
  assets: { key: string; name: string; cents: number }[];
  liabilities: { key: string; name: string; cents: number }[];
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  unrestrictedCents: number;
  restrictedCents: number;
  totalNetAssetsCents: number;
};

export type ExpenseDetailRow = {
  expenseId: string;
  /** Unique per split. */
  key: string;
  date: Ymd;
  vendor: string | null;
  description: string | null;
  line: string;
  category: string;
  fund: string;
  ministry: string | null;
  method: string;
  checkNumber: string | null;
  amountCents: number;
  hasReceipt: boolean;
  isVoid: boolean;
};

export type ExpenseDetailGroup = { key: string; name: string; totalCents: number; rows: ExpenseDetailRow[] };

export type ExpenseDetailFigures = {
  from: Ymd;
  to: Ymd;
  groupBy: ExpenseGroupBy;
  groups: ExpenseDetailGroup[];
  /** Posted expenses only; voids are listed struck through and not counted. */
  totalCents: number;
  expenseCount: number;
  voidCount: number;
  missingReceiptCount: number;
};

export type ReportResult =
  | { kind: "income-expense"; data: StatementFigures; filters: { fund: string | null; ministry: string | null } }
  | { kind: "fund-balances"; data: FundBalancesFigures }
  | { kind: "expense-detail"; data: ExpenseDetailFigures }
  | { kind: "balance-sheet"; data: BalanceSheetFigures };

// ---------------------------------------------------------------------------
// Pure builders
// ---------------------------------------------------------------------------

function round1(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 10) / 10;
}

function lineFigures(line: Line): LineFigures {
  return {
    key: line.accountId,
    name: line.name,
    actualCents: line.actualCents,
    budgetCents: line.budgetCents,
    varianceCents: line.varianceCents,
    variancePct: round1(line.variancePct),
    favorable: line.favorable,
  };
}

function categoryFigures(block: CategoryBlock): CategoryFigures {
  return { ...lineFigures(block), lines: block.lines.map(lineFigures) };
}

export function statementFigures(statement: IncomeExpenseStatement, budgetNote: string | null): StatementFigures {
  return {
    from: statement.range.from,
    to: statement.range.to,
    hasBudget: statement.hasBudget,
    budgetNote,
    income: statement.income.map(categoryFigures),
    expense: statement.expense.map(categoryFigures),
    totalIncome: lineFigures(statement.totalIncome),
    totalExpense: lineFigures(statement.totalExpense),
    net: { ...statement.net },
  };
}

export type AdoptedBudget = { fiscalYear: number; lines: BudgetLineRow[] };

/** Fiscal years a range touches, in order. */
export function fiscalYearsIn(range: DateRange, startMonth: number): number[] {
  const first = fiscalYearOf(range.from, startMonth);
  const last = fiscalYearOf(range.to, startMonth);
  const years: number[] = [];
  for (let year = first; year <= last; year++) years.push(year);
  return years;
}

/**
 * The budget for a range that may span fiscal years: each year's adopted
 * lines for the months inside the range, summed. Null when no year in the
 * range has an adopted budget.
 */
export function budgetAcrossYears(
  budgets: AdoptedBudget[],
  startMonth: number,
  range: DateRange,
  filter: { fundIds?: Set<string>; ministryId?: string | null } = {},
): Map<string, number> | null {
  if (!budgets.length) return null;
  const total = new Map<string, number>();
  for (const budget of budgets) {
    const lines = filter.ministryId ? budget.lines.filter((l) => l.ministryId === filter.ministryId) : budget.lines;
    const part = budgetByAccount(lines, budget.fiscalYear, startMonth, range, { fundIds: filter.fundIds });
    for (const [accountId, cents] of part) total.set(accountId, (total.get(accountId) ?? 0) + cents);
  }
  return total;
}

export function buildIncomeExpense(input: {
  accounts: Account[];
  rows: TotalsRow[];
  budgets: AdoptedBudget[];
  startMonth: number;
  range: DateRange;
  fundId?: string | null;
  ministryId?: string | null;
}): { statement: IncomeExpenseStatement; figures: StatementFigures } {
  const { accounts, rows, budgets, startMonth, range } = input;
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const fundIds = input.fundId ? new Set([input.fundId]) : undefined;
  const actuals = actualByAccount(rows, accountMap, range, { fundIds, ministryId: input.ministryId ?? undefined });
  const years = fiscalYearsIn(range, startMonth);
  const inRange = budgets.filter((b) => years.includes(b.fiscalYear));
  const budget = budgetAcrossYears(inRange, startMonth, range, { fundIds, ministryId: input.ministryId });
  const statement = incomeExpenseStatement({ accounts, actuals, budget, range });

  const label = (year: number) => fiscalLabel(year, startMonth);
  const missing = years.filter((y) => !inRange.some((b) => b.fiscalYear === y));
  let note: string | null = null;
  if (!inRange.length) {
    note = `No adopted budget for ${missing.map(label).join(" or ")}: showing actuals only.`;
  } else if (!statement.hasBudget && input.ministryId) {
    note = "The budget isn't split by this ministry: showing actuals only.";
  } else if (!statement.hasBudget) {
    note = "Nothing is budgeted for this selection: showing actuals only.";
  } else if (missing.length) {
    note = `No adopted budget for ${missing.map(label).join(" or ")}: months in that year show no budget.`;
  }
  return { statement, figures: statementFigures(statement, note) };
}

const ZERO_TOTALS: FundTotals = {
  beginningCents: 0,
  incomeCents: 0,
  expenseCents: 0,
  transfersCents: 0,
  adjustmentsCents: 0,
  endingCents: 0,
};

function addTotals(a: FundTotals, b: FundTotals): FundTotals {
  return {
    beginningCents: a.beginningCents + b.beginningCents,
    incomeCents: a.incomeCents + b.incomeCents,
    expenseCents: a.expenseCents + b.expenseCents,
    transfersCents: a.transfersCents + b.transfersCents,
    adjustmentsCents: a.adjustmentsCents + b.adjustmentsCents,
    endingCents: a.endingCents + b.endingCents,
  };
}

function fundRow(balance: FundBalance): FundRowFigures {
  return {
    key: balance.fundId,
    name: balance.name,
    restriction: balance.restriction,
    beginningCents: balance.beginningCents,
    incomeCents: balance.incomeCents,
    expenseCents: balance.expenseCents,
    transfersCents: balance.transfersCents,
    adjustmentsCents: balance.adjustmentsCents,
    endingCents: balance.endingCents,
  };
}

/** `rows` must cover all history through range.to (fund balances need it). */
export function buildFundBalances(input: {
  funds: Fund[];
  accounts: Account[];
  rows: TotalsRow[];
  range: DateRange;
}): FundBalancesFigures {
  const balances = fundBalances(input);
  const active = new Map(input.funds.map((f) => [f.id, f.isActive]));
  const order = new Map(input.funds.map((f, i) => [f.id, i]));
  const funds = balances
    .map(fundRow)
    .filter(
      (f) =>
        active.get(f.key) ||
        f.beginningCents ||
        f.incomeCents ||
        f.expenseCents ||
        f.transfersCents ||
        f.adjustmentsCents ||
        f.endingCents,
    )
    .sort((a, b) => {
      const ra = a.restriction === "unrestricted" ? 0 : 1;
      const rb = b.restriction === "unrestricted" ? 0 : 1;
      return ra - rb || (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0);
    });
  let total = ZERO_TOTALS;
  let available = ZERO_TOTALS;
  let setAside = ZERO_TOTALS;
  for (const fund of funds) {
    total = addTotals(total, fund);
    if (fund.restriction === "unrestricted") available = addTotals(available, fund);
    else setAside = addTotals(setAside, fund);
  }
  return {
    from: input.range.from,
    to: input.range.to,
    funds,
    showAdjustments: funds.some((f) => f.adjustmentsCents !== 0),
    total,
    available,
    setAside,
  };
}

export function buildBalanceSheet(input: {
  funds: Fund[];
  accounts: Account[];
  rows: TotalsRow[];
  asOf: Ymd;
}): BalanceSheetFigures {
  const sheet = balanceSheet(input);
  return {
    asOf: sheet.asOf,
    assets: sheet.assets.map((a) => ({ key: a.accountId, name: a.name, cents: a.cents })),
    liabilities: sheet.liabilities.map((a) => ({ key: a.accountId, name: a.name, cents: a.cents })),
    totalAssetsCents: sheet.totalAssetsCents,
    totalLiabilitiesCents: sheet.totalLiabilitiesCents,
    unrestrictedCents: sheet.unrestrictedCents,
    restrictedCents: sheet.restrictedCents,
    totalNetAssetsCents: sheet.totalNetAssetsCents,
  };
}

/** Groups split-level expense rows; voids are listed but never counted. */
export function groupExpenseDetail(
  rows: ExpenseDetailRow[],
  groupBy: ExpenseGroupBy,
  range: DateRange,
): ExpenseDetailFigures {
  const groups = new Map<string, ExpenseDetailGroup>();
  const nameFor = (row: ExpenseDetailRow): string => {
    if (groupBy === "vendor") return row.vendor ?? "No vendor";
    if (groupBy === "ministry") return row.ministry ?? "No ministry";
    return row.category;
  };
  for (const row of rows) {
    const name = nameFor(row);
    const key = name.toLowerCase();
    const group = groups.get(key) ?? { key, name, totalCents: 0, rows: [] };
    group.rows.push(row);
    if (!row.isVoid) group.totalCents += row.amountCents;
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort((a, b) => {
    const noneA = a.name.startsWith("No ") ? 1 : 0;
    const noneB = b.name.startsWith("No ") ? 1 : 0;
    return noneA - noneB || b.totalCents - a.totalCents || a.name.localeCompare(b.name);
  });
  for (const group of sorted) {
    group.rows.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  }
  const posted = new Set(rows.filter((r) => !r.isVoid).map((r) => r.expenseId));
  const voided = new Set(rows.filter((r) => r.isVoid).map((r) => r.expenseId));
  const missing = new Set(rows.filter((r) => !r.isVoid && !r.hasReceipt).map((r) => r.expenseId));
  return {
    from: range.from,
    to: range.to,
    groupBy,
    groups: sorted,
    totalCents: sorted.reduce((s, g) => s + g.totalCents, 0),
    expenseCount: posted.size,
    voidCount: voided.size,
    missingReceiptCount: missing.size,
  };
}

// ---------------------------------------------------------------------------
// Loaders (server)
// ---------------------------------------------------------------------------

export type ReportBooks = {
  settings: FinanceSettings | null;
  accounts: Account[];
  funds: Fund[];
  ministries: Ministry[];
};

export async function loadReportBooks(admin: SupabaseClient, churchId: string): Promise<ReportBooks> {
  const [settings, accounts, funds, ministries] = await Promise.all([
    loadSettings(admin, churchId),
    loadAccounts(admin, churchId),
    loadFunds(admin, churchId),
    loadMinistries(admin, churchId),
  ]);
  return { settings, accounts, funds, ministries };
}

const PAGE = 1000;

/** Every row of a query, a page at a time (the API caps a response at 1,000 rows). */
async function pageAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw error;
    const page = data ?? [];
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

/**
 * Ledger aggregates, all pages. Ordered so paging is stable. (Same data as
 * `loadTotals`, which reads only the first page.)
 */
export async function loadAllTotals(
  admin: SupabaseClient,
  churchId: string,
  from: Ymd | null,
  to: Ymd | null,
): Promise<TotalsRow[]> {
  const rows = await pageAll<Record<string, unknown>>((a, b) =>
    admin
      .rpc("finance_account_totals", { p_church_id: churchId, p_from: from, p_to: to })
      .order("month")
      .order("account_id")
      .order("fund_id")
      .order("ministry_id", { nullsFirst: true })
      .range(a, b),
  );
  return rows.map((row) => ({
    accountId: row.account_id as string,
    fundId: row.fund_id as string,
    ministryId: (row.ministry_id as string | null) ?? null,
    month: row.month as Ymd,
    amountCents: Number(row.amount_cents),
  }));
}

export async function loadAdoptedBudgets(
  admin: SupabaseClient,
  churchId: string,
  fiscalYears: number[],
): Promise<AdoptedBudget[]> {
  if (!fiscalYears.length) return [];
  const { data, error } = await admin
    .from("finance_budgets")
    .select("id, fiscal_year")
    .eq("church_id", churchId)
    .eq("status", "adopted")
    .in("fiscal_year", fiscalYears);
  if (error) throw error;
  const budgets = data ?? [];
  if (!budgets.length) return [];
  const lines = await pageAll<Record<string, unknown>>((a, b) =>
    admin
      .from("finance_budget_lines")
      .select("budget_id, account_id, fund_id, ministry_id, month, amount_cents")
      .eq("church_id", churchId)
      .in(
        "budget_id",
        budgets.map((budget) => budget.id as string),
      )
      .order("id")
      .range(a, b),
  );
  return budgets.map((budget) => ({
    fiscalYear: budget.fiscal_year as number,
    lines: lines
      .filter((line) => line.budget_id === budget.id)
      .map((line) => ({
        accountId: line.account_id as string,
        fundId: line.fund_id as string,
        ministryId: (line.ministry_id as string | null) ?? null,
        month: line.month as number,
        amountCents: Number(line.amount_cents),
      })),
  }));
}

function startMonthOf(books: ReportBooks): number {
  return books.settings?.fiscalYearStartMonth ?? 1;
}

export async function loadIncomeExpense(
  admin: SupabaseClient,
  churchId: string,
  books: ReportBooks,
  range: DateRange,
  filters: { fundId?: string | null; ministryId?: string | null } = {},
): Promise<StatementFigures> {
  const startMonth = startMonthOf(books);
  const [rows, budgets] = await Promise.all([
    loadAllTotals(admin, churchId, startOfMonth(range.from), range.to),
    loadAdoptedBudgets(admin, churchId, fiscalYearsIn(range, startMonth)),
  ]);
  return buildIncomeExpense({
    accounts: books.accounts,
    rows,
    budgets,
    startMonth,
    range,
    fundId: filters.fundId,
    ministryId: filters.ministryId,
  }).figures;
}

export async function loadFundBalances(
  admin: SupabaseClient,
  churchId: string,
  books: ReportBooks,
  range: DateRange,
): Promise<FundBalancesFigures> {
  const rows = await loadAllTotals(admin, churchId, null, range.to);
  return buildFundBalances({ funds: books.funds, accounts: books.accounts, rows, range });
}

export async function loadBalanceSheet(
  admin: SupabaseClient,
  churchId: string,
  books: ReportBooks,
  asOf: Ymd,
): Promise<BalanceSheetFigures> {
  const rows = await loadAllTotals(admin, churchId, null, asOf);
  return buildBalanceSheet({ funds: books.funds, accounts: books.accounts, rows, asOf });
}

export async function loadExpenseDetail(
  admin: SupabaseClient,
  churchId: string,
  books: ReportBooks,
  range: DateRange,
  groupBy: ExpenseGroupBy,
): Promise<ExpenseDetailFigures> {
  const expenses = await pageAll<Record<string, unknown>>((a, b) =>
    admin
      .from("finance_expenses")
      .select(
        "id, expense_date, description, payment_method, check_number, status, finance_vendors(name), finance_expense_splits(id, account_id, fund_id, ministry_id, amount_cents)",
      )
      .eq("church_id", churchId)
      .in("status", ["posted", "void"])
      .gte("expense_date", range.from)
      .lte("expense_date", range.to)
      .order("expense_date")
      .order("id")
      .range(a, b),
  );

  const receipts = new Set<string>();
  const ids = expenses.map((e) => e.id as string);
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await admin
      .from("finance_attachments")
      .select("owner_id")
      .eq("church_id", churchId)
      .eq("owner_type", "expense")
      .in("owner_id", ids.slice(i, i + 300));
    if (error) throw error;
    for (const row of data ?? []) receipts.add(row.owner_id as string);
  }

  const accounts = new Map(books.accounts.map((a) => [a.id, a]));
  const funds = new Map(books.funds.map((f) => [f.id, f.name]));
  const ministries = new Map(books.ministries.map((m) => [m.id, m.name]));
  const rows: ExpenseDetailRow[] = [];
  for (const expense of expenses) {
    const vendorRel = expense.finance_vendors as { name: string } | { name: string }[] | null;
    const vendor = Array.isArray(vendorRel) ? (vendorRel[0]?.name ?? null) : (vendorRel?.name ?? null);
    const splits = (expense.finance_expense_splits as Record<string, unknown>[] | null) ?? [];
    const method = PAYMENT_METHOD_LABELS[expense.payment_method as PaymentMethod] ?? "Other";
    for (const split of splits) {
      const account = accounts.get(split.account_id as string);
      const category = account?.parentId ? accounts.get(account.parentId) : null;
      rows.push({
        expenseId: expense.id as string,
        key: split.id as string,
        date: expense.expense_date as Ymd,
        vendor,
        description: (expense.description as string | null) ?? null,
        line: account?.name ?? "Line",
        category: category?.name ?? account?.name ?? "Uncategorized",
        fund: funds.get(split.fund_id as string) ?? "Fund",
        ministry: split.ministry_id ? (ministries.get(split.ministry_id as string) ?? null) : null,
        method,
        checkNumber: (expense.check_number as string | null) ?? null,
        amountCents: Number(split.amount_cents),
        hasReceipt: receipts.has(expense.id as string),
        isVoid: expense.status === "void",
      });
    }
  }
  return groupExpenseDetail(rows, groupBy, range);
}

/** The figures for one report query. */
export async function loadReport(
  admin: SupabaseClient,
  churchId: string,
  books: ReportBooks,
  query: ReportQuery,
): Promise<ReportResult> {
  switch (query.report) {
    case "fund-balances":
      return { kind: "fund-balances", data: await loadFundBalances(admin, churchId, books, query.range) };
    case "expense-detail":
      return {
        kind: "expense-detail",
        data: await loadExpenseDetail(admin, churchId, books, query.range, query.groupBy),
      };
    case "balance-sheet":
      return { kind: "balance-sheet", data: await loadBalanceSheet(admin, churchId, books, query.asOf) };
    default: {
      const fund = query.fundId ? books.funds.find((f) => f.id === query.fundId) : null;
      const ministry = query.ministryId ? books.ministries.find((m) => m.id === query.ministryId) : null;
      return {
        kind: "income-expense",
        data: await loadIncomeExpense(admin, churchId, books, query.range, {
          fundId: fund?.id ?? null,
          ministryId: ministry?.id ?? null,
        }),
        filters: { fund: fund?.name ?? null, ministry: ministry?.name ?? null },
      };
    }
  }
}

/** The subtitle a report prints under its title. */
export function reportSubtitle(result: ReportResult): string {
  if (result.kind === "balance-sheet") return `As of ${formatDay(result.data.asOf)}`;
  const range = { from: result.data.from, to: result.data.to };
  const parts = [periodLabel(range)];
  if (result.kind === "income-expense") {
    if (result.filters.fund) parts.push(result.filters.fund);
    if (result.filters.ministry) parts.push(result.filters.ministry);
  }
  if (result.kind === "expense-detail") parts.push(`By ${EXPENSE_GROUP_LABELS[result.data.groupBy].toLowerCase()}`);
  return parts.join(" · ");
}

export const CASH_BASIS_NOTE = "Cash basis: income when received, expenses when paid.";
