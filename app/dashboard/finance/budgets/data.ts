import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Ymd } from "@/lib/finance/dates";
import type { Budget, BudgetLineRow, TotalsRow } from "@/lib/finance/types";

/**
 * Budget reads for the Budgets pages and actions. Callers have already
 * checked Finance access; every query is scoped to the caller's church.
 */

export type BudgetRecord = Budget & {
  /** Raw assumptions jsonb (read with readAssumptions / restoreBuilder). */
  rawAssumptions: unknown;
  amendsBudgetId: string | null;
  createdAt: string;
};

export type HousingAllowance = {
  id: string;
  fiscalYear: number;
  ministerName: string;
  amountCents: number;
  designatedOn: Ymd;
  minutesNote: string | null;
};

const BUDGET_COLUMNS =
  "id, fiscal_year, name, status, based_on, assumptions, amends_budget_id, adopted_at, adoption_note, created_at, updated_at";

function toBudget(row: Record<string, unknown>): BudgetRecord {
  return {
    id: row.id as string,
    fiscalYear: row.fiscal_year as number,
    name: row.name as string,
    status: row.status as Budget["status"],
    basedOn: row.based_on as Budget["basedOn"],
    assumptions: {},
    rawAssumptions: row.assumptions ?? {},
    amendsBudgetId: (row.amends_budget_id as string | null) ?? null,
    adoptedAt: (row.adopted_at as string | null) ?? null,
    adoptionNote: (row.adoption_note as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

/** Every budget for the church, newest year first, then adopted, proposed, draft, archived. */
export async function loadBudgets(admin: SupabaseClient, churchId: string): Promise<BudgetRecord[]> {
  const { data, error } = await admin
    .from("finance_budgets")
    .select(BUDGET_COLUMNS)
    .eq("church_id", churchId)
    .order("fiscal_year", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) throw error;
  const rank: Record<Budget["status"], number> = { adopted: 0, proposed: 1, draft: 2, archived: 3 };
  return (data ?? [])
    .map((row) => toBudget(row as Record<string, unknown>))
    .sort((a, b) => b.fiscalYear - a.fiscalYear || rank[a.status] - rank[b.status]);
}

export async function loadBudget(admin: SupabaseClient, churchId: string, budgetId: string): Promise<BudgetRecord | null> {
  const { data, error } = await admin
    .from("finance_budgets")
    .select(BUDGET_COLUMNS)
    .eq("church_id", churchId)
    .eq("id", budgetId)
    .maybeSingle();
  if (error) throw error;
  return data ? toBudget(data as Record<string, unknown>) : null;
}

const PAGE = 1000;

/**
 * Monthly lines for the given budgets. Paged: a budget of 80 lines is 960
 * rows, and the API returns at most 1,000 rows per request.
 */
export async function loadBudgetLines(
  admin: SupabaseClient,
  churchId: string,
  budgetIds: string[],
): Promise<Map<string, BudgetLineRow[]>> {
  const result = new Map<string, BudgetLineRow[]>(budgetIds.map((id) => [id, []]));
  if (!budgetIds.length) return result;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from("finance_budget_lines")
      .select("id, budget_id, account_id, fund_id, ministry_id, month, amount_cents")
      .eq("church_id", churchId)
      .in("budget_id", budgetIds)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      result.get(row.budget_id as string)?.push({
        accountId: row.account_id as string,
        fundId: row.fund_id as string,
        ministryId: (row.ministry_id as string | null) ?? null,
        month: row.month as number,
        amountCents: Number(row.amount_cents),
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return result;
}

/**
 * Ledger totals for a date range, like loadTotals, but paged: a year of
 * lines × funds × months can pass the API's 1,000-row cap.
 */
export async function loadTotalsPaged(
  admin: SupabaseClient,
  churchId: string,
  from: Ymd,
  to: Ymd,
): Promise<TotalsRow[]> {
  const rows: TotalsRow[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await admin
      .rpc("finance_account_totals", { p_church_id: churchId, p_from: from, p_to: to })
      .order("month")
      .order("account_id")
      .order("fund_id")
      .order("ministry_id", { nullsFirst: true })
      .range(start, start + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as Record<string, unknown>[];
    for (const row of page) {
      rows.push({
        accountId: row.account_id as string,
        fundId: row.fund_id as string,
        ministryId: (row.ministry_id as string | null) ?? null,
        month: row.month as Ymd,
        amountCents: Number(row.amount_cents),
      });
    }
    if (page.length < PAGE) break;
  }
  return rows;
}

export async function loadHousingAllowances(
  admin: SupabaseClient,
  churchId: string,
  fiscalYear: number,
): Promise<HousingAllowance[]> {
  const { data, error } = await admin
    .from("finance_housing_allowances")
    .select("id, fiscal_year, minister_name, amount_cents, designated_on, minutes_note")
    .eq("church_id", churchId)
    .eq("fiscal_year", fiscalYear)
    .order("designated_on", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    fiscalYear: row.fiscal_year as number,
    ministerName: row.minister_name as string,
    amountCents: Number(row.amount_cents),
    designatedOn: row.designated_on as Ymd,
    minutesNote: (row.minutes_note as string | null) ?? null,
  }));
}

/** The adopted date as a calendar date (adopted_at is midnight of the chosen day). */
export function adoptedOn(budget: Pick<Budget, "adoptedAt">): Ymd | null {
  return budget.adoptedAt ? budget.adoptedAt.slice(0, 10) : null;
}
