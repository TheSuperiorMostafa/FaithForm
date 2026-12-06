"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { UserFacingError } from "@/lib/errors/user-error";
import { isYmd, todayIn } from "@/lib/finance/dates";
import { findVendorByName, isUuid, scheduleNextDue } from "@/lib/finance/expense-input";
import { formatCents } from "@/lib/finance/money";
import {
  audit,
  financeError,
  loadAccounts,
  loadFunds,
  loadMinistries,
  requireTreasurer,
  revalidateFinance,
} from "@/lib/finance/server";
import { lastSettledDueDate } from "@/lib/finance/spending-queries";
import type { Account } from "@/lib/finance/types";

/**
 * Spending server actions. Each is a public POST endpoint, so each checks the
 * caller first (requireTreasurer: signed in, Finance on, treasurer role), then
 * writes with the service role scoped to the caller's church. Money moves
 * only through the atomic database functions, which check the actor again.
 */

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;

const uuid = z.string().refine(isUuid, "Invalid id");
const ymd = z.string().refine(isYmd, "Invalid date");
const method = z.enum(["check", "card", "ach", "cash", "reimbursement"]);
const cents = z.number().int().positive().max(100_000_000_000);
const text = (max: number) => z.string().max(max * 2).transform((v) => v.trim().slice(0, max));

const MESSAGES = {
  expense: "We couldn't save that expense.",
  void: "We couldn't void that expense.",
  skip: "We couldn't skip that bill.",
  bill: "We couldn't save that bill.",
  vendor: "We couldn't save that vendor.",
};

function invalid(message: string): never {
  throw new UserFacingError(message);
}

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input);
  if (!result.success) invalid(message);
  return result.data;
}

// ---------------------------------------------------------------------------
// Shared checks: every id must belong to the caller's church.
// ---------------------------------------------------------------------------

function expenseLine(accounts: Account[], id: string): Account {
  const line = accounts.find((a) => a.id === id);
  if (!line || line.isCategory || line.type !== "expense") invalid("Pick a line from the list.");
  return line;
}

async function checkFundsAndMinistries(
  admin: SupabaseClient,
  churchId: string,
  fundIds: string[],
  ministryIds: string[],
): Promise<Awaited<ReturnType<typeof loadFunds>>> {
  const [funds, ministries] = await Promise.all([loadFunds(admin, churchId), loadMinistries(admin, churchId)]);
  for (const id of fundIds) if (!funds.some((f) => f.id === id)) invalid("Pick a fund from the list.");
  for (const id of ministryIds) if (!ministries.some((m) => m.id === id)) invalid("Pick a ministry from the list.");
  return funds;
}

function cleanVendorName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, 120);
}

/**
 * The vendor for a save: an existing one (checked against the church), or one
 * made on the fly by name (reusing a match, ignoring case and spaces).
 */
async function resolveVendor(
  admin: SupabaseClient,
  churchId: string,
  actorId: string,
  input: { vendorId: string | null; newVendorName: string | null },
): Promise<{ id: string; name: string; created: boolean } | null> {
  if (input.vendorId) {
    const { data, error } = await admin
      .from("finance_vendors")
      .select("id, name")
      .eq("church_id", churchId)
      .eq("id", input.vendorId)
      .maybeSingle();
    if (error) throw error;
    if (!data) invalid("That vendor isn't in your list anymore. Choose another.");
    return { id: data.id as string, name: data.name as string, created: false };
  }
  const name = cleanVendorName(input.newVendorName ?? "");
  if (!name) return null;

  const find = async () => {
    const { data, error } = await admin.from("finance_vendors").select("id, name, is_active").eq("church_id", churchId);
    if (error) throw error;
    return findVendorByName((data ?? []) as { id: string; name: string; is_active: boolean }[], name);
  };
  const existing = await find();
  if (existing) {
    if (!existing.is_active) {
      await admin.from("finance_vendors").update({ is_active: true, updated_at: new Date().toISOString() }).eq("id", existing.id).eq("church_id", churchId);
    }
    return { id: existing.id, name: existing.name, created: false };
  }
  const { data, error } = await admin
    .from("finance_vendors")
    .insert({ church_id: churchId, name, created_by: actorId })
    .select("id, name")
    .single();
  if (error) {
    // Someone added the same name a moment ago: use theirs.
    if ((error as { code?: string }).code === "23505") {
      const again = await find();
      if (again) return { id: again.id, name: again.name, created: false };
    }
    throw error;
  }
  await audit(admin, { churchId, actorId, action: "create", entityType: "vendor", entityId: data.id as string, after: { name } });
  return { id: data.id as string, name: data.name as string, created: true };
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

const expenseSchema = z.object({
  date: ymd,
  vendorId: uuid.nullable(),
  newVendorName: text(120).nullable(),
  description: text(200),
  paymentMethod: method,
  checkNumber: text(20),
  paidFromAccountId: uuid,
  notes: text(2000),
  billId: uuid.nullable(),
  billDueDate: ymd.nullable(),
  splits: z
    .array(
      z.object({
        accountId: uuid,
        fundId: uuid,
        ministryId: uuid.nullable(),
        amountCents: cents,
        memo: text(200).optional(),
      }),
    )
    .min(1)
    .max(50),
});

export type ExpenseInput = z.input<typeof expenseSchema>;

export async function recordExpense(input: ExpenseInput): Promise<Ok<{ expenseId: string; message: string }> | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const data = parse(expenseSchema, input, "Some of those details aren't right. Check the form and try again.");
    if (data.billId && !data.billDueDate) invalid("Pick which due date this pays.");

    const accounts = await loadAccounts(admin, churchId);
    const lines = data.splits.map((s) => expenseLine(accounts, s.accountId));
    const paidFrom = accounts.find((a) => a.id === data.paidFromAccountId);
    if (!paidFrom || paidFrom.isCategory || (paidFrom.type !== "asset" && paidFrom.type !== "liability")) {
      invalid("Choose which account paid for this.");
    }
    await checkFundsAndMinistries(
      admin,
      churchId,
      data.splits.map((s) => s.fundId),
      data.splits.flatMap((s) => (s.ministryId ? [s.ministryId] : [])),
    );

    let billName: string | null = null;
    if (data.billId) {
      const { data: bill, error } = await admin
        .from("finance_bills")
        .select("id, name")
        .eq("church_id", churchId)
        .eq("id", data.billId)
        .maybeSingle();
      if (error) throw error;
      if (!bill) invalid("That bill isn't in your list anymore.");
      billName = bill.name as string;
    }

    const vendor = await resolveVendor(admin, churchId, context.auth.userId, data);
    const total = data.splits.reduce((sum, s) => sum + s.amountCents, 0);

    const { data: expenseId, error } = await admin.rpc("finance_record_expense", {
      p_church_id: churchId,
      p_actor: context.auth.userId,
      p_expense: {
        expense_date: data.date,
        vendor_id: vendor?.id ?? null,
        description: data.description || null,
        payment_method: data.paymentMethod,
        check_number: data.paymentMethod === "check" ? data.checkNumber || null : null,
        paid_from_account_id: paidFrom.id,
        notes: data.notes || null,
        bill_id: data.billId,
        bill_due_date: data.billId ? data.billDueDate : null,
      },
      p_splits: data.splits.map((s) => ({
        account_id: s.accountId,
        fund_id: s.fundId,
        ministry_id: s.ministryId,
        amount_cents: s.amountCents,
        memo: s.memo || null,
      })),
    });
    if (error) throw error;

    revalidateFinance();
    const distinctLines = new Set(lines.map((l) => l.id));
    const where = distinctLines.size === 1 ? lines[0].name : `${distinctLines.size} lines`;
    const message = billName
      ? `Paid ${billName}: ${formatCents(total)} saved to ${where}.`
      : distinctLines.size === 1
        ? `Saved ${formatCents(total)} to ${where}.`
        : `Saved ${formatCents(total)} across ${where}.`;
    return { ok: true, expenseId: expenseId as string, message };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.expense) };
  }
}

const voidSchema = z.object({ expenseId: uuid, reason: text(300) });

/**
 * Voids an expense: the original stays on record, marked void, and a
 * reversing entry posts today. A voided bill payment makes that due date
 * owed again, so it can be paid (or recorded again) properly.
 */
export async function voidExpense(input: z.input<typeof voidSchema>): Promise<Ok | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const data = parse(voidSchema, input, "Say why you're voiding it.");
    if (!data.reason) invalid("Say why you're voiding it. The reason stays in the history.");

    const { data: expense, error } = await admin
      .from("finance_expenses")
      .select("id, status, transaction_id, bill_id, bill_due_date")
      .eq("church_id", churchId)
      .eq("id", data.expenseId)
      .maybeSingle();
    if (error) throw error;
    if (!expense) invalid("We couldn't find that expense. Refresh and try again.");
    if (expense.status === "void") invalid("That expense was already voided.");
    if (!expense.transaction_id) invalid("That expense was never posted, so there's nothing to void.");

    const { error: voidError } = await admin.rpc("finance_void_transaction", {
      p_church_id: churchId,
      p_actor: context.auth.userId,
      p_transaction_id: expense.transaction_id,
      p_reason: data.reason,
      p_void_date: todayIn(context.timeZone),
    });
    if (voidError) throw voidError;

    if (expense.bill_id && expense.bill_due_date) {
      const { error: reopenError } = await admin
        .from("finance_bill_payments")
        .delete()
        .eq("church_id", churchId)
        .eq("bill_id", expense.bill_id)
        .eq("due_date", expense.bill_due_date)
        .eq("expense_id", expense.id);
      if (reopenError) throw reopenError;
      const { data: bill, error: billError } = await admin
        .from("finance_bills")
        .select("next_due_date")
        .eq("church_id", churchId)
        .eq("id", expense.bill_id)
        .maybeSingle();
      if (billError) throw billError;
      if (bill && (!bill.next_due_date || (bill.next_due_date as string) > (expense.bill_due_date as string))) {
        const { error: updateError } = await admin
          .from("finance_bills")
          .update({ next_due_date: expense.bill_due_date, updated_at: new Date().toISOString() })
          .eq("church_id", churchId)
          .eq("id", expense.bill_id);
        if (updateError) throw updateError;
      }
      await audit(admin, {
        churchId,
        actorId: context.auth.userId,
        action: "reopen_due_date",
        entityType: "bill",
        entityId: expense.bill_id as string,
        before: { due_date: expense.bill_due_date, status: "paid", expense_id: expense.id },
        after: { due_date: expense.bill_due_date, status: "owed" },
      });
    }

    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.void) };
  }
}

// ---------------------------------------------------------------------------
// Bills
// ---------------------------------------------------------------------------

const skipSchema = z.object({ billId: uuid, dueDate: ymd });

export async function skipBill(input: z.input<typeof skipSchema>): Promise<Ok<{ nextDueDate: string | null }> | Fail> {
  try {
    const context = await requireTreasurer();
    const data = parse(skipSchema, input, MESSAGES.skip);
    const { data: next, error } = await context.admin.rpc("finance_skip_bill", {
      p_church_id: context.churchId,
      p_actor: context.auth.userId,
      p_bill_id: data.billId,
      p_due_date: data.dueDate,
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, nextDueDate: (next as string | null) ?? null };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.skip) };
  }
}

const billSchema = z.object({
  id: uuid.nullable(),
  name: text(120),
  vendorId: uuid.nullable(),
  newVendorName: text(120).nullable(),
  accountId: uuid,
  fundId: uuid,
  ministryId: uuid.nullable(),
  amountCents: cents,
  isVariable: z.boolean(),
  frequency: z.enum(["once", "weekly", "monthly", "quarterly", "annually"]),
  firstDueDate: ymd,
  endDate: ymd.nullable(),
  paymentMethod: method,
  autopay: z.boolean(),
  reminderDays: z.number().int().min(0).max(30).nullable(),
  notes: text(2000),
});

export type BillInput = z.input<typeof billSchema>;

const BILL_COLUMNS =
  "id, name, vendor_id, account_id, fund_id, ministry_id, amount_cents, is_variable, frequency, first_due_date, next_due_date, end_date, payment_method, autopay, reminder_days, notes, is_active";

export async function saveBill(input: BillInput): Promise<Ok<{ billId: string; message: string }> | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const actorId = context.auth.userId;
    const data = parse(billSchema, input, "Some of those details aren't right. Check the form and try again.");
    if (!data.name) invalid("Give the bill a name, like Electric or Insurance.");
    if (data.endDate && data.endDate < data.firstDueDate) invalid("The last due date can't be before the first one.");

    const accounts = await loadAccounts(admin, churchId);
    expenseLine(accounts, data.accountId);
    await checkFundsAndMinistries(admin, churchId, [data.fundId], data.ministryId ? [data.ministryId] : []);
    const vendor = await resolveVendor(admin, churchId, actorId, data);
    const today = todayIn(context.timeZone);

    const fields = {
      name: data.name,
      vendor_id: vendor?.id ?? null,
      account_id: data.accountId,
      fund_id: data.fundId,
      ministry_id: data.ministryId,
      amount_cents: data.amountCents,
      is_variable: data.isVariable,
      frequency: data.frequency,
      first_due_date: data.firstDueDate,
      end_date: data.endDate,
      payment_method: data.paymentMethod,
      autopay: data.autopay,
      reminder_days: data.reminderDays,
      notes: data.notes || null,
    };

    if (!data.id) {
      const nextDue = scheduleNextDue({ firstDueDate: data.firstDueDate, frequency: data.frequency, endDate: data.endDate, today });
      const { data: created, error } = await admin
        .from("finance_bills")
        .insert({ ...fields, church_id: churchId, next_due_date: nextDue, created_by: actorId })
        .select(BILL_COLUMNS)
        .single();
      if (error) throw error;
      await audit(admin, { churchId, actorId, action: "create", entityType: "bill", entityId: created.id as string, after: created });
      revalidateFinance();
      return { ok: true, billId: created.id as string, message: `Added ${data.name}.` };
    }

    const { data: before, error: readError } = await admin
      .from("finance_bills")
      .select(BILL_COLUMNS)
      .eq("church_id", churchId)
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw readError;
    if (!before) invalid("We couldn't find that bill. Refresh and try again.");

    const scheduleChanged =
      before.first_due_date !== data.firstDueDate ||
      before.frequency !== data.frequency ||
      (before.end_date ?? null) !== data.endDate;
    let nextDue = (before.next_due_date as string | null) ?? null;
    if (scheduleChanged) {
      nextDue = scheduleNextDue({
        firstDueDate: data.firstDueDate,
        frequency: data.frequency,
        endDate: data.endDate,
        today,
        lastSettled: await lastSettledDueDate(admin, churchId, data.id),
        previousNextDue: nextDue,
      });
    }

    const { data: after, error } = await admin
      .from("finance_bills")
      .update({ ...fields, next_due_date: nextDue, updated_at: new Date().toISOString() })
      .eq("church_id", churchId)
      .eq("id", data.id)
      .select(BILL_COLUMNS)
      .single();
    if (error) throw error;
    await audit(admin, { churchId, actorId, action: "edit", entityType: "bill", entityId: data.id, before, after });
    revalidateFinance();
    return { ok: true, billId: data.id, message: `Saved changes to ${data.name}.` };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.bill) };
  }
}

const billActiveSchema = z.object({ billId: uuid, active: z.boolean() });

/** "Stop this bill" (and "Start again"): bills are never deleted, so paid history stays. */
export async function setBillActive(input: z.input<typeof billActiveSchema>): Promise<Ok<{ name: string }> | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const data = parse(billActiveSchema, input, MESSAGES.bill);
    const { data: bill, error } = await admin
      .from("finance_bills")
      .update({ is_active: data.active, updated_at: new Date().toISOString() })
      .eq("church_id", churchId)
      .eq("id", data.billId)
      .select("id, name")
      .maybeSingle();
    if (error) throw error;
    if (!bill) invalid("We couldn't find that bill. Refresh and try again.");
    await audit(admin, {
      churchId,
      actorId: context.auth.userId,
      action: data.active ? "restart" : "stop",
      entityType: "bill",
      entityId: data.billId,
      before: { is_active: !data.active },
      after: { is_active: data.active },
    });
    revalidateFinance();
    return { ok: true, name: bill.name as string };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.bill) };
  }
}

// ---------------------------------------------------------------------------
// Vendors
// ---------------------------------------------------------------------------

const vendorSchema = z.object({
  id: uuid.nullable(),
  name: text(120),
  email: text(200),
  phone: text(40),
  address: text(500),
  is1099: z.boolean(),
});

export type VendorInput = z.input<typeof vendorSchema>;

export async function saveVendor(input: VendorInput): Promise<Ok<{ vendorId: string; message: string }> | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const actorId = context.auth.userId;
    const data = parse(vendorSchema, input, "Some of those details aren't right. Check the form and try again.");
    const name = cleanVendorName(data.name);
    if (!name) invalid("Give the vendor a name.");
    if (data.email && !z.email().safeParse(data.email).success) invalid("That email address doesn't look right.");

    const { data: all, error: listError } = await admin.from("finance_vendors").select("id, name").eq("church_id", churchId);
    if (listError) throw listError;
    const clash = findVendorByName((all ?? []) as { id: string; name: string }[], name);
    if (clash && clash.id !== data.id) invalid(`You already have a vendor named ${clash.name}.`);

    const fields = {
      name,
      email: data.email || null,
      phone: data.phone || null,
      address: data.address || null,
      is_1099: data.is1099,
      updated_at: new Date().toISOString(),
    };

    if (!data.id) {
      const { data: created, error } = await admin
        .from("finance_vendors")
        .insert({ ...fields, church_id: churchId, created_by: actorId })
        .select("id, name, email, phone, address, is_1099")
        .single();
      if (error) throw error;
      await audit(admin, { churchId, actorId, action: "create", entityType: "vendor", entityId: created.id as string, after: created });
      revalidateFinance();
      return { ok: true, vendorId: created.id as string, message: `Added ${name}.` };
    }

    const { data: before, error: readError } = await admin
      .from("finance_vendors")
      .select("id, name, email, phone, address, is_1099")
      .eq("church_id", churchId)
      .eq("id", data.id)
      .maybeSingle();
    if (readError) throw readError;
    if (!before) invalid("We couldn't find that vendor. Refresh and try again.");
    const { data: after, error } = await admin
      .from("finance_vendors")
      .update(fields)
      .eq("church_id", churchId)
      .eq("id", data.id)
      .select("id, name, email, phone, address, is_1099")
      .single();
    if (error) throw error;
    await audit(admin, { churchId, actorId, action: "edit", entityType: "vendor", entityId: data.id, before, after });
    revalidateFinance();
    return { ok: true, vendorId: data.id, message: `Saved changes to ${name}.` };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.vendor) };
  }
}

const vendorActiveSchema = z.object({ vendorId: uuid, active: z.boolean() });

export async function setVendorActive(input: z.input<typeof vendorActiveSchema>): Promise<Ok<{ name: string }> | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const data = parse(vendorActiveSchema, input, MESSAGES.vendor);
    const { data: vendor, error } = await admin
      .from("finance_vendors")
      .update({ is_active: data.active, updated_at: new Date().toISOString() })
      .eq("church_id", churchId)
      .eq("id", data.vendorId)
      .select("id, name")
      .maybeSingle();
    if (error) throw error;
    if (!vendor) invalid("We couldn't find that vendor. Refresh and try again.");
    await audit(admin, {
      churchId,
      actorId: context.auth.userId,
      action: data.active ? "restart" : "deactivate",
      entityType: "vendor",
      entityId: data.vendorId,
      before: { is_active: !data.active },
      after: { is_active: data.active },
    });
    revalidateFinance();
    return { ok: true, name: vendor.name as string };
  } catch (error) {
    return { ok: false, error: financeError(error, MESSAGES.vendor) };
  }
}
