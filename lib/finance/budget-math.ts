/**
 * The budget builder's arithmetic (spec §6.4). Pure, so "last year +8% income
 * / +4% expense with salary locked" can be proven exact in a test.
 *
 * Precedence for each line's annual amount:
 *   1. a fixed amount the board set (lineAmounts)
 *   2. locked: the base amount, untouched by any percentage
 *   3. a line percentage (linePct)
 *   4. its category's percentage (categoryPct)
 *   5. the global income or expense percentage
 * Then the annual amount is spread over 12 fiscal months, evenly or by last
 * year's pattern, and the months always add back up to the annual figure.
 */

import { allocateCents } from "@/lib/finance/money";
import type { Account, BudgetAssumptions, BudgetLineRow } from "@/lib/finance/types";

export type BaseLine = {
  accountId: string;
  fundId: string;
  /** Starting annual amount (positive cents). */
  annualCents: number;
  /** Twelve fiscal-month amounts from last year, for seasonality. */
  pattern?: number[];
};

export type BuiltLine = {
  key: string;
  accountId: string;
  fundId: string;
  baseCents: number;
  annualCents: number;
  months: number[];
  rule: "fixed" | "locked" | "line" | "category" | "global";
};

export function lineKey(accountId: string, fundId: string): string {
  return `${accountId}:${fundId}`;
}

export function applyPercent(cents: number, pct: number): number {
  return Math.round((cents * (100 + pct)) / 100);
}

export function spreadAnnual(annualCents: number, pattern: number[] | undefined, mode: "even" | "prior_year"): number[] {
  const usable = mode === "prior_year" && pattern && pattern.length === 12 && pattern.some((v) => v > 0);
  return allocateCents(annualCents, usable ? pattern!.map((v) => Math.max(0, v)) : Array(12).fill(1));
}

export function buildBudget(input: {
  base: BaseLine[];
  accounts: Map<string, Account>;
  assumptions: BudgetAssumptions;
}): BuiltLine[] {
  const a = input.assumptions;
  const locked = new Set(a.locked ?? []);
  const seasonality = a.seasonality ?? "even";
  return input.base.map((line) => {
    const key = lineKey(line.accountId, line.fundId);
    const account = input.accounts.get(line.accountId);
    let annual: number;
    let rule: BuiltLine["rule"];
    const fixed = a.lineAmounts?.[key];
    if (fixed !== undefined) {
      annual = Math.max(0, Math.round(fixed));
      rule = "fixed";
    } else if (locked.has(key)) {
      annual = line.annualCents;
      rule = "locked";
    } else if (a.linePct?.[key] !== undefined) {
      annual = applyPercent(line.annualCents, a.linePct[key]);
      rule = "line";
    } else if (account?.parentId && a.categoryPct?.[account.parentId] !== undefined) {
      annual = applyPercent(line.annualCents, a.categoryPct[account.parentId]);
      rule = "category";
    } else {
      const pct = account?.type === "income" ? (a.incomePct ?? 0) : (a.expensePct ?? 0);
      annual = applyPercent(line.annualCents, pct);
      rule = "global";
    }
    annual = Math.max(0, annual);
    return {
      key,
      accountId: line.accountId,
      fundId: line.fundId,
      baseCents: line.annualCents,
      annualCents: annual,
      months: spreadAnnual(annual, line.pattern, seasonality),
      rule,
    };
  });
}

export function toBudgetRows(lines: BuiltLine[]): BudgetLineRow[] {
  return lines.flatMap((line) =>
    line.months.map((amountCents, i) => ({
      accountId: line.accountId,
      fundId: line.fundId,
      ministryId: null,
      month: i + 1,
      amountCents,
    })),
  );
}

/** Budgeted income − expenses for the year: the number at the top while editing. */
export function budgetSurplus(lines: BuiltLine[], accounts: Map<string, Account>): {
  incomeCents: number;
  expenseCents: number;
  surplusCents: number;
} {
  let income = 0;
  let expense = 0;
  for (const line of lines) {
    const type = accounts.get(line.accountId)?.type;
    if (type === "income") income += line.annualCents;
    else if (type === "expense") expense += line.annualCents;
  }
  return { incomeCents: income, expenseCents: expense, surplusCents: income - expense };
}

/** Rebuilds base lines from saved monthly rows (editing an existing draft). */
export function baseFromRows(rows: BudgetLineRow[]): BaseLine[] {
  const map = new Map<string, BaseLine>();
  for (const row of rows) {
    const key = lineKey(row.accountId, row.fundId);
    const line = map.get(key) ?? { accountId: row.accountId, fundId: row.fundId, annualCents: 0, pattern: Array(12).fill(0) };
    line.annualCents += row.amountCents;
    line.pattern![row.month - 1] += row.amountCents;
    map.set(key, line);
  }
  return [...map.values()];
}
