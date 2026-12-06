import "server-only";

import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

import { getChurchAuth, type ChurchAuth } from "@/lib/auth/church";
import { toUserError, UserFacingError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SystemKey } from "@/lib/finance/chart";
import type { Ymd } from "@/lib/finance/dates";
import type {
  Account,
  Bill,
  BoardPacketSettings,
  FinanceRole,
  FinanceSettings,
  Fund,
  Ministry,
  TotalsRow,
  Vendor,
} from "@/lib/finance/types";

/**
 * Server-side Finance access and reads.
 *
 * Every Finance page and action starts here. The project pattern holds: the
 * caller is checked in code (signed in, Finance switched on for the church,
 * their finance role), then the service role reads or writes scoped to that
 * church. RLS in migration 0188 is the second wall, for any browser that
 * talks to the database directly.
 */

export type FinanceContext = {
  auth: ChurchAuth;
  churchId: string;
  role: FinanceRole;
  canWrite: boolean;
  timeZone: string;
};

/** The caller's finance role, or null. Church admins are always treasurers. */
async function roleFor(auth: ChurchAuth, admin: SupabaseClient): Promise<FinanceRole | null> {
  if (auth.isAdmin) return "treasurer";
  if (!auth.featurePermissions.includes("finance")) return null;
  const { data, error } = await admin
    .from("finance_members")
    .select("role")
    .eq("church_id", auth.churchId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) throw error;
  return ((data?.role as FinanceRole | undefined) ?? "board");
}

/** For pages: null when the caller has no Finance access (the layout's gate explains why). */
export const getFinanceContext = cache(async (): Promise<FinanceContext | null> => {
  const auth = await getChurchAuth();
  if (!auth) return null;
  if (await featureActionError("finance")) return null;
  const admin = createAdminClient();
  const role = await roleFor(auth, admin);
  if (!role) return null;
  return {
    auth,
    churchId: auth.churchId,
    role,
    canWrite: role === "treasurer",
    timeZone: auth.churchTimezone || "America/New_York",
  };
});

/** For server actions that only read (or any finance role may do). */
export async function requireFinance(): Promise<FinanceContext & { admin: SupabaseClient }> {
  const context = await getFinanceContext();
  if (!context) throw new UserFacingError("You don't have access to Finance. Ask your church admin.");
  return { ...context, admin: createAdminClient() };
}

/** For server actions that change the books. */
export async function requireTreasurer(): Promise<FinanceContext & { admin: SupabaseClient }> {
  const context = await requireFinance();
  if (!context.canWrite) {
    throw new UserFacingError("Only your treasurer can change the books. You can still view everything here.");
  }
  return context;
}

// ---------------------------------------------------------------------------
// Errors in plain words
// ---------------------------------------------------------------------------

const FINANCE_ERRORS: Record<string, string> = {
  finance_period_closed:
    "That date is in a month your treasurer has closed. Use a date after the close, or reopen the month in Finance settings.",
  finance_unbalanced: "Those amounts don't add up. Nothing was saved. Check the amounts and try again.",
  finance_fund_unbalanced: "Each fund's amounts need to add up on their own. Nothing was saved.",
  finance_treasurer_required: "Only your treasurer can change the books.",
  finance_invalid_account: "Pick a line from the list. Categories hold lines but can't take amounts themselves.",
  finance_invalid_fund: "Pick a fund from the list.",
  finance_invalid_split: "Each line needs an amount greater than zero.",
  finance_not_found: "We couldn't find that. Someone else may have changed it. Refresh and try again.",
  finance_already_void: "That entry was already voided.",
  finance_cannot_void_reversal: "This is the reversal of a voided entry, so it can't be voided itself.",
  finance_void_reason_required: "Say why you're voiding it. The reason stays in the history.",
  finance_bill_already_paid: "That bill was already marked paid for this due date.",
  finance_budget_locked:
    "This budget was adopted, so it's locked. Make a copy to amend it, and the board's original stays on record.",
  finance_reopen_latest_only: "Only the most recently closed month can be reopened.",
};

/** Maps a finance_* database error to a sentence; anything else goes through toUserError. */
export function financeError(error: unknown, fallback: string): string {
  const message =
    typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  for (const [code, text] of Object.entries(FINANCE_ERRORS)) {
    if (message.includes(code)) return text;
  }
  return toUserError(error, fallback);
}

export function revalidateFinance(): void {
  revalidatePath("/dashboard/finance", "layout");
}

export async function audit(
  admin: SupabaseClient,
  input: {
    churchId: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    before?: unknown;
    after?: unknown;
  },
): Promise<void> {
  const { error } = await admin.from("finance_audit_log").insert({
    church_id: input.churchId,
    actor_id: input.actorId,
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
  });
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function loadSettings(admin: SupabaseClient, churchId: string): Promise<FinanceSettings | null> {
  const { data, error } = await admin.from("finance_settings").select("*").eq("church_id", churchId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    churchId,
    fiscalYearStartMonth: data.fiscal_year_start_month as number,
    booksStartDate: (data.books_start_date as Ymd | null) ?? null,
    denomination: (data.denomination as string | null) ?? null,
    reconciledThrough: (data.reconciled_through as Ymd | null) ?? null,
    pastorSeesIndividualGiving: Boolean(data.pastor_sees_individual_giving),
    setupCompletedAt: (data.setup_completed_at as string | null) ?? null,
    billReminderDays: data.bill_reminder_days as number,
    committedHorizonDays: data.committed_horizon_days as number,
    boardPacket: (data.board_packet as BoardPacketSettings | null) ?? {},
  };
}

export async function loadAccounts(admin: SupabaseClient, churchId: string): Promise<Account[]> {
  const { data, error } = await admin
    .from("finance_accounts")
    .select("id, parent_id, code, name, type, is_category, is_system, system_key, is_active, report_tag, sort_order")
    .eq("church_id", churchId)
    .order("sort_order")
    .order("name");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    parentId: (row.parent_id as string | null) ?? null,
    code: (row.code as string | null) ?? null,
    name: row.name as string,
    type: row.type as Account["type"],
    isCategory: Boolean(row.is_category),
    isSystem: Boolean(row.is_system),
    systemKey: (row.system_key as SystemKey | null) ?? null,
    isActive: Boolean(row.is_active),
    reportTag: (row.report_tag as string | null) ?? null,
    sortOrder: row.sort_order as number,
  }));
}

export async function loadFunds(admin: SupabaseClient, churchId: string): Promise<Fund[]> {
  const { data, error } = await admin
    .from("giving_funds")
    .select(
      "id, name, is_default, is_active, sort_order, finance_restriction, finance_description, finance_target_cents, finance_income_account_id",
    )
    .eq("church_id", churchId)
    .order("sort_order")
    .order("name");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    restriction: row.finance_restriction as Fund["restriction"],
    description: (row.finance_description as string | null) ?? null,
    targetCents: row.finance_target_cents === null ? null : Number(row.finance_target_cents),
    incomeAccountId: (row.finance_income_account_id as string | null) ?? null,
    isDefault: Boolean(row.is_default),
    isActive: Boolean(row.is_active),
    sortOrder: row.sort_order as number,
  }));
}

/** The church's General Fund: the default fund, else the first unrestricted one. */
export function generalFund(funds: Fund[]): Fund | null {
  return (
    funds.find((f) => f.isDefault && f.restriction === "unrestricted") ??
    funds.find((f) => f.restriction === "unrestricted" && f.isActive) ??
    funds.find((f) => f.isDefault) ??
    null
  );
}

export async function loadMinistries(admin: SupabaseClient, churchId: string): Promise<Ministry[]> {
  const { data, error } = await admin
    .from("finance_ministries")
    .select("id, name, is_active")
    .eq("church_id", churchId)
    .order("sort_order")
    .order("name");
  if (error) throw error;
  return (data ?? []).map((row) => ({ id: row.id as string, name: row.name as string, isActive: Boolean(row.is_active) }));
}

export async function loadVendors(admin: SupabaseClient, churchId: string): Promise<Vendor[]> {
  const { data, error } = await admin
    .from("finance_vendors")
    .select("id, name, email, phone, address, is_1099, default_account_id, is_active")
    .eq("church_id", churchId)
    .order("name");
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    email: (row.email as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    address: (row.address as string | null) ?? null,
    is1099: Boolean(row.is_1099),
    defaultAccountId: (row.default_account_id as string | null) ?? null,
    isActive: Boolean(row.is_active),
  }));
}

export async function loadBills(admin: SupabaseClient, churchId: string): Promise<Bill[]> {
  const { data, error } = await admin
    .from("finance_bills")
    .select(
      "id, name, vendor_id, account_id, fund_id, ministry_id, amount_cents, is_variable, frequency, first_due_date, next_due_date, end_date, payment_method, autopay, reminder_days, notes, is_active, finance_vendors(name)",
    )
    .eq("church_id", churchId)
    .order("next_due_date", { ascending: true, nullsFirst: false })
    .order("name");
  if (error) throw error;
  return (data ?? []).map((row) => {
    const vendor = row.finance_vendors as unknown as { name: string } | { name: string }[] | null;
    const vendorName = Array.isArray(vendor) ? (vendor[0]?.name ?? null) : (vendor?.name ?? null);
    return {
      id: row.id as string,
      name: row.name as string,
      vendorId: (row.vendor_id as string | null) ?? null,
      vendorName,
      accountId: row.account_id as string,
      fundId: row.fund_id as string,
      ministryId: (row.ministry_id as string | null) ?? null,
      amountCents: Number(row.amount_cents),
      isVariable: Boolean(row.is_variable),
      frequency: row.frequency as Bill["frequency"],
      firstDueDate: row.first_due_date as Ymd,
      nextDueDate: (row.next_due_date as Ymd | null) ?? null,
      endDate: (row.end_date as Ymd | null) ?? null,
      paymentMethod: row.payment_method as Bill["paymentMethod"],
      autopay: Boolean(row.autopay),
      reminderDays: (row.reminder_days as number | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      isActive: Boolean(row.is_active),
    };
  });
}

/** Ledger aggregates by account, fund, ministry and month. Null bounds are open. */
export async function loadTotals(
  admin: SupabaseClient,
  churchId: string,
  from: Ymd | null,
  to: Ymd | null,
): Promise<TotalsRow[]> {
  const { data, error } = await admin.rpc("finance_account_totals", {
    p_church_id: churchId,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    accountId: row.account_id as string,
    fundId: row.fund_id as string,
    ministryId: (row.ministry_id as string | null) ?? null,
    month: row.month as Ymd,
    amountCents: Number(row.amount_cents),
  }));
}

export async function loadClosedThrough(admin: SupabaseClient, churchId: string): Promise<Ymd | null> {
  const { data, error } = await admin
    .from("finance_period_closes")
    .select("period_end")
    .eq("church_id", churchId)
    .order("period_end", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data?.period_end as Ymd | undefined) ?? null;
}

export function systemAccount(accounts: Account[], key: SystemKey): Account | null {
  return accounts.find((a) => a.systemKey === key) ?? null;
}

export function requireSystemAccount(accounts: Account[], key: SystemKey): Account {
  const account = systemAccount(accounts, key);
  if (!account) throw new UserFacingError("Finance isn't set up yet. Finish setup first.");
  return account;
}

/** Everything most Finance pages need, read once per request. */
export const loadBooks = cache(async (churchId: string) => {
  const admin = createAdminClient();
  const [settings, accounts, funds, ministries] = await Promise.all([
    loadSettings(admin, churchId),
    loadAccounts(admin, churchId),
    loadFunds(admin, churchId),
    loadMinistries(admin, churchId),
  ]);
  return { admin, settings, accounts, funds, ministries };
});

export function isSetUp(settings: FinanceSettings | null): settings is FinanceSettings & { setupCompletedAt: string } {
  return Boolean(settings?.setupCompletedAt);
}
