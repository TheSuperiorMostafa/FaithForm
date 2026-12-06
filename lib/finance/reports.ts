/**
 * Report math. Pure functions over aggregate ledger rows (signed cents,
 * debit positive), so every figure a pastor or board sees can be tested
 * without a database.
 *
 * Sign conventions in what these return: income and expenses are positive
 * numbers; a surplus is positive and a deficit negative.
 */

import type { Account, BudgetLineRow, Fund, TotalsRow } from "@/lib/finance/types";
import type { DateRange, Ymd } from "@/lib/finance/dates";
import { fiscalPeriodStart } from "@/lib/finance/dates";
import { CASH_SYSTEM_KEYS } from "@/lib/finance/chart";

export type Line = {
  accountId: string;
  name: string;
  code: string | null;
  actualCents: number;
  budgetCents: number;
  varianceCents: number;
  variancePct: number | null;
  /** True when the variance is good news (more income, less spending). */
  favorable: boolean;
};

export type CategoryBlock = Line & { lines: Line[] };

export type IncomeExpenseStatement = {
  range: DateRange;
  income: CategoryBlock[];
  expense: CategoryBlock[];
  totalIncome: Line;
  totalExpense: Line;
  net: { actualCents: number; budgetCents: number; varianceCents: number };
  hasBudget: boolean;
};

function inRange(month: Ymd, range: DateRange): boolean {
  return month >= `${range.from.slice(0, 7)}-01` && month <= range.to;
}

function makeLine(
  account: Pick<Account, "id" | "name" | "code" | "type">,
  actual: number,
  budget: number,
): Line {
  const variance = actual - budget;
  const income = account.type === "income";
  return {
    accountId: account.id,
    name: account.name,
    code: account.code,
    actualCents: actual,
    budgetCents: budget,
    varianceCents: variance,
    variancePct: budget ? (variance / budget) * 100 : null,
    favorable: income ? variance >= 0 : variance <= 0,
  };
}

/** Budget amounts for a date range: whole fiscal months inside it. */
export function budgetByAccount(
  lines: BudgetLineRow[],
  fiscalYear: number,
  startMonth: number,
  range: DateRange,
  filter?: { fundIds?: Set<string> },
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (filter?.fundIds && !filter.fundIds.has(line.fundId)) continue;
    const monthStart = fiscalPeriodStart(fiscalYear, startMonth, line.month);
    if (!inRange(monthStart, range)) continue;
    totals.set(line.accountId, (totals.get(line.accountId) ?? 0) + line.amountCents);
  }
  return totals;
}

/** Actual income/expense per account for a range (income positive). */
export function actualByAccount(
  rows: TotalsRow[],
  accounts: Map<string, Account>,
  range: DateRange,
  filter?: { fundIds?: Set<string>; ministryId?: string },
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (!inRange(row.month, range)) continue;
    if (filter?.fundIds && !filter.fundIds.has(row.fundId)) continue;
    if (filter?.ministryId && row.ministryId !== filter.ministryId) continue;
    const account = accounts.get(row.accountId);
    if (!account || (account.type !== "income" && account.type !== "expense")) continue;
    const amount = account.type === "income" ? -row.amountCents : row.amountCents;
    totals.set(row.accountId, (totals.get(row.accountId) ?? 0) + amount);
  }
  return totals;
}

/**
 * Income & Expense (Statement of Activities), budget vs actual, grouped by
 * category. Lines with neither actual nor budget are left out.
 */
export function incomeExpenseStatement(input: {
  accounts: Account[];
  actuals: Map<string, number>;
  budget: Map<string, number> | null;
  range: DateRange;
}): IncomeExpenseStatement {
  const { accounts, actuals, budget, range } = input;
  const byParent = new Map<string | null, Account[]>();
  for (const account of accounts) {
    const list = byParent.get(account.parentId) ?? [];
    list.push(account);
    byParent.set(account.parentId, list);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);

  function blocks(type: "income" | "expense"): CategoryBlock[] {
    const result: CategoryBlock[] = [];
    const categories = (byParent.get(null) ?? []).filter((a) => a.type === type && a.isCategory);
    // Postable accounts with no category still appear, under their own name.
    const orphans = accounts.filter((a) => a.type === type && !a.isCategory && !a.parentId);
    for (const category of categories) {
      const lines = (byParent.get(category.id) ?? [])
        .filter((a) => !a.isCategory)
        .map((a) => makeLine(a, actuals.get(a.id) ?? 0, budget?.get(a.id) ?? 0))
        .filter((l) => l.actualCents !== 0 || l.budgetCents !== 0);
      if (!lines.length) continue;
      const actual = lines.reduce((s, l) => s + l.actualCents, 0);
      const planned = lines.reduce((s, l) => s + l.budgetCents, 0);
      result.push({ ...makeLine(category, actual, planned), lines });
    }
    for (const account of orphans) {
      const line = makeLine(account, actuals.get(account.id) ?? 0, budget?.get(account.id) ?? 0);
      if (line.actualCents === 0 && line.budgetCents === 0) continue;
      result.push({ ...line, lines: [line] });
    }
    return result;
  }

  const income = blocks("income");
  const expense = blocks("expense");
  const sum = (list: CategoryBlock[], key: "actualCents" | "budgetCents") =>
    list.reduce((s, b) => s + b[key], 0);
  const totalIncome = makeLine(
    { id: "total-income", name: "Total income", code: null, type: "income" },
    sum(income, "actualCents"),
    sum(income, "budgetCents"),
  );
  const totalExpense = makeLine(
    { id: "total-expense", name: "Total expenses", code: null, type: "expense" },
    sum(expense, "actualCents"),
    sum(expense, "budgetCents"),
  );
  const netActual = totalIncome.actualCents - totalExpense.actualCents;
  const netBudget = totalIncome.budgetCents - totalExpense.budgetCents;
  return {
    range,
    income,
    expense,
    totalIncome,
    totalExpense,
    net: { actualCents: netActual, budgetCents: netBudget, varianceCents: netActual - netBudget },
    hasBudget: Boolean(budget && budget.size),
  };
}

// ---------------------------------------------------------------------------
// Fund balances
// ---------------------------------------------------------------------------

export type FundBalance = {
  fundId: string;
  name: string;
  restriction: Fund["restriction"];
  beginningCents: number;
  incomeCents: number;
  expenseCents: number;
  transfersCents: number;
  /** Opening balances and other net-asset adjustments inside the range. */
  adjustmentsCents: number;
  endingCents: number;
  /** Cash held for this fund at the end of the range. */
  cashCents: number;
};

/**
 * Beginning + income − expenses ± transfers (+ adjustments) = ending, for
 * every fund. `rows` must cover all time through `range.to`; rows before
 * `range.from` make up the beginning balance.
 */
export function fundBalances(input: {
  funds: Fund[];
  accounts: Account[];
  rows: TotalsRow[];
  range: DateRange;
}): FundBalance[] {
  const accounts = new Map(input.accounts.map((a) => [a.id, a]));
  const startMonth = `${input.range.from.slice(0, 7)}-01`;
  const map = new Map<string, FundBalance>();
  for (const fund of input.funds) {
    map.set(fund.id, {
      fundId: fund.id,
      name: fund.name,
      restriction: fund.restriction,
      beginningCents: 0,
      incomeCents: 0,
      expenseCents: 0,
      transfersCents: 0,
      adjustmentsCents: 0,
      endingCents: 0,
      cashCents: 0,
    });
  }
  for (const row of input.rows) {
    if (row.month > input.range.to) continue;
    const account = accounts.get(row.accountId);
    const balance = map.get(row.fundId);
    if (!account || !balance) continue;
    const isBalanceSheet = account.type === "asset" || account.type === "liability";
    if (isBalanceSheet && account.systemKey && CASH_SYSTEM_KEYS.includes(account.systemKey)) {
      balance.cashCents += row.amountCents;
    }
    if (row.month < startMonth) {
      if (isBalanceSheet) balance.beginningCents += row.amountCents;
      continue;
    }
    switch (account.type) {
      case "income":
        balance.incomeCents += -row.amountCents;
        break;
      case "expense":
        balance.expenseCents += row.amountCents;
        break;
      case "net_assets":
        if (account.systemKey === "interfund_transfers") balance.transfersCents += -row.amountCents;
        else balance.adjustmentsCents += -row.amountCents;
        break;
      default:
        break;
    }
  }
  for (const balance of map.values()) {
    balance.endingCents =
      balance.beginningCents +
      balance.incomeCents -
      balance.expenseCents +
      balance.transfersCents +
      balance.adjustmentsCents;
  }
  return [...map.values()];
}

// ---------------------------------------------------------------------------
// Balance sheet (Statement of Financial Position), as of a date
// ---------------------------------------------------------------------------

export type BalanceSheet = {
  asOf: Ymd;
  assets: { accountId: string; name: string; cents: number }[];
  liabilities: { accountId: string; name: string; cents: number }[];
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
  unrestrictedCents: number;
  restrictedCents: number;
  totalNetAssetsCents: number;
};

export function balanceSheet(input: {
  funds: Fund[];
  accounts: Account[];
  rows: TotalsRow[];
  asOf: Ymd;
}): BalanceSheet {
  const accounts = new Map(input.accounts.map((a) => [a.id, a]));
  const funds = new Map(input.funds.map((f) => [f.id, f]));
  const assetTotals = new Map<string, number>();
  const liabilityTotals = new Map<string, number>();
  let unrestricted = 0;
  let restricted = 0;
  for (const row of input.rows) {
    if (row.month > input.asOf) continue;
    const account = accounts.get(row.accountId);
    if (!account) continue;
    if (account.type === "asset") assetTotals.set(account.id, (assetTotals.get(account.id) ?? 0) + row.amountCents);
    if (account.type === "liability")
      liabilityTotals.set(account.id, (liabilityTotals.get(account.id) ?? 0) - row.amountCents);
    if (account.type === "asset" || account.type === "liability") {
      const fund = funds.get(row.fundId);
      if (fund?.restriction === "unrestricted") unrestricted += row.amountCents;
      else restricted += row.amountCents;
    }
  }
  const list = (totals: Map<string, number>) =>
    [...totals.entries()]
      .filter(([, cents]) => cents !== 0)
      .map(([id, cents]) => ({ accountId: id, name: accounts.get(id)?.name ?? "Account", cents }))
      .sort((a, b) => (accounts.get(a.accountId)?.sortOrder ?? 0) - (accounts.get(b.accountId)?.sortOrder ?? 0));
  const assets = list(assetTotals);
  const liabilities = list(liabilityTotals);
  const totalAssets = assets.reduce((s, a) => s + a.cents, 0);
  const totalLiabilities = liabilities.reduce((s, a) => s + a.cents, 0);
  return {
    asOf: input.asOf,
    assets,
    liabilities,
    totalAssetsCents: totalAssets,
    totalLiabilitiesCents: totalLiabilities,
    unrestrictedCents: unrestricted,
    restrictedCents: restricted,
    totalNetAssetsCents: unrestricted + restricted,
  };
}

// ---------------------------------------------------------------------------
// Overview helpers
// ---------------------------------------------------------------------------

/** Monthly income and expense totals for a trend line. */
export function monthlyTrend(
  rows: TotalsRow[],
  accounts: Account[],
  months: Ymd[],
): { month: Ymd; incomeCents: number; expenseCents: number }[] {
  const types = new Map(accounts.map((a) => [a.id, a.type]));
  const byMonth = new Map(months.map((m) => [m, { month: m, incomeCents: 0, expenseCents: 0 }]));
  for (const row of rows) {
    const point = byMonth.get(row.month);
    if (!point) continue;
    const type = types.get(row.accountId);
    if (type === "income") point.incomeCents += -row.amountCents;
    else if (type === "expense") point.expenseCents += row.amountCents;
  }
  return [...byMonth.values()];
}

/**
 * "Things to know" between board packets: plain rules, no guessing at
 * causes. Categories more than 10% over budget, and income behind budget.
 */
export function thingsToKnow(statement: IncomeExpenseStatement, limit = 3): string[] {
  const notes: { weight: number; text: string }[] = [];
  if (statement.hasBudget && statement.totalIncome.budgetCents > 0) {
    const pct = statement.totalIncome.variancePct ?? 0;
    if (pct <= -5) {
      notes.push({
        weight: Math.abs(pct) + 100,
        text: `Income is ${Math.round(Math.abs(pct))}% behind budget for the year so far.`,
      });
    } else if (pct >= 5) {
      notes.push({
        weight: pct,
        text: `Income is ${Math.round(pct)}% ahead of budget for the year so far.`,
      });
    }
  }
  for (const block of statement.expense) {
    if (block.budgetCents <= 0) continue;
    const pct = block.variancePct ?? 0;
    if (pct > 10) {
      notes.push({ weight: pct, text: `${block.name} is ${Math.round(pct)}% over budget.` });
    }
  }
  return notes
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .map((n) => n.text);
}
