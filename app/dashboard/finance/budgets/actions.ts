"use server";

import { z } from "zod";

import { UserFacingError } from "@/lib/errors/user-error";
import { lineKey, toBudgetRows, type BaseLine } from "@/lib/finance/budget-math";
import {
  MAX_BUDGET_LINES,
  MAX_PERCENT,
  MIN_PERCENT,
  baseFromActuals,
  baseFromPriorBudget,
  blankBase,
  buildForSave,
  pruneAssumptions,
  suffixedName,
  type BudgetSource,
  type StoredAssumptions,
} from "@/lib/finance/budget-builder";
import { fiscalLabel, fiscalYearRange, isYmd } from "@/lib/finance/dates";
import {
  audit,
  financeError,
  generalFund,
  isSetUp,
  loadBooks,
  requireTreasurer,
  revalidateFinance,
} from "@/lib/finance/server";
import type { Account, BudgetAssumptions, BudgetLineRow, Fund } from "@/lib/finance/types";

import { loadBudget, loadBudgetLines, loadTotalsPaged } from "./data";

/**
 * Budgets server actions. Each is a public endpoint: it checks the caller is
 * the church's treasurer, validates every id against the church's own books,
 * then writes with the service role scoped to that church. Line replacement
 * and adoption go through the atomic SQL functions, which audit themselves;
 * the rest audit here.
 */

type Fail = { ok: false; error: string };
type Result<T extends object = object> = ({ ok: true } & T) | Fail;
type Treasurer = Awaited<ReturnType<typeof requireTreasurer>>;

async function attempt<T extends object>(fallback: string, run: () => Promise<T>): Promise<Result<T>> {
  try {
    const value = await run();
    return { ok: true, ...value };
  } catch (error) {
    if (!(error instanceof UserFacingError)) console.error("[finance/budgets]", error);
    return { ok: false, error: financeError(error, fallback) };
  }
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new UserFacingError("Something in the budget isn't in the right format. Check it and try again.");
  return parsed.data;
}

const id = z.guid();
const year = z.number().int().min(2000).max(2200);
const cents = z.number().int().min(0).max(1_000_000_000_000);
const percent = z.number().finite().min(MIN_PERCENT).max(MAX_PERCENT);
const name = z.string().trim().min(1, "Give the budget a name.").max(80);
const source = z.enum(["prior_actuals", "prior_budget", "blank"]);

const baseLineSchema = z.object({
  accountId: id,
  fundId: id,
  annualCents: cents,
  pattern: z.array(z.number().int().min(-1_000_000_000_000).max(1_000_000_000_000)).length(12).optional(),
});

const assumptionsSchema = z.object({
  incomePct: percent.optional(),
  expensePct: percent.optional(),
  categoryPct: z.record(z.string().max(80), percent).optional(),
  lineAmounts: z.record(z.string().max(80), cents).optional(),
  linePct: z.record(z.string().max(80), percent).optional(),
  locked: z.array(z.string().max(80)).max(MAX_BUDGET_LINES).optional(),
  seasonality: z.enum(["even", "prior_year"]).optional(),
});

async function treasurerBooks() {
  const context = await requireTreasurer();
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) throw new UserFacingError("Finish setting up Finance before making a budget.");
  return { context, books, settings: books.settings };
}

async function editableBudget(context: Treasurer, budgetId: string) {
  const budget = await loadBudget(context.admin, context.churchId, budgetId);
  if (!budget) throw new UserFacingError("We couldn't find that budget. Someone may have deleted it. Refresh and try again.");
  if (budget.status === "adopted" || budget.status === "archived") throw new Error("finance_budget_locked");
  return budget;
}

/** Budget lines must be the church's own income or expense lines and funds. */
function checkLines(base: BaseLine[], accounts: Account[], funds: Fund[]): void {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const fundIds = new Set(funds.map((f) => f.id));
  const seen = new Set<string>();
  for (const line of base) {
    const account = accountById.get(line.accountId);
    if (!account || account.isCategory || (account.type !== "income" && account.type !== "expense")) {
      throw new Error("finance_invalid_account");
    }
    if (!fundIds.has(line.fundId)) throw new Error("finance_invalid_fund");
    const key = lineKey(line.accountId, line.fundId);
    if (seen.has(key)) throw new UserFacingError("That line and fund are already in the budget.");
    seen.add(key);
  }
}

function rowsForRpc(rows: BudgetLineRow[]) {
  return rows.map((row) => ({
    account_id: row.accountId,
    fund_id: row.fundId,
    ministry_id: row.ministryId,
    month: row.month,
    amount_cents: row.amountCents,
  }));
}

async function replaceLines(
  context: Treasurer,
  budgetId: string,
  assumptions: StoredAssumptions,
  rows: BudgetLineRow[],
): Promise<void> {
  const { error } = await context.admin.rpc("finance_replace_budget_lines", {
    p_church_id: context.churchId,
    p_actor: context.auth.userId,
    p_budget_id: budgetId,
    p_assumptions: assumptions,
    p_lines: rowsForRpc(rows),
  });
  if (error) throw error;
}

async function adoptedBudgetLines(context: Treasurer, fiscalYear: number) {
  const { data, error } = await context.admin
    .from("finance_budgets")
    .select("id, name")
    .eq("church_id", context.churchId)
    .eq("fiscal_year", fiscalYear)
    .eq("status", "adopted")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const lines = await loadBudgetLines(context.admin, context.churchId, [data.id as string]);
  return { id: data.id as string, name: data.name as string, rows: lines.get(data.id as string) ?? [] };
}

// ---------------------------------------------------------------------------
// Start a budget
// ---------------------------------------------------------------------------

export type BudgetSourcesInfo = {
  priorLabel: string;
  actuals: { lines: number; incomeCents: number; expenseCents: number };
  priorBudget: { name: string; incomeCents: number; expenseCents: number } | null;
};

/** What a new budget for this year could start from (shown in "Start a budget"). */
export async function getBudgetSources(fiscalYear: number): Promise<Result<{ sources: BudgetSourcesInfo }>> {
  return attempt("We couldn't look up last year's numbers.", async () => {
    const fy = parse(year, fiscalYear);
    const { context, books, settings } = await treasurerBooks();
    const start = settings.fiscalYearStartMonth;
    const prior = fiscalYearRange(fy - 1, start);
    const accounts = new Map(books.accounts.map((a) => [a.id, a]));
    const [totals, priorBudget] = await Promise.all([
      loadTotalsPaged(context.admin, context.churchId, prior.from, prior.to),
      adoptedBudgetLines(context, fy - 1),
    ]);
    const base = baseFromActuals(totals, accounts, start);
    const sumBy = (lines: BaseLine[], type: "income" | "expense") =>
      lines.reduce((s, l) => (accounts.get(l.accountId)?.type === type ? s + l.annualCents : s), 0);
    const priorBase = priorBudget ? baseFromPriorBudget(priorBudget.rows, accounts) : [];
    return {
      sources: {
        priorLabel: fiscalLabel(fy - 1, start),
        actuals: { lines: base.length, incomeCents: sumBy(base, "income"), expenseCents: sumBy(base, "expense") },
        priorBudget: priorBudget
          ? { name: priorBudget.name, incomeCents: sumBy(priorBase, "income"), expenseCents: sumBy(priorBase, "expense") }
          : null,
      },
    };
  });
}

export async function createBudget(input: {
  fiscalYear: number;
  name: string;
  startFrom: BudgetSource;
}): Promise<Result<{ budgetId: string }>> {
  return attempt("We couldn't start the budget.", async () => {
    const values = parse(z.object({ fiscalYear: year, name, startFrom: source }), input);
    const { context, books, settings } = await treasurerBooks();
    const start = settings.fiscalYearStartMonth;
    const accounts = new Map(books.accounts.map((a) => [a.id, a]));
    const priorLabel = fiscalLabel(values.fiscalYear - 1, start);

    let base: BaseLine[];
    if (values.startFrom === "prior_actuals") {
      const prior = fiscalYearRange(values.fiscalYear - 1, start);
      base = baseFromActuals(await loadTotalsPaged(context.admin, context.churchId, prior.from, prior.to), accounts, start);
      if (!base.length) {
        throw new UserFacingError(
          `We didn't find any income or spending recorded for ${priorLabel}. Start with a blank budget instead.`,
        );
      }
    } else if (values.startFrom === "prior_budget") {
      const prior = await adoptedBudgetLines(context, values.fiscalYear - 1);
      if (!prior) throw new UserFacingError(`There's no adopted budget for ${priorLabel}. Start with a blank budget instead.`);
      base = baseFromPriorBudget(prior.rows, accounts);
    } else {
      const general = generalFund(books.funds);
      if (!general) throw new UserFacingError("Add a General fund in Finance settings first.");
      base = blankBase(books.accounts, general.id);
    }
    if (base.length > MAX_BUDGET_LINES) throw new UserFacingError("That budget has too many lines to build here.");

    const assumptions: BudgetAssumptions = {
      incomePct: 0,
      expensePct: 0,
      seasonality: values.startFrom === "blank" ? "even" : "prior_year",
    };
    const { data, error } = await context.admin
      .from("finance_budgets")
      .insert({
        church_id: context.churchId,
        fiscal_year: values.fiscalYear,
        name: values.name,
        status: "draft",
        based_on: values.startFrom,
        assumptions: { ...assumptions, base },
        created_by: context.auth.userId,
      })
      .select("id")
      .single();
    if (error) throw error;
    const budgetId = data.id as string;
    try {
      await replaceLines(context, budgetId, { ...assumptions, base }, toBudgetRows(buildForSave(base, assumptions, accounts)));
    } catch (failure) {
      // Don't leave an empty budget behind.
      await context.admin.from("finance_budgets").delete().eq("id", budgetId).eq("church_id", context.churchId);
      throw failure;
    }
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: "create",
      entityType: "budget",
      entityId: budgetId,
      after: { name: values.name, fiscal_year: values.fiscalYear, based_on: values.startFrom, lines: base.length },
    });
    revalidateFinance();
    return { budgetId };
  });
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

/** Saves the builder: the server rebuilds the months from the lines and rules, never trusting sent totals. */
export async function saveBudget(input: {
  budgetId: string;
  base: BaseLine[];
  assumptions: BudgetAssumptions;
}): Promise<Result<{ savedAt: string }>> {
  return attempt("We couldn't save the budget.", async () => {
    const values = parse(
      z.object({ budgetId: id, base: z.array(baseLineSchema).max(MAX_BUDGET_LINES), assumptions: assumptionsSchema }),
      input,
    );
    const { context, books } = await treasurerBooks();
    await editableBudget(context, values.budgetId);
    const base: BaseLine[] = values.base.map((l) =>
      l.pattern ? { accountId: l.accountId, fundId: l.fundId, annualCents: l.annualCents, pattern: l.pattern } : { accountId: l.accountId, fundId: l.fundId, annualCents: l.annualCents },
    );
    checkLines(base, books.accounts, books.funds);

    const categoryIds = new Set(books.accounts.filter((a) => a.isCategory).map((a) => a.id));
    const assumptions = pruneAssumptions(values.assumptions, base);
    if (assumptions.categoryPct) {
      const kept = Object.fromEntries(Object.entries(assumptions.categoryPct).filter(([k]) => categoryIds.has(k)));
      if (Object.keys(kept).length) assumptions.categoryPct = kept;
      else delete assumptions.categoryPct;
    }
    const built = buildForSave(base, assumptions, books.accounts);
    await replaceLines(context, values.budgetId, { ...assumptions, base }, toBudgetRows(built));
    revalidateFinance();
    return { savedAt: new Date().toISOString() };
  });
}

export async function renameBudget(input: { budgetId: string; name: string }): Promise<Result> {
  return attempt("We couldn't rename the budget.", async () => {
    const values = parse(z.object({ budgetId: id, name }), input);
    const context = await requireTreasurer();
    const budget = await editableBudget(context, values.budgetId);
    const { error } = await context.admin
      .from("finance_budgets")
      .update({ name: values.name })
      .eq("id", budget.id)
      .eq("church_id", context.churchId)
      .in("status", ["draft", "proposed"]);
    if (error) throw error;
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: "rename",
      entityType: "budget",
      entityId: budget.id,
      before: { name: budget.name },
      after: { name: values.name },
    });
    revalidateFinance();
    return {};
  });
}

/** Duplicates a budget and its lines as a new draft. From an adopted budget, it's an amendment. */
export async function copyBudget(input: { budgetId: string }): Promise<Result<{ budgetId: string; name: string }>> {
  return attempt("We couldn't copy the budget.", async () => {
    const values = parse(z.object({ budgetId: id }), input);
    const context = await requireTreasurer();
    const source = await loadBudget(context.admin, context.churchId, values.budgetId);
    if (!source) throw new UserFacingError("We couldn't find that budget. Refresh and try again.");
    const amending = source.status === "adopted" || source.status === "archived";
    const copyName = suffixedName(source.name, amending ? "amended" : "copy");
    const lines = (await loadBudgetLines(context.admin, context.churchId, [source.id])).get(source.id) ?? [];
    const { data, error } = await context.admin
      .from("finance_budgets")
      .insert({
        church_id: context.churchId,
        fiscal_year: source.fiscalYear,
        name: copyName,
        status: "draft",
        based_on: source.basedOn,
        assumptions: source.rawAssumptions ?? {},
        amends_budget_id: amending ? source.id : null,
        created_by: context.auth.userId,
      })
      .select("id")
      .single();
    if (error) throw error;
    const budgetId = data.id as string;
    try {
      await replaceLines(context, budgetId, (source.rawAssumptions ?? {}) as StoredAssumptions, lines);
    } catch (failure) {
      await context.admin.from("finance_budgets").delete().eq("id", budgetId).eq("church_id", context.churchId);
      throw failure;
    }
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: amending ? "amend_copy" : "copy",
      entityType: "budget",
      entityId: budgetId,
      before: { copied_from: source.id, name: source.name, status: source.status },
      after: { name: copyName },
    });
    revalidateFinance();
    return { budgetId, name: copyName };
  });
}

/** Draft ⇄ Proposed. Adopting has its own action. */
export async function setBudgetStatus(input: {
  budgetId: string;
  status: "draft" | "proposed";
}): Promise<Result> {
  return attempt("We couldn't change the budget's status.", async () => {
    const values = parse(z.object({ budgetId: id, status: z.enum(["draft", "proposed"]) }), input);
    const context = await requireTreasurer();
    const budget = await editableBudget(context, values.budgetId);
    if (budget.status === values.status) return {};
    const { error } = await context.admin
      .from("finance_budgets")
      .update({ status: values.status })
      .eq("id", budget.id)
      .eq("church_id", context.churchId)
      .in("status", ["draft", "proposed"]);
    if (error) throw error;
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: "status",
      entityType: "budget",
      entityId: budget.id,
      before: { status: budget.status },
      after: { status: values.status },
    });
    revalidateFinance();
    return {};
  });
}

/** Deletes a draft or proposed budget. Adopted and archived budgets are the board's record. */
export async function deleteBudget(input: { budgetId: string }): Promise<Result> {
  return attempt("We couldn't delete the budget.", async () => {
    const values = parse(z.object({ budgetId: id }), input);
    const context = await requireTreasurer();
    const budget = await editableBudget(context, values.budgetId);
    const { error } = await context.admin
      .from("finance_budgets")
      .delete()
      .eq("id", budget.id)
      .eq("church_id", context.churchId)
      .in("status", ["draft", "proposed"]);
    if (error) throw error;
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: "delete",
      entityType: "budget",
      entityId: budget.id,
      before: { name: budget.name, fiscal_year: budget.fiscalYear, status: budget.status },
    });
    revalidateFinance();
    return {};
  });
}

export async function adoptBudget(input: { budgetId: string; adoptedOn: string; note: string }): Promise<Result> {
  return attempt("We couldn't adopt the budget.", async () => {
    const values = parse(
      z.object({
        budgetId: id,
        adoptedOn: z.string().refine(isYmd),
        note: z.string().trim().max(300),
      }),
      input,
    );
    const context = await requireTreasurer();
    await editableBudget(context, values.budgetId);
    const { error } = await context.admin.rpc("finance_adopt_budget", {
      p_church_id: context.churchId,
      p_actor: context.auth.userId,
      p_budget_id: values.budgetId,
      p_adopted_on: values.adoptedOn,
      p_note: values.note || null,
    });
    if (error) throw error;
    revalidateFinance();
    return {};
  });
}

// ---------------------------------------------------------------------------
// Housing allowance (IRC §107): we record the board's designation and remind.
// ---------------------------------------------------------------------------

export async function recordHousingAllowance(input: {
  fiscalYear: number;
  ministerName: string;
  amountCents: number;
  designatedOn: string;
  minutesNote: string;
}): Promise<Result> {
  return attempt("We couldn't record the housing allowance.", async () => {
    const values = parse(
      z.object({
        fiscalYear: year,
        ministerName: z.string().trim().min(1).max(120),
        amountCents: cents,
        designatedOn: z.string().refine(isYmd),
        minutesNote: z.string().trim().max(500),
      }),
      input,
    );
    const context = await requireTreasurer();
    const { data, error } = await context.admin
      .from("finance_housing_allowances")
      .insert({
        church_id: context.churchId,
        fiscal_year: values.fiscalYear,
        minister_name: values.ministerName,
        amount_cents: values.amountCents,
        designated_on: values.designatedOn,
        minutes_note: values.minutesNote || null,
        created_by: context.auth.userId,
      })
      .select("id")
      .single();
    if (error) throw error;
    await audit(context.admin, {
      churchId: context.churchId,
      actorId: context.auth.userId,
      action: "record_housing_allowance",
      entityType: "housing_allowance",
      entityId: data.id as string,
      after: {
        fiscal_year: values.fiscalYear,
        minister_name: values.ministerName,
        amount_cents: values.amountCents,
        designated_on: values.designatedOn,
      },
    });
    revalidateFinance();
    return {};
  });
}
