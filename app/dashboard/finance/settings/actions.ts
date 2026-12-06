"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  deactivateBlock,
  deleteBlock,
  fundDeactivateBlock,
  isMonthEnd,
  nextMonthToClose,
  nextSortOrder,
  reactivateBlock,
  reorderedSiblings,
  restrictionBlock,
  slugifyFundName,
  uniqueSlug,
} from "@/components/finance/settings/rules";
import { UserFacingError } from "@/lib/errors/user-error";
import { DENOMINATIONS, type Denomination } from "@/lib/finance/chart";
import { isYmd, todayIn } from "@/lib/finance/dates";
import {
  audit,
  financeError,
  loadAccounts,
  loadClosedThrough,
  loadSettings,
  requireTreasurer,
  revalidateFinance,
} from "@/lib/finance/server";
import { lookupPeople } from "@/lib/finance/settings-queries";
import type { Account, FinanceRole } from "@/lib/finance/types";
import { parseFeatureKeys } from "@/lib/features/catalog";

/**
 * Finance settings changes. Each one is a public POST endpoint: it checks the
 * caller is a treasurer for their church, validates the input, confirms every
 * id belongs to that church, writes with the service role scoped to it, and
 * records the change in the Finance history.
 */

export type SettingsResult = { ok: true } | { ok: false; error: string };

type Treasurer = Awaited<ReturnType<typeof requireTreasurer>>;

function failed(error: unknown, fallback: string): SettingsResult {
  return { ok: false, error: financeError(error, fallback) };
}

function parse<T>(schema: z.ZodType<T>, input: unknown, message: string): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const first = result.error.issues[0]?.message;
    throw new UserFacingError(first && !first.startsWith("Invalid") && !first.startsWith("Too") ? first : message);
  }
  return result.data;
}

const id = z.string().uuid();
const name = (what: string) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, `Give the ${what} a name.`).max(80, `Keep the ${what}'s name under 80 characters.`));
const code = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().max(12, "Keep the code to 12 characters or fewer."))
  .nullable()
  .optional();

const NOT_FOUND = "We couldn't find that. Someone else may have changed it. Refresh and try again.";

// ---------------------------------------------------------------------------
// Your books
// ---------------------------------------------------------------------------

const settingsSchema = z
  .object({
    fiscalYearStartMonth: z.number().int().min(1).max(12),
    denomination: z.enum(DENOMINATIONS.map((d) => d.value) as [Denomination, ...Denomination[]]).nullable(),
    reconciledThrough: z.string().refine(isYmd, "Pick a date.").nullable(),
    committedHorizonDays: z
      .number()
      .int()
      .min(7, "Bills can count as committed for 7 to 120 days.")
      .max(120, "Bills can count as committed for 7 to 120 days."),
    billReminderDays: z
      .number()
      .int()
      .min(0, "Reminders can come 0 to 30 days before a bill is due.")
      .max(30, "Reminders can come 0 to 30 days before a bill is due."),
    pastorSeesIndividualGiving: z.boolean(),
  })
  .partial();

export type FinanceSettingsPatch = z.infer<typeof settingsSchema>;

const SETTINGS_COLUMNS = {
  fiscalYearStartMonth: "fiscal_year_start_month",
  denomination: "denomination",
  reconciledThrough: "reconciled_through",
  committedHorizonDays: "committed_horizon_days",
  billReminderDays: "bill_reminder_days",
  pastorSeesIndividualGiving: "pastor_sees_individual_giving",
} as const;

export async function updateFinanceSettings(patch: FinanceSettingsPatch): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const input = parse(settingsSchema, patch, "Check the settings and try again.");
    if (input.reconciledThrough && input.reconciledThrough > todayIn(ctx.timeZone)) {
      throw new UserFacingError("The reconciled date can't be in the future.");
    }
    const { data: current, error: readError } = await ctx.admin
      .from("finance_settings")
      .select(Object.values(SETTINGS_COLUMNS).join(", "))
      .eq("church_id", ctx.churchId)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) throw new UserFacingError("Finish setting up Finance first.");
    const row = current as unknown as Record<string, unknown>;

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [key, column] of Object.entries(SETTINGS_COLUMNS) as [keyof FinanceSettingsPatch, string][]) {
      if (!(key in input) || input[key] === undefined) continue;
      if (row[column] === input[key]) continue;
      before[column] = row[column] ?? null;
      after[column] = input[key];
    }
    if (Object.keys(after).length === 0) return { ok: true };

    const { error } = await ctx.admin.from("finance_settings").update(after).eq("church_id", ctx.churchId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "update",
      entityType: "settings",
      before,
      after,
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't save your settings.");
  }
}

// ---------------------------------------------------------------------------
// Funds (the church's giving funds)
// ---------------------------------------------------------------------------

const fundSchema = z.object({
  name: name("fund"),
  restriction: z.enum(["unrestricted", "board_designated", "donor_restricted"]),
  description: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().max(500, "Keep the description under 500 characters."))
    .nullable(),
  targetCents: z.number().int().min(1, "Enter a goal greater than zero, or leave it blank.").max(100_000_000_000).nullable(),
  incomeAccountId: id.nullable(),
});

export type FundInput = z.infer<typeof fundSchema>;

const FUND_COLUMNS =
  "id, name, slug, is_default, is_active, sort_order, finance_restriction, finance_description, finance_target_cents, finance_income_account_id";

function revalidateFunds() {
  revalidateFinance();
  // Funds are Giving's funds too.
  revalidatePath("/dashboard/giving", "layout");
  revalidatePath("/give/[slug]", "layout");
}

async function checkIncomeLine(ctx: Treasurer, accountId: string | null): Promise<void> {
  if (!accountId) return;
  const { data, error } = await ctx.admin
    .from("finance_accounts")
    .select("id, type, is_category, is_active")
    .eq("church_id", ctx.churchId)
    .eq("id", accountId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.type !== "income" || data.is_category || !data.is_active) {
    throw new UserFacingError("Pick an income line from the list, or leave it on automatic.");
  }
}

async function churchFunds(ctx: Treasurer) {
  const { data, error } = await ctx.admin.from("giving_funds").select(FUND_COLUMNS).eq("church_id", ctx.churchId);
  if (error) throw error;
  return data ?? [];
}

function sameName(a: unknown, b: string): boolean {
  return typeof a === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();
}

export async function addFund(input: FundInput): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const fund = parse(fundSchema, input, "Check the fund's details and try again.");
    await checkIncomeLine(ctx, fund.incomeAccountId);
    const base = slugifyFundName(fund.name);
    if (!base) throw new UserFacingError("Give the fund a name with at least one letter or number.");

    const existing = await churchFunds(ctx);
    if (existing.some((row) => sameName(row.name, fund.name))) {
      throw new UserFacingError(`You already have a fund called ${fund.name}.`);
    }
    const slug = uniqueSlug(
      base,
      existing.map((row) => row.slug as string),
    );
    const sortOrder = existing.reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), 0) + 1;

    // mobile_visibility keeps its default ('none'): not published to the app.
    const { data, error } = await ctx.admin
      .from("giving_funds")
      .insert({
        church_id: ctx.churchId,
        name: fund.name,
        slug,
        sort_order: sortOrder,
        is_default: false,
        is_active: true,
        finance_restriction: fund.restriction,
        finance_description: fund.description || null,
        finance_target_cents: fund.targetCents,
        finance_income_account_id: fund.incomeAccountId,
      })
      .select("id")
      .single();
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "create",
      entityType: "fund",
      entityId: data.id as string,
      after: {
        name: fund.name,
        finance_restriction: fund.restriction,
        finance_description: fund.description || null,
        finance_target_cents: fund.targetCents,
        finance_income_account_id: fund.incomeAccountId,
      },
    });
    revalidateFunds();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't add that fund.");
  }
}

export async function updateFund(fundId: string, input: FundInput): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const targetId = parse(id, fundId, NOT_FOUND);
    const fund = parse(fundSchema, input, "Check the fund's details and try again.");
    const funds = await churchFunds(ctx);
    const current = funds.find((row) => row.id === targetId);
    if (!current) throw new UserFacingError(NOT_FOUND);

    const blocked = restrictionBlock(
      { name: current.name as string, isDefault: Boolean(current.is_default) },
      fund.restriction,
    );
    if (blocked) throw new UserFacingError(blocked);
    if (funds.some((row) => row.id !== targetId && sameName(row.name, fund.name))) {
      throw new UserFacingError(`You already have a fund called ${fund.name}.`);
    }
    if (fund.incomeAccountId !== current.finance_income_account_id) await checkIncomeLine(ctx, fund.incomeAccountId);

    const next: Record<string, unknown> = {
      name: fund.name,
      finance_restriction: fund.restriction,
      finance_description: fund.description || null,
      finance_target_cents: fund.targetCents,
      finance_income_account_id: fund.incomeAccountId,
    };
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [column, value] of Object.entries(next)) {
      const old = column === "finance_target_cents" && current[column] !== null ? Number(current[column]) : current[column as keyof typeof current];
      if ((old ?? null) === value) continue;
      before[column] = old ?? null;
      after[column] = value;
    }
    if (Object.keys(after).length === 0) return { ok: true };
    // The audit sentence names the fund even when only another field changed.
    if (!("name" in after)) {
      before.name = current.name;
      after.name = current.name;
    }

    const { error } = await ctx.admin
      .from("giving_funds")
      .update(Object.fromEntries(Object.entries(after).filter(([column]) => column in next)))
      .eq("church_id", ctx.churchId)
      .eq("id", targetId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "update",
      entityType: "fund",
      entityId: targetId,
      before,
      after,
    });
    revalidateFunds();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't save that fund.");
  }
}

export async function setFundActive(fundId: string, active: boolean): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const targetId = parse(id, fundId, NOT_FOUND);
    const on = parse(z.boolean(), active, "Try again.");
    const funds = await churchFunds(ctx);
    const current = funds.find((row) => row.id === targetId);
    if (!current) throw new UserFacingError(NOT_FOUND);
    if (Boolean(current.is_active) === on) return { ok: true };
    if (!on) {
      const blocked = fundDeactivateBlock(
        { name: current.name as string, isDefault: Boolean(current.is_default) },
        funds.filter((row) => row.id !== targetId && row.is_active).length,
      );
      if (blocked) throw new UserFacingError(blocked);
    }
    const { error } = await ctx.admin
      .from("giving_funds")
      .update({ is_active: on })
      .eq("church_id", ctx.churchId)
      .eq("id", targetId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: on ? "reactivate" : "deactivate",
      entityType: "fund",
      entityId: targetId,
      before: { name: current.name, is_active: !on },
      after: { name: current.name, is_active: on },
    });
    revalidateFunds();
    return { ok: true };
  } catch (error) {
    return failed(error, active ? "We couldn't turn that fund back on." : "We couldn't turn that fund off.");
  }
}

// ---------------------------------------------------------------------------
// Categories & lines (chart of accounts)
// ---------------------------------------------------------------------------

function accountSnapshot(account: Pick<Account, "name" | "code" | "type" | "isCategory" | "isActive">) {
  return {
    name: account.name,
    code: account.code,
    type: account.type,
    is_category: account.isCategory,
    is_active: account.isActive,
  };
}

async function findAccount(ctx: Treasurer, accountId: string): Promise<{ account: Account; accounts: Account[] }> {
  const targetId = parse(id, accountId, NOT_FOUND);
  const accounts = await loadAccounts(ctx.admin, ctx.churchId);
  const account = accounts.find((a) => a.id === targetId);
  if (!account) throw new UserFacingError(NOT_FOUND);
  return { account, accounts };
}

function duplicateAmong(siblings: Account[], value: string, exceptId?: string): boolean {
  return siblings.some((a) => a.id !== exceptId && sameName(a.name, value));
}

const lineSchema = z.object({ parentId: id, name: name("line"), code });

export async function addLine(input: z.input<typeof lineSchema>): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const line = parse(lineSchema, input, "Check the line's details and try again.");
    const accounts = await loadAccounts(ctx.admin, ctx.churchId);
    const parent = accounts.find((a) => a.id === line.parentId && a.isCategory);
    if (!parent) throw new UserFacingError(NOT_FOUND);
    if (!parent.isActive) throw new UserFacingError(`Turn ${parent.name} back on before adding lines to it.`);
    const siblings = accounts.filter((a) => a.parentId === parent.id);
    if (duplicateAmong(siblings, line.name)) {
      throw new UserFacingError(`${parent.name} already has a line called ${line.name}.`);
    }
    const row = {
      church_id: ctx.churchId,
      parent_id: parent.id,
      code: line.code || null,
      name: line.name,
      type: parent.type,
      is_category: false,
      is_system: false,
      is_active: true,
      sort_order: nextSortOrder(siblings),
      created_by: ctx.auth.userId,
    };
    const { data, error } = await ctx.admin.from("finance_accounts").insert(row).select("id").single();
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "create",
      entityType: "account",
      entityId: data.id as string,
      after: { ...accountSnapshot({ ...line, code: row.code, type: parent.type, isCategory: false, isActive: true }), parent: parent.name },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't add that line.");
  }
}

const categorySchema = z.object({ type: z.enum(["income", "expense"]), name: name("category"), code });

export async function addCategory(input: z.input<typeof categorySchema>): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const category = parse(categorySchema, input, "Check the category's details and try again.");
    const accounts = await loadAccounts(ctx.admin, ctx.churchId);
    const siblings = accounts.filter((a) => !a.parentId && a.type === category.type);
    if (duplicateAmong(siblings, category.name)) {
      throw new UserFacingError(`You already have a category called ${category.name}.`);
    }
    const row = {
      church_id: ctx.churchId,
      parent_id: null,
      code: category.code || null,
      name: category.name,
      type: category.type,
      is_category: true,
      is_system: false,
      is_active: true,
      sort_order: nextSortOrder(siblings),
      created_by: ctx.auth.userId,
    };
    const { data, error } = await ctx.admin.from("finance_accounts").insert(row).select("id").single();
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "create",
      entityType: "account",
      entityId: data.id as string,
      after: accountSnapshot({ name: category.name, code: row.code, type: category.type, isCategory: true, isActive: true }),
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't add that category.");
  }
}

const accountEditSchema = z.object({ name: name("line"), code });

export async function updateAccount(accountId: string, input: z.input<typeof accountEditSchema>): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const edit = parse(accountEditSchema, input, "Check the name and code and try again.");
    const { account, accounts } = await findAccount(ctx, accountId);
    const siblings = accounts.filter((a) =>
      account.parentId ? a.parentId === account.parentId : !a.parentId && a.type === account.type,
    );
    if (duplicateAmong(siblings, edit.name, account.id)) {
      throw new UserFacingError(`There's already one called ${edit.name} here.`);
    }
    const nextCode = edit.code || null;
    if (edit.name === account.name && nextCode === account.code) return { ok: true };
    const { error } = await ctx.admin
      .from("finance_accounts")
      .update({ name: edit.name, code: nextCode })
      .eq("church_id", ctx.churchId)
      .eq("id", account.id);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "update",
      entityType: "account",
      entityId: account.id,
      before: { name: account.name, code: account.code, is_category: account.isCategory },
      after: { name: edit.name, code: nextCode, is_category: account.isCategory },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't save that change.");
  }
}

export async function setAccountActive(accountId: string, active: boolean): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const on = parse(z.boolean(), active, "Try again.");
    const { account, accounts } = await findAccount(ctx, accountId);
    if (account.isActive === on) return { ok: true };
    const blocked = on ? reactivateBlock(account, accounts) : deactivateBlock(account, accounts);
    if (blocked) throw new UserFacingError(blocked);
    const { error } = await ctx.admin
      .from("finance_accounts")
      .update({ is_active: on })
      .eq("church_id", ctx.churchId)
      .eq("id", account.id);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: on ? "reactivate" : "deactivate",
      entityType: "account",
      entityId: account.id,
      before: accountSnapshot(account),
      after: accountSnapshot({ ...account, isActive: on }),
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, active ? "We couldn't turn that back on." : "We couldn't turn that off.");
  }
}

export async function moveAccount(accountId: string, direction: "up" | "down"): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const dir = parse(z.enum(["up", "down"]), direction, "Try again.");
    const { account, accounts } = await findAccount(ctx, accountId);
    const order = reorderedSiblings(account, accounts, dir);
    if (!order) return { ok: true };
    const current = new Map(accounts.map((a) => [a.id, a.sortOrder]));
    const changes = order.filter((item) => current.get(item.id) !== item.sortOrder);
    for (const item of changes) {
      const { error } = await ctx.admin
        .from("finance_accounts")
        .update({ sort_order: item.sortOrder })
        .eq("church_id", ctx.churchId)
        .eq("id", item.id);
      if (error) throw error;
    }
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "reorder",
      entityType: "account",
      entityId: account.id,
      before: { name: account.name, is_category: account.isCategory, sort_order: account.sortOrder },
      after: {
        name: account.name,
        is_category: account.isCategory,
        direction: dir,
        sort_order: order.find((item) => item.id === account.id)?.sortOrder ?? account.sortOrder,
      },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't move that line.");
  }
}

async function usedIn(admin: SupabaseClient, table: string, column: string, churchId: string, accountId: string) {
  const { data, error } = await admin
    .from(table)
    .select(column)
    .eq("church_id", churchId)
    .eq(column, accountId)
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export async function deleteAccount(accountId: string): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const { account, accounts } = await findAccount(ctx, accountId);
    const [ledgerEntries, budgetLines, bills, expenseSplits, paidFrom] = await Promise.all([
      usedIn(ctx.admin, "finance_ledger_entries", "account_id", ctx.churchId, account.id),
      usedIn(ctx.admin, "finance_budget_lines", "account_id", ctx.churchId, account.id),
      usedIn(ctx.admin, "finance_bills", "account_id", ctx.churchId, account.id),
      usedIn(ctx.admin, "finance_expense_splits", "account_id", ctx.churchId, account.id),
      usedIn(ctx.admin, "finance_expenses", "paid_from_account_id", ctx.churchId, account.id),
    ]);
    const blocked = deleteBlock(account, {
      ledgerEntries,
      budgetLines,
      bills,
      expenseSplits,
      paidFrom,
      childLines: accounts.some((a) => a.parentId === account.id),
    });
    if (blocked) throw new UserFacingError(blocked);

    // A fund that counted gifts as this line goes back to automatic.
    const { error: fundError } = await ctx.admin
      .from("giving_funds")
      .update({ finance_income_account_id: null })
      .eq("church_id", ctx.churchId)
      .eq("finance_income_account_id", account.id);
    if (fundError) throw fundError;
    const { error } = await ctx.admin
      .from("finance_accounts")
      .delete()
      .eq("church_id", ctx.churchId)
      .eq("id", account.id);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "delete",
      entityType: "account",
      entityId: account.id,
      before: accountSnapshot(account),
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't delete that.");
  }
}

// ---------------------------------------------------------------------------
// Ministries
// ---------------------------------------------------------------------------

async function churchMinistries(ctx: Treasurer) {
  const { data, error } = await ctx.admin
    .from("finance_ministries")
    .select("id, name, is_active, sort_order")
    .eq("church_id", ctx.churchId);
  if (error) throw error;
  return data ?? [];
}

export async function addMinistry(ministryName: string): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const value = parse(name("ministry"), ministryName, "Give the ministry a name.");
    const existing = await churchMinistries(ctx);
    if (existing.some((row) => sameName(row.name, value))) {
      throw new UserFacingError(`You already have a ministry called ${value}.`);
    }
    const sortOrder = existing.reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), 0) + 10;
    const { data, error } = await ctx.admin
      .from("finance_ministries")
      .insert({ church_id: ctx.churchId, name: value, is_active: true, sort_order: sortOrder })
      .select("id")
      .single();
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "create",
      entityType: "ministry",
      entityId: data.id as string,
      after: { name: value },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't add that ministry.");
  }
}

export async function renameMinistry(ministryId: string, ministryName: string): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const targetId = parse(id, ministryId, NOT_FOUND);
    const value = parse(name("ministry"), ministryName, "Give the ministry a name.");
    const existing = await churchMinistries(ctx);
    const current = existing.find((row) => row.id === targetId);
    if (!current) throw new UserFacingError(NOT_FOUND);
    if (current.name === value) return { ok: true };
    if (existing.some((row) => row.id !== targetId && sameName(row.name, value))) {
      throw new UserFacingError(`You already have a ministry called ${value}.`);
    }
    const { error } = await ctx.admin
      .from("finance_ministries")
      .update({ name: value })
      .eq("church_id", ctx.churchId)
      .eq("id", targetId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "update",
      entityType: "ministry",
      entityId: targetId,
      before: { name: current.name },
      after: { name: value },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't rename that ministry.");
  }
}

export async function setMinistryActive(ministryId: string, active: boolean): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const targetId = parse(id, ministryId, NOT_FOUND);
    const on = parse(z.boolean(), active, "Try again.");
    const existing = await churchMinistries(ctx);
    const current = existing.find((row) => row.id === targetId);
    if (!current) throw new UserFacingError(NOT_FOUND);
    if (Boolean(current.is_active) === on) return { ok: true };
    const { error } = await ctx.admin
      .from("finance_ministries")
      .update({ is_active: on })
      .eq("church_id", ctx.churchId)
      .eq("id", targetId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: on ? "reactivate" : "deactivate",
      entityType: "ministry",
      entityId: targetId,
      before: { name: current.name, is_active: !on },
      after: { name: current.name, is_active: on },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, active ? "We couldn't turn that ministry back on." : "We couldn't turn that ministry off.");
  }
}

// ---------------------------------------------------------------------------
// People: finance roles for team members holding the Finance grant
// ---------------------------------------------------------------------------

export async function setFinanceRole(userId: string, role: FinanceRole): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const targetId = parse(id, userId, NOT_FOUND);
    const nextRole = parse(z.enum(["treasurer", "pastor", "board"]), role, "Pick a role from the list.");

    const { data: member, error: memberError } = await ctx.admin
      .from("church_users")
      .select("user_id, role, feature_permissions")
      .eq("church_id", ctx.churchId)
      .eq("user_id", targetId)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!member) throw new UserFacingError(NOT_FOUND);
    if (member.role === "admin") {
      throw new UserFacingError("Church admins are always treasurers in Finance.");
    }
    if (!parseFeatureKeys(member.feature_permissions).includes("finance")) {
      throw new UserFacingError("Give this person Finance access in Your Team first.");
    }

    const { data: existing, error: existingError } = await ctx.admin
      .from("finance_members")
      .select("role")
      .eq("church_id", ctx.churchId)
      .eq("user_id", targetId)
      .maybeSingle();
    if (existingError) throw existingError;
    const previous = (existing?.role as FinanceRole | undefined) ?? "board";
    if (existing && previous === nextRole) return { ok: true };

    const { error } = await ctx.admin
      .from("finance_members")
      .upsert({ church_id: ctx.churchId, user_id: targetId, role: nextRole }, { onConflict: "church_id,user_id" });
    if (error) throw error;
    const label = (await lookupPeople(ctx.admin, [targetId])).get(targetId);
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "set_role",
      entityType: "member",
      entityId: targetId,
      before: { role: previous },
      after: { role: nextRole, label: label?.name ?? label?.email ?? null },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't change that role.");
  }
}

// ---------------------------------------------------------------------------
// Close the books
// ---------------------------------------------------------------------------

export async function closeBooksMonth(periodEnd: string): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const end = parse(z.string().refine(isYmd), periodEnd, "Pick a month to close.");
    if (!isMonthEnd(end)) throw new UserFacingError("Pick a month to close.");
    const [settings, closedThrough] = await Promise.all([
      loadSettings(ctx.admin, ctx.churchId),
      loadClosedThrough(ctx.admin, ctx.churchId),
    ]);
    if (!settings) throw new UserFacingError("Finish setting up Finance first.");
    const next = nextMonthToClose(closedThrough, settings.booksStartDate, todayIn(ctx.timeZone));
    if (next.periodEnd !== end) {
      throw new UserFacingError("Months close in order. Refresh the page to see the next month to close.");
    }
    if (!next.canClose) throw new UserFacingError("You can close this month once it has ended.");
    const { error } = await ctx.admin.rpc("finance_close_period", {
      p_church_id: ctx.churchId,
      p_actor: ctx.auth.userId,
      p_period_end: end,
      p_reopen: false,
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't close that month.");
  }
}

export async function reopenBooksMonth(periodEnd: string): Promise<SettingsResult> {
  try {
    const ctx = await requireTreasurer();
    const end = parse(z.string().refine(isYmd), periodEnd, "Pick a month to reopen.");
    const closedThrough = await loadClosedThrough(ctx.admin, ctx.churchId);
    if (!closedThrough || closedThrough !== end) {
      throw new UserFacingError("Only the most recently closed month can be reopened.");
    }
    const { error } = await ctx.admin.rpc("finance_close_period", {
      p_church_id: ctx.churchId,
      p_actor: ctx.auth.userId,
      p_period_end: end,
      p_reopen: true,
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return failed(error, "We couldn't reopen that month.");
  }
}
