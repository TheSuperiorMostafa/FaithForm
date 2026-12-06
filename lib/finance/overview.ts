import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { committedBills, type Committed } from "@/lib/finance/bills";
import { CASH_SYSTEM_KEYS } from "@/lib/finance/chart";
import {
  addDays,
  addMonths,
  endOfMonth,
  fiscalYearOf,
  fiscalYearRange,
  monthsIn,
  startOfMonth,
  todayIn,
  type DateRange,
  type Ymd,
} from "@/lib/finance/dates";
import {
  actualByAccount,
  budgetByAccount,
  fundBalances,
  incomeExpenseStatement,
  monthlyTrend,
  thingsToKnow,
  type FundBalance,
  type IncomeExpenseStatement,
} from "@/lib/finance/reports";
import { loadBills, loadBooks, loadClosedThrough, loadTotals, systemAccount, type FinanceContext } from "@/lib/finance/server";
import type { BudgetLineRow, FinanceSettings } from "@/lib/finance/types";

export type OverviewData = {
  settings: FinanceSettings;
  today: Ymd;
  fiscalYear: number;
  ytd: DateRange;
  unrestrictedCashCents: number;
  setAsideCashCents: number;
  undepositedCents: number;
  committed: Committed;
  availableCents: number;
  statement: IncomeExpenseStatement;
  budgetName: string | null;
  trend: { month: Ymd; incomeCents: number; expenseCents: number }[];
  notes: string[];
  funds: FundBalance[];
  missingReceipts: number;
  closedThrough: Ymd | null;
  latestPacket: { periodEnd: Ymd; status: string } | null;
};

/** The adopted budget for a fiscal year, if the board has adopted one. */
export async function loadAdoptedBudget(
  admin: SupabaseClient,
  churchId: string,
  fiscalYear: number,
): Promise<{ id: string; name: string; lines: BudgetLineRow[] } | null> {
  const { data: budget, error } = await admin
    .from("finance_budgets")
    .select("id, name")
    .eq("church_id", churchId)
    .eq("fiscal_year", fiscalYear)
    .eq("status", "adopted")
    .maybeSingle();
  if (error) throw error;
  if (!budget) return null;
  const { data: lines, error: linesError } = await admin
    .from("finance_budget_lines")
    .select("account_id, fund_id, ministry_id, month, amount_cents")
    .eq("budget_id", budget.id)
    .eq("church_id", churchId);
  if (linesError) throw linesError;
  return {
    id: budget.id as string,
    name: budget.name as string,
    lines: (lines ?? []).map((row) => ({
      accountId: row.account_id as string,
      fundId: row.fund_id as string,
      ministryId: (row.ministry_id as string | null) ?? null,
      month: row.month as number,
      amountCents: Number(row.amount_cents),
    })),
  };
}

export async function loadOverview(context: FinanceContext): Promise<OverviewData | null> {
  const { admin, settings, accounts, funds } = await loadBooks(context.churchId);
  if (!settings?.setupCompletedAt) return null;

  const today = todayIn(context.timeZone);
  const startMonth = settings.fiscalYearStartMonth;
  const fiscalYear = fiscalYearOf(today, startMonth);
  const year = fiscalYearRange(fiscalYear, startMonth);
  const ytd: DateRange = { from: year.from, to: today };
  // The last twelve finished months: a half-done month would read as a sudden drop.
  const thisMonth = startOfMonth(today);
  const trendMonths = monthsIn({ from: addMonths(thisMonth, -12), to: addDays(thisMonth, -1) });

  const [totals, bills, budget, closedThrough, missing, packet] = await Promise.all([
    loadTotals(admin, context.churchId, null, today),
    loadBills(admin, context.churchId),
    loadAdoptedBudget(admin, context.churchId, fiscalYear),
    loadClosedThrough(admin, context.churchId),
    countMissingReceipts(admin, context.churchId),
    admin
      .from("finance_board_packets")
      .select("period_end, status")
      .eq("church_id", context.churchId)
      .order("period_end", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const fundMap = new Map(funds.map((f) => [f.id, f]));
  const cashIds = new Set(
    accounts.filter((a) => a.systemKey && CASH_SYSTEM_KEYS.includes(a.systemKey)).map((a) => a.id),
  );
  const undepositedId = systemAccount(accounts, "undeposited_funds")?.id;
  let unrestricted = 0;
  let setAside = 0;
  let undeposited = 0;
  for (const row of totals) {
    if (!cashIds.has(row.accountId)) continue;
    if (fundMap.get(row.fundId)?.restriction === "unrestricted") unrestricted += row.amountCents;
    else setAside += row.amountCents;
    if (row.accountId === undepositedId) undeposited += row.amountCents;
  }

  const committed = committedBills({
    bills,
    funds,
    today,
    horizonDays: settings.committedHorizonDays,
  });

  // Budget to date: whole months through this one, so mid-month the
  // comparison is against the month's full budget (shown as "through {month}").
  const budgetRange: DateRange = { from: year.from, to: endOfMonth(today) };
  const statement = incomeExpenseStatement({
    accounts,
    actuals: actualByAccount(totals, accountMap, ytd),
    budget: budget ? budgetByAccount(budget.lines, fiscalYear, startMonth, budgetRange) : null,
    range: ytd,
  });

  return {
    settings,
    today,
    fiscalYear,
    ytd,
    unrestrictedCashCents: unrestricted,
    setAsideCashCents: setAside,
    undepositedCents: undeposited,
    committed,
    availableCents: unrestricted - committed.unrestrictedCents,
    statement,
    budgetName: budget?.name ?? null,
    trend: monthlyTrend(totals, accounts, trendMonths),
    notes: thingsToKnow(statement),
    funds: fundBalances({ funds: funds.filter((f) => f.isActive), accounts, rows: totals, range: ytd }),
    missingReceipts: missing,
    closedThrough,
    latestPacket: packet.data
      ? { periodEnd: packet.data.period_end as Ymd, status: packet.data.status as string }
      : null,
  };
}

async function countMissingReceipts(admin: SupabaseClient, churchId: string): Promise<number> {
  const [{ data: expenses, error }, { data: attachments, error: attachmentError }] = await Promise.all([
    admin.from("finance_expenses").select("id").eq("church_id", churchId).eq("status", "posted").limit(2000),
    admin.from("finance_attachments").select("owner_id").eq("church_id", churchId).eq("owner_type", "expense").limit(5000),
  ]);
  if (error) throw error;
  if (attachmentError) throw attachmentError;
  const withReceipt = new Set((attachments ?? []).map((a) => a.owner_id as string));
  return (expenses ?? []).filter((e) => !withReceipt.has(e.id as string)).length;
}
