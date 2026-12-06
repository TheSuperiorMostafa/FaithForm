/**
 * Budget builder helpers around budget-math (pure, so they can be tested).
 *
 * - Where a new budget starts: last year's actuals, last year's budget, or blank.
 * - Which year a new budget is for, and its default name.
 * - What the saved assumptions hold. The builder saves the starting lines
 *   ("base") with the % rules, so reopening a draft shows last year's amounts
 *   and never applies a % twice.
 * - Rule wording, grouping by category, the housing allowance check, and the
 *   side-by-side compare.
 */

import { baseFromRows, buildBudget, lineKey, type BaseLine, type BuiltLine } from "@/lib/finance/budget-math";
import { fiscalLabel, fiscalPeriodOf, fiscalYearOf, type Ymd } from "@/lib/finance/dates";
import type { Account, BudgetAssumptions, BudgetLineRow, TotalsRow } from "@/lib/finance/types";

export type BudgetSource = "prior_actuals" | "prior_budget" | "blank";

/** finance_budgets.assumptions as the builder writes it: the % rules plus the starting lines. */
export type StoredAssumptions = BudgetAssumptions & { base?: BaseLine[] };

export const MAX_BUDGET_LINES = 600;
export const MAX_PERCENT = 1000;
export const MIN_PERCENT = -100;

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

function accountMap(accounts: Account[] | Map<string, Account>): Map<string, Account> {
  return accounts instanceof Map ? accounts : new Map(accounts.map((a) => [a.id, a]));
}

/** Income before expenses, then the chart's category order, then the line order. */
export function sortBase<T extends { accountId: string; fundId: string }>(
  lines: T[],
  accounts: Account[] | Map<string, Account>,
  fundOrder: string[] = [],
): T[] {
  const map = accountMap(accounts);
  const typeRank = (a: Account | undefined) => (a?.type === "income" ? 0 : a?.type === "expense" ? 1 : 2);
  const fundRank = (id: string) => {
    const i = fundOrder.indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...lines].sort((x, y) => {
    const ax = map.get(x.accountId);
    const ay = map.get(y.accountId);
    const px = ax?.parentId ? map.get(ax.parentId) : undefined;
    const py = ay?.parentId ? map.get(ay.parentId) : undefined;
    return (
      typeRank(ax) - typeRank(ay) ||
      (px?.sortOrder ?? -1) - (py?.sortOrder ?? -1) ||
      (px?.name ?? "").localeCompare(py?.name ?? "") ||
      (ax?.sortOrder ?? 0) - (ay?.sortOrder ?? 0) ||
      (ax?.name ?? "").localeCompare(ay?.name ?? "") ||
      fundRank(x.fundId) - fundRank(y.fundId) ||
      x.fundId.localeCompare(y.fundId)
    );
  });
}

// ---------------------------------------------------------------------------
// Where a budget starts
// ---------------------------------------------------------------------------

/**
 * Last year's actuals as starting lines: per line and fund, income is the
 * credit side (−amount) and spending the debit side (+amount). Balance-sheet
 * lines are ignored. Each line keeps its 12 fiscal-month pattern so a budget
 * can follow last year's seasons. Pass only the prior fiscal year's rows.
 */
export function baseFromActuals(
  totals: TotalsRow[],
  accounts: Account[] | Map<string, Account>,
  fiscalYearStartMonth: number,
): BaseLine[] {
  const map = accountMap(accounts);
  const lines = new Map<string, BaseLine & { pattern: number[] }>();
  for (const row of totals) {
    const account = map.get(row.accountId);
    if (!account || account.isCategory) continue;
    const sign = account.type === "income" ? -1 : account.type === "expense" ? 1 : 0;
    if (!sign) continue;
    const key = lineKey(row.accountId, row.fundId);
    const line = lines.get(key) ?? {
      accountId: row.accountId,
      fundId: row.fundId,
      annualCents: 0,
      pattern: Array<number>(12).fill(0),
    };
    line.pattern[fiscalPeriodOf(row.month, fiscalYearStartMonth) - 1] += sign * row.amountCents;
    lines.set(key, line);
  }
  const result: BaseLine[] = [];
  for (const line of lines.values()) {
    const annual = line.pattern.reduce((a, b) => a + b, 0);
    if (annual <= 0) continue;
    result.push({ ...line, annualCents: annual });
  }
  return sortBase(result, map);
}

/** Last year's adopted budget as starting lines (its months become the pattern). */
export function baseFromPriorBudget(rows: BudgetLineRow[], accounts: Account[] | Map<string, Account>): BaseLine[] {
  return sortBase(baseFromRows(rows), accounts);
}

/** Every active income and expense line at $0, in the General fund. */
export function blankBase(accounts: Account[], generalFundId: string): BaseLine[] {
  return sortBase(
    accounts
      .filter((a) => !a.isCategory && a.isActive && (a.type === "income" || a.type === "expense"))
      .map((a) => ({ accountId: a.id, fundId: generalFundId, annualCents: 0 })),
    accounts,
  );
}

/** The year a new budget is for: next year once we're in the last 3 months of this one. */
export function defaultBudgetYear(today: Ymd, fiscalYearStartMonth: number): number {
  const year = fiscalYearOf(today, fiscalYearStartMonth);
  return fiscalPeriodOf(today, fiscalYearStartMonth) >= 10 ? year + 1 : year;
}

/** The years offered when starting a budget: this one and next. */
export function budgetYearChoices(today: Ymd, fiscalYearStartMonth: number): number[] {
  const year = fiscalYearOf(today, fiscalYearStartMonth);
  return [year, year + 1];
}

export function defaultBudgetName(fiscalYear: number, fiscalYearStartMonth: number): string {
  return `${fiscalLabel(fiscalYear, fiscalYearStartMonth)} Budget`;
}

/** "2027 Budget (copy)", kept within the 80-character limit. */
export function suffixedName(name: string, suffix: string): string {
  const tail = ` (${suffix})`;
  const trimmed = name.trim();
  return trimmed.length + tail.length <= 80 ? `${trimmed}${tail}` : `${trimmed.slice(0, 80 - tail.length).trimEnd()}${tail}`;
}

// ---------------------------------------------------------------------------
// Saved assumptions
// ---------------------------------------------------------------------------

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function percentOrUndefined(value: unknown): number | undefined {
  const n = finiteNumber(value);
  return n !== undefined && n >= MIN_PERCENT && n <= MAX_PERCENT ? n : undefined;
}

function numberRecord(value: unknown, check: (n: unknown) => number | undefined): Record<string, number> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const n = check(raw);
    if (n !== undefined) out[key] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

function centsOrUndefined(value: unknown): number | undefined {
  const n = finiteNumber(value);
  return n !== undefined && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
}

/** Reads finance_budgets.assumptions leniently: anything malformed is dropped, never trusted. */
export function readAssumptions(raw: unknown): StoredAssumptions {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const out: StoredAssumptions = {};
  const incomePct = percentOrUndefined(value.incomePct);
  const expensePct = percentOrUndefined(value.expensePct);
  if (incomePct !== undefined) out.incomePct = incomePct;
  if (expensePct !== undefined) out.expensePct = expensePct;
  const categoryPct = numberRecord(value.categoryPct, percentOrUndefined);
  const linePct = numberRecord(value.linePct, percentOrUndefined);
  const lineAmounts = numberRecord(value.lineAmounts, centsOrUndefined);
  if (categoryPct) out.categoryPct = categoryPct;
  if (linePct) out.linePct = linePct;
  if (lineAmounts) out.lineAmounts = lineAmounts;
  if (Array.isArray(value.locked)) {
    const locked = value.locked.filter((k): k is string => typeof k === "string");
    if (locked.length) out.locked = locked;
  }
  if (value.seasonality === "even" || value.seasonality === "prior_year") out.seasonality = value.seasonality;
  if (Array.isArray(value.base)) {
    const base: BaseLine[] = [];
    for (const item of value.base) {
      if (!item || typeof item !== "object") continue;
      const line = item as Record<string, unknown>;
      const annual = centsOrUndefined(line.annualCents);
      if (typeof line.accountId !== "string" || typeof line.fundId !== "string" || annual === undefined) continue;
      const pattern =
        Array.isArray(line.pattern) && line.pattern.length === 12 && line.pattern.every((v) => Number.isSafeInteger(v))
          ? (line.pattern as number[])
          : undefined;
      base.push(pattern ? { accountId: line.accountId, fundId: line.fundId, annualCents: annual, pattern } : { accountId: line.accountId, fundId: line.fundId, annualCents: annual });
    }
    out.base = base;
  }
  return out;
}

/**
 * The builder's starting point for a saved budget. Budgets saved by the
 * builder carry their base; one without it (made elsewhere) starts from its
 * saved months as fixed lines, so nothing is re-applied.
 */
export function restoreBuilder(
  rawAssumptions: unknown,
  rows: BudgetLineRow[],
  accounts: Account[] | Map<string, Account>,
): { base: BaseLine[]; assumptions: BudgetAssumptions } {
  const stored = readAssumptions(rawAssumptions);
  const { base, ...assumptions } = stored;
  if (base) {
    // A saved line the base doesn't know (written by another tool) still shows, as a fixed amount.
    const known = new Set(base.map((l) => lineKey(l.accountId, l.fundId)));
    const extra = baseFromRows(rows).filter((l) => !known.has(lineKey(l.accountId, l.fundId)));
    if (!extra.length) return { base, assumptions };
    const lineAmounts = { ...(assumptions.lineAmounts ?? {}) };
    for (const line of extra) lineAmounts[lineKey(line.accountId, line.fundId)] = line.annualCents;
    return { base: sortBase([...base, ...extra], accounts), assumptions: { ...assumptions, lineAmounts } };
  }
  return { base: sortBase(baseFromRows(rows), accounts), assumptions: { seasonality: "prior_year" } };
}

/** Drops rules that point at lines no longer in the budget. */
export function pruneAssumptions(assumptions: BudgetAssumptions, base: BaseLine[]): BudgetAssumptions {
  const keys = new Set(base.map((l) => lineKey(l.accountId, l.fundId)));
  const keep = (record: Record<string, number> | undefined) => {
    if (!record) return undefined;
    const out = Object.fromEntries(Object.entries(record).filter(([k]) => keys.has(k)));
    return Object.keys(out).length ? out : undefined;
  };
  const out: BudgetAssumptions = { ...assumptions };
  const lineAmounts = keep(assumptions.lineAmounts);
  const linePct = keep(assumptions.linePct);
  const locked = (assumptions.locked ?? []).filter((k) => keys.has(k));
  if (lineAmounts) out.lineAmounts = lineAmounts;
  else delete out.lineAmounts;
  if (linePct) out.linePct = linePct;
  else delete out.linePct;
  if (locked.length) out.locked = [...new Set(locked)];
  else delete out.locked;
  return out;
}

/** Text from a % box: undefined when empty, null when it isn't a usable percent. */
export function parsePercent(text: string): number | null | undefined {
  const cleaned = text.replace(/[\s%+]/g, "").replace("−", "-");
  if (!cleaned) return undefined;
  if (!/^-?\d{1,4}(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n >= MIN_PERCENT && n <= MAX_PERCENT ? n : null;
}

/** "+8%", "−4%", "0%", "+2.5%". */
export function formatPct(value: number): string {
  const abs = Math.abs(value);
  const text = `${Number.isInteger(abs) ? abs : Number(abs.toFixed(2))}%`;
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

// ---------------------------------------------------------------------------
// Wording and grouping
// ---------------------------------------------------------------------------

/** Which rule set a line's amount, in plain words. */
export function ruleLabel(
  line: Pick<BuiltLine, "key" | "accountId" | "rule">,
  accounts: Account[] | Map<string, Account>,
  assumptions: BudgetAssumptions,
): string {
  const map = accountMap(accounts);
  const account = map.get(line.accountId);
  switch (line.rule) {
    case "fixed":
      return "Fixed by board";
    case "locked":
      return "Locked";
    case "line":
      return `${formatPct(assumptions.linePct?.[line.key] ?? 0)} (this line)`;
    case "category": {
      const category = account?.parentId ? map.get(account.parentId) : undefined;
      const pct = category ? (assumptions.categoryPct?.[category.id] ?? 0) : 0;
      return `${formatPct(pct)} (${category?.name ?? "this category"})`;
    }
    default: {
      const isIncome = account?.type === "income";
      const pct = (isIncome ? assumptions.incomePct : assumptions.expensePct) ?? 0;
      if (pct === 0) return "Same as last year";
      return `${formatPct(pct)} (all ${isIncome ? "income" : "expenses"})`;
    }
  }
}

export type LineGroup = {
  /** The category account id, or null for lines without one. */
  categoryId: string | null;
  name: string;
  type: "income" | "expense";
  lines: BuiltLine[];
  baseCents: number;
  annualCents: number;
};

/** Built lines grouped under their categories, income first. */
export function groupByCategory(lines: BuiltLine[], accounts: Account[] | Map<string, Account>): LineGroup[] {
  const map = accountMap(accounts);
  const groups = new Map<string, LineGroup>();
  for (const line of sortBase(lines, map)) {
    const account = map.get(line.accountId);
    const type = account?.type === "income" ? "income" : "expense";
    const category = account?.parentId ? map.get(account.parentId) : undefined;
    const id = category?.id ?? null;
    const groupKey = `${type}:${id ?? "none"}`;
    const group = groups.get(groupKey) ?? {
      categoryId: id,
      name: category?.name ?? (type === "income" ? "Other income" : "Other expenses"),
      type,
      lines: [],
      baseCents: 0,
      annualCents: 0,
    };
    group.lines.push(line);
    group.baseCents += line.baseCents;
    group.annualCents += line.annualCents;
    groups.set(groupKey, group);
  }
  return [...groups.values()];
}

export function isHousingAccount(account: Account | undefined): boolean {
  if (!account) return false;
  return account.reportTag === "pastor_housing" || /housing allowance/i.test(account.name);
}

/** The budgeted housing allowance (cents), for the "has your board designated it?" prompt. */
export function housingAllowanceBudgeted(lines: BuiltLine[], accounts: Account[] | Map<string, Account>): number {
  const map = accountMap(accounts);
  return lines.reduce((sum, line) => (isHousingAccount(map.get(line.accountId)) ? sum + line.annualCents : sum), 0);
}

// ---------------------------------------------------------------------------
// Totals and compare
// ---------------------------------------------------------------------------

export type BudgetTotals = { incomeCents: number; expenseCents: number; surplusCents: number };

/** Income, expenses and surplus for saved monthly rows. */
export function totalsFromRows(
  rows: Pick<BudgetLineRow, "accountId" | "amountCents">[],
  accounts: Account[] | Map<string, Account>,
): BudgetTotals {
  const map = accountMap(accounts);
  let income = 0;
  let expense = 0;
  for (const row of rows) {
    const type = map.get(row.accountId)?.type;
    if (type === "income") income += row.amountCents;
    else if (type === "expense") expense += row.amountCents;
  }
  return { incomeCents: income, expenseCents: expense, surplusCents: income - expense };
}

export type CompareLine = { key: string; accountId: string; fundId: string; aCents: number; bCents: number; diffCents: number };
export type CompareGroup = {
  categoryId: string | null;
  name: string;
  type: "income" | "expense";
  aCents: number;
  bCents: number;
  diffCents: number;
  lines: CompareLine[];
};

/** Two budgets side by side by category (difference = B − A), with each one's totals. */
export function compareBudgets(
  aRows: BudgetLineRow[],
  bRows: BudgetLineRow[],
  accounts: Account[] | Map<string, Account>,
): { groups: CompareGroup[]; a: BudgetTotals; b: BudgetTotals } {
  const map = accountMap(accounts);
  const annual = (rows: BudgetLineRow[]) => new Map(baseFromRows(rows).map((l) => [lineKey(l.accountId, l.fundId), l.annualCents]));
  const a = annual(aRows);
  const b = annual(bRows);
  const keys = new Set([...a.keys(), ...b.keys()]);
  const lines = sortBase(
    [...keys].map((key) => {
      const [accountId, fundId] = key.split(":");
      const aCents = a.get(key) ?? 0;
      const bCents = b.get(key) ?? 0;
      return { key, accountId, fundId, aCents, bCents, diffCents: bCents - aCents };
    }),
    map,
  ).filter((line) => {
    const type = map.get(line.accountId)?.type;
    return type === "income" || type === "expense";
  });
  const groups = new Map<string, CompareGroup>();
  for (const line of lines) {
    const account = map.get(line.accountId);
    const type = account?.type === "income" ? "income" : "expense";
    const category = account?.parentId ? map.get(account.parentId) : undefined;
    const groupKey = `${type}:${category?.id ?? "none"}`;
    const group = groups.get(groupKey) ?? {
      categoryId: category?.id ?? null,
      name: category?.name ?? (type === "income" ? "Other income" : "Other expenses"),
      type,
      aCents: 0,
      bCents: 0,
      diffCents: 0,
      lines: [],
    };
    group.lines.push(line);
    group.aCents += line.aCents;
    group.bCents += line.bCents;
    group.diffCents += line.diffCents;
    groups.set(groupKey, group);
  }
  return { groups: [...groups.values()], a: totalsFromRows(aRows, map), b: totalsFromRows(bRows, map) };
}

/** Builds and checks a budget in one step: what the builder saves. */
export function buildForSave(
  base: BaseLine[],
  assumptions: BudgetAssumptions,
  accounts: Account[] | Map<string, Account>,
): BuiltLine[] {
  return buildBudget({ base, accounts: accountMap(accounts), assumptions: pruneAssumptions(assumptions, base) });
}
