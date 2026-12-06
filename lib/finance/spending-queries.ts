import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Ymd } from "@/lib/finance/dates";
import { expenseRangeDates, fundCashFromTotals, type ExpenseFilters } from "@/lib/finance/expense-input";
import { generalFund, loadTotals, systemAccount } from "@/lib/finance/server";
import type { Account, Fund, Ministry, PaymentMethod, Vendor } from "@/lib/finance/types";

/**
 * Server reads for Spending. Callers have already checked Finance access;
 * every query here is scoped to the church passed in.
 */

export type ExpenseLine = { accountId: string; fundId: string; ministryId: string | null; amountCents: number; memo: string | null };

export type ExpenseListItem = {
  id: string;
  date: Ymd;
  vendorName: string | null;
  description: string | null;
  amountCents: number;
  status: "draft" | "posted" | "void";
  billId: string | null;
  lines: ExpenseLine[];
  hasReceipt: boolean;
};

export type ExpenseList = {
  items: ExpenseListItem[];
  /** How many expenses match the filters, and their total (void ones left out of the total). */
  matchingCount: number;
  matchingTotalCents: number;
  /** Posted expenses with no receipt, whatever the filters (the treasurer's to-do). */
  missingReceiptCount: number;
};

const PAGE = 1000;
const MAX_ROWS = 20_000;

/** Reads every row of a query, a thousand at a time. */
async function readAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

/** Ids of expenses that have at least one receipt. */
async function expensesWithReceipts(admin: SupabaseClient, churchId: string): Promise<Set<string>> {
  const rows = await readAll<{ owner_id: string }>((from, to) =>
    admin
      .from("finance_attachments")
      .select("owner_id")
      .eq("church_id", churchId)
      .eq("owner_type", "expense")
      .order("created_at")
      .range(from, to),
  );
  return new Set(rows.map((r) => r.owner_id));
}

function lineIdsOfCategory(accounts: Account[], categoryId: string): string[] {
  return accounts.filter((a) => a.parentId === categoryId && !a.isCategory).map((a) => a.id);
}

export async function loadExpenseList(input: {
  admin: SupabaseClient;
  churchId: string;
  accounts: Account[];
  filters: ExpenseFilters;
  today: Ymd;
}): Promise<ExpenseList> {
  const { admin, churchId, filters } = input;
  const range = expenseRangeDates(filters.range, input.today);
  const categoryLines = filters.categoryId ? lineIdsOfCategory(input.accounts, filters.categoryId) : null;
  const bySplit = Boolean(filters.fundId || filters.ministryId || categoryLines);

  if (categoryLines && categoryLines.length === 0) {
    const receipts = await expensesWithReceipts(admin, churchId);
    return { items: [], matchingCount: 0, matchingTotalCents: 0, missingReceiptCount: await countMissing(admin, churchId, receipts) };
  }

  // Every matching id with its date and amount, newest first. Split filters go
  // through an inner-joined copy of the splits, so the rows themselves stay whole.
  const matching = await readAll<{ id: string; amount_cents: number; status: string }>((from, to) => {
    let query = admin
      .from("finance_expenses")
      .select(bySplit ? "id, amount_cents, status, match:finance_expense_splits!finance_splits_expense_fk!inner(account_id)" : "id, amount_cents, status")
      .eq("church_id", churchId);
    if (range) query = query.gte("expense_date", range.from).lte("expense_date", range.to);
    if (filters.vendorId) query = query.eq("vendor_id", filters.vendorId);
    if (filters.fundId) query = query.eq("match.fund_id", filters.fundId);
    if (filters.ministryId) query = query.eq("match.ministry_id", filters.ministryId);
    if (categoryLines) query = query.in("match.account_id", categoryLines);
    return query
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
  });

  const receipts = await expensesWithReceipts(admin, churchId);
  const seen = new Set<string>();
  let rows = matching.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  if (filters.missingReceipt) rows = rows.filter((r) => r.status === "posted" && !receipts.has(r.id));

  const pageIds = rows.slice(0, filters.show).map((r) => r.id);
  const items = await loadExpenseRows(admin, churchId, pageIds, receipts);

  return {
    items,
    matchingCount: rows.length,
    matchingTotalCents: rows.filter((r) => r.status === "posted").reduce((s, r) => s + Number(r.amount_cents), 0),
    missingReceiptCount: await countMissing(admin, churchId, receipts),
  };
}

async function countMissing(admin: SupabaseClient, churchId: string, receipts: Set<string>): Promise<number> {
  const posted = await readAll<{ id: string }>((from, to) =>
    admin.from("finance_expenses").select("id").eq("church_id", churchId).eq("status", "posted").order("id").range(from, to),
  );
  return posted.filter((r) => !receipts.has(r.id)).length;
}

const EXPENSE_COLUMNS =
  "id, expense_date, description, amount_cents, status, bill_id, created_at, finance_vendors!finance_expenses_vendor_fk(name), splits:finance_expense_splits!finance_splits_expense_fk(account_id, fund_id, ministry_id, amount_cents, memo)";

type RawExpense = {
  id: string;
  expense_date: string;
  description: string | null;
  amount_cents: number;
  status: ExpenseListItem["status"];
  bill_id: string | null;
  created_at: string;
  finance_vendors: { name: string } | { name: string }[] | null;
  splits: { account_id: string; fund_id: string; ministry_id: string | null; amount_cents: number; memo: string | null }[] | null;
};

function vendorNameOf(raw: RawExpense["finance_vendors"]): string | null {
  if (Array.isArray(raw)) return raw[0]?.name ?? null;
  return raw?.name ?? null;
}

function toLines(raw: RawExpense["splits"]): ExpenseLine[] {
  return (raw ?? []).map((s) => ({
    accountId: s.account_id,
    fundId: s.fund_id,
    ministryId: s.ministry_id ?? null,
    amountCents: Number(s.amount_cents),
    memo: s.memo ?? null,
  }));
}

async function loadExpenseRows(
  admin: SupabaseClient,
  churchId: string,
  ids: string[],
  receipts: Set<string>,
): Promise<ExpenseListItem[]> {
  if (!ids.length) return [];
  const { data, error } = await admin.from("finance_expenses").select(EXPENSE_COLUMNS).eq("church_id", churchId).in("id", ids);
  if (error) throw error;
  const byId = new Map(((data ?? []) as unknown as RawExpense[]).map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    return [
      {
        id: row.id,
        date: row.expense_date,
        vendorName: vendorNameOf(row.finance_vendors),
        description: row.description,
        amountCents: Number(row.amount_cents),
        status: row.status,
        billId: row.bill_id,
        lines: toLines(row.splits),
        hasReceipt: receipts.has(row.id),
      },
    ];
  });
}

// ---------------------------------------------------------------------------
// One expense
// ---------------------------------------------------------------------------

export type ExpenseAttachment = { id: string; fileName: string | null; mime: string; sizeBytes: number | null; createdAt: string };

export type ExpenseDetail = {
  id: string;
  date: Ymd;
  vendorId: string | null;
  vendorName: string | null;
  description: string | null;
  amountCents: number;
  paymentMethod: PaymentMethod;
  checkNumber: string | null;
  paidFromAccountId: string | null;
  status: ExpenseListItem["status"];
  transactionId: string | null;
  billId: string | null;
  billName: string | null;
  billDueDate: Ymd | null;
  notes: string | null;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
  lines: ExpenseLine[];
  attachments: ExpenseAttachment[];
  voidReason: string | null;
  voidedAt: string | null;
  voidedByName: string | null;
  reversalDate: Ymd | null;
};

async function personName(admin: SupabaseClient, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data.user) return null;
    const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>;
    const name = [meta.full_name, meta.name, [meta.first_name, meta.last_name].filter(Boolean).join(" ")].find(
      (v) => typeof v === "string" && v.trim(),
    ) as string | undefined;
    return name?.trim() || data.user.email || null;
  } catch {
    return null;
  }
}

export async function loadExpenseDetail(admin: SupabaseClient, churchId: string, expenseId: string): Promise<ExpenseDetail | null> {
  const { data, error } = await admin
    .from("finance_expenses")
    .select(
      "id, expense_date, vendor_id, description, amount_cents, payment_method, check_number, paid_from_account_id, status, transaction_id, bill_id, bill_due_date, notes, created_at, created_by, finance_vendors!finance_expenses_vendor_fk(name), finance_bills!finance_expenses_bill_fk(name), splits:finance_expense_splits!finance_splits_expense_fk(account_id, fund_id, ministry_id, amount_cents, memo)",
    )
    .eq("church_id", churchId)
    .eq("id", expenseId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as unknown as RawExpense & {
    vendor_id: string | null;
    payment_method: PaymentMethod;
    check_number: string | null;
    paid_from_account_id: string | null;
    transaction_id: string | null;
    bill_due_date: string | null;
    notes: string | null;
    created_by: string | null;
    finance_bills: { name: string } | { name: string }[] | null;
  };

  const [attachments, txn] = await Promise.all([
    admin
      .from("finance_attachments")
      .select("id, file_name, mime, size_bytes, created_at")
      .eq("church_id", churchId)
      .eq("owner_type", "expense")
      .eq("owner_id", expenseId)
      .order("created_at"),
    row.transaction_id
      ? admin
          .from("finance_ledger_transactions")
          .select("void_reason, voided_at, voided_by, reversed_by")
          .eq("church_id", churchId)
          .eq("id", row.transaction_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (attachments.error) throw attachments.error;
  if (txn.error) throw txn.error;
  const t = txn.data as { void_reason: string | null; voided_at: string | null; voided_by: string | null; reversed_by: string | null } | null;

  let reversalDate: Ymd | null = null;
  if (t?.reversed_by) {
    const reversal = await admin
      .from("finance_ledger_transactions")
      .select("txn_date")
      .eq("church_id", churchId)
      .eq("id", t.reversed_by)
      .maybeSingle();
    if (reversal.error) throw reversal.error;
    reversalDate = (reversal.data?.txn_date as Ymd | undefined) ?? null;
  }

  const [createdByName, voidedByName] = await Promise.all([personName(admin, row.created_by), personName(admin, t?.voided_by ?? null)]);
  const bill = Array.isArray(row.finance_bills) ? row.finance_bills[0] : row.finance_bills;

  return {
    id: row.id,
    date: row.expense_date,
    vendorId: row.vendor_id,
    vendorName: vendorNameOf(row.finance_vendors),
    description: row.description,
    amountCents: Number(row.amount_cents),
    paymentMethod: row.payment_method,
    checkNumber: row.check_number,
    paidFromAccountId: row.paid_from_account_id,
    status: row.status,
    transactionId: row.transaction_id,
    billId: row.bill_id,
    billName: bill?.name ?? null,
    billDueDate: row.bill_due_date,
    notes: row.notes,
    createdAt: row.created_at,
    createdBy: row.created_by,
    createdByName,
    lines: toLines(row.splits),
    attachments: ((attachments.data ?? []) as Record<string, unknown>[]).map((a) => ({
      id: a.id as string,
      fileName: (a.file_name as string | null) ?? null,
      mime: a.mime as string,
      sizeBytes: (a.size_bytes as number | null) ?? null,
      createdAt: a.created_at as string,
    })),
    voidReason: t?.void_reason ?? null,
    voidedAt: t?.voided_at ?? null,
    voidedByName,
    reversalDate,
  };
}

// ---------------------------------------------------------------------------
// Guardrail and bills
// ---------------------------------------------------------------------------

/** Money on hand per fund, all time (for the restricted-fund warning). */
export async function loadFundCash(admin: SupabaseClient, churchId: string, accounts: Account[]): Promise<Record<string, number>> {
  const totals = await loadTotals(admin, churchId, null, null);
  return fundCashFromTotals(totals, accounts);
}

/** The latest paid or skipped due date of a bill, or null. */
export async function lastSettledDueDate(admin: SupabaseClient, churchId: string, billId: string): Promise<Ymd | null> {
  const { data, error } = await admin
    .from("finance_bill_payments")
    .select("due_date")
    .eq("church_id", churchId)
    .eq("bill_id", billId)
    .order("due_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data?.due_date as Ymd | undefined) ?? null;
}

/** Last paid amount and date per bill, for the bills list. */
export async function loadLastPaid(
  admin: SupabaseClient,
  churchId: string,
): Promise<Record<string, { dueDate: Ymd; amountCents: number | null; status: "paid" | "skipped" }>> {
  const rows = await readAll<{ bill_id: string; due_date: string; amount_cents: number | null; status: "paid" | "skipped" }>((from, to) =>
    admin
      .from("finance_bill_payments")
      .select("bill_id, due_date, amount_cents, status")
      .eq("church_id", churchId)
      .order("due_date", { ascending: false })
      .range(from, to),
  );
  const result: Record<string, { dueDate: Ymd; amountCents: number | null; status: "paid" | "skipped" }> = {};
  for (const row of rows) {
    if (result[row.bill_id]) continue;
    result[row.bill_id] = {
      dueDate: row.due_date,
      amountCents: row.amount_cents === null ? null : Number(row.amount_cents),
      status: row.status,
    };
  }
  return result;
}

/** How many expenses each vendor has (for the vendors list). */
export async function loadVendorExpenseCounts(admin: SupabaseClient, churchId: string): Promise<Record<string, number>> {
  const rows = await readAll<{ vendor_id: string | null }>((from, to) =>
    admin
      .from("finance_expenses")
      .select("vendor_id")
      .eq("church_id", churchId)
      .not("vendor_id", "is", null)
      .order("id")
      .range(from, to),
  );
  const counts: Record<string, number> = {};
  for (const row of rows) if (row.vendor_id) counts[row.vendor_id] = (counts[row.vendor_id] ?? 0) + 1;
  return counts;
}

// ---------------------------------------------------------------------------
// Form options
// ---------------------------------------------------------------------------

export type SpendingFormOptions = {
  accounts: Account[];
  funds: Fund[];
  ministries: Ministry[];
  vendors: Vendor[];
  paidFrom: { id: string; name: string }[];
  defaultPaidFromId: string | null;
  generalFundId: string | null;
  fundCash: Record<string, number>;
  today: Ymd;
};

/** What the expense and bill dialogs choose from. Money on hand is read only for treasurers (the warning needs it). */
export async function loadSpendingOptions(input: {
  admin: SupabaseClient;
  churchId: string;
  accounts: Account[];
  funds: Fund[];
  ministries: Ministry[];
  vendors: Vendor[];
  today: Ymd;
  withFundCash: boolean;
}): Promise<SpendingFormOptions> {
  const paidFrom = input.accounts
    .filter((a) => !a.isCategory && a.isActive && (a.type === "asset" || a.type === "liability"))
    .map((a) => ({ id: a.id, name: a.name }));
  const checking = systemAccount(input.accounts, "operating_checking");
  return {
    accounts: input.accounts,
    funds: input.funds,
    ministries: input.ministries,
    vendors: input.vendors,
    paidFrom,
    defaultPaidFromId: checking && paidFrom.some((a) => a.id === checking.id) ? checking.id : (paidFrom[0]?.id ?? null),
    generalFundId: generalFund(input.funds)?.id ?? null,
    fundCash: input.withFundCash ? await loadFundCash(input.admin, input.churchId, input.accounts) : {},
    today: input.today,
  };
}
