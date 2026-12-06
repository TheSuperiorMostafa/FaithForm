"use server";

import { z } from "zod";

import { UserFacingError } from "@/lib/errors/user-error";
import { buildSeedAccounts, DENOMINATIONS, type Denomination } from "@/lib/finance/chart";
import { addDays, isYmd, todayIn } from "@/lib/finance/dates";
import { syncGivingToLedger } from "@/lib/finance/giving-sync";
import { allocateCents, formatCents } from "@/lib/finance/money";
import {
  audit,
  financeError,
  generalFund,
  loadAccounts,
  loadFunds,
  loadSettings,
  loadTotals,
  requireSystemAccount,
  requireTreasurer,
  revalidateFinance,
} from "@/lib/finance/server";
import { ensureDefaultFunds } from "@/lib/giving/funds";

type Fail = { ok: false; error: string };

const ymd = z.string().refine(isYmd, "Pick a date.");
const cents = z.number().int().min(0).max(100_000_000_000);
const restriction = z.enum(["unrestricted", "board_designated", "donor_restricted"]);

const setupSchema = z.object({
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  booksStartDate: ymd,
  denomination: z.enum(DENOMINATIONS.map((d) => d.value) as [Denomination, ...Denomination[]]),
  funds: z
    .array(
      z.object({
        id: z.string().uuid().nullable(),
        name: z.string().trim().min(1, "Name each fund.").max(60),
        restriction,
        openingCents: cents,
      }),
    )
    .min(1)
    .max(40),
  checkingCents: cents,
  savingsCents: cents,
});

export type SetupInput = z.infer<typeof setupSchema>;

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "fund"
  );
}

/**
 * The setup wizard's one write (spec §6.1): settings, the default chart of
 * accounts for the denomination, each fund's restriction, and the opening
 * balances as one balanced transaction dated the day before the books start.
 * Fund balances must add up to the bank balance, or nothing is saved.
 */
export async function completeFinanceSetup(input: SetupInput): Promise<{ ok: true } | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const parsed = setupSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the setup details.");
    const data = parsed.data;

    const bank = data.checkingCents + data.savingsCents;
    const funded = data.funds.reduce((s, f) => s + f.openingCents, 0);
    if (bank !== funded) {
      throw new UserFacingError(
        `Your funds add up to ${formatCents(funded)}, but your bank accounts hold ${formatCents(bank)}. They need to match.`,
      );
    }
    if (!data.funds.some((f) => f.restriction === "unrestricted")) {
      throw new UserFacingError("Keep at least one fund available for anything (usually General).");
    }

    const existing = await loadSettings(admin, churchId);
    if (existing?.setupCompletedAt) throw new UserFacingError("Finance is already set up.");

    const { error: settingsError } = await admin.from("finance_settings").upsert({
      church_id: churchId,
      fiscal_year_start_month: data.fiscalYearStartMonth,
      books_start_date: data.booksStartDate,
      denomination: data.denomination,
    });
    if (settingsError) throw settingsError;

    // Chart of accounts: seeded once. A retried setup keeps what's there.
    let accounts = await loadAccounts(admin, churchId);
    if (!accounts.length) {
      const rows = buildSeedAccounts(data.denomination).map((a) => ({
        id: a.id,
        church_id: churchId,
        parent_id: a.parentId,
        code: a.code,
        name: a.name,
        type: a.type,
        is_category: a.isCategory,
        is_system: a.isSystem,
        system_key: a.systemKey,
        report_tag: a.reportTag,
        sort_order: a.sortOrder,
        created_by: context.auth.userId,
      }));
      // Categories first so every line's parent exists.
      const { error: catError } = await admin.from("finance_accounts").insert(rows.filter((r) => !r.parent_id));
      if (catError) throw catError;
      const { error: lineError } = await admin.from("finance_accounts").insert(rows.filter((r) => r.parent_id));
      if (lineError) throw lineError;
      accounts = await loadAccounts(admin, churchId);
    }

    // Funds are the church's giving funds.
    await ensureDefaultFunds(churchId);
    const current = await loadFunds(admin, churchId);
    const fundIds = new Map<number, string>();
    let order = current.reduce((m, f) => Math.max(m, f.sortOrder), 0) + 1;
    for (const [index, fund] of data.funds.entries()) {
      if (fund.id) {
        const match = current.find((f) => f.id === fund.id);
        if (!match) throw new UserFacingError("One of those funds was removed. Refresh and try again.");
        const { error } = await admin
          .from("giving_funds")
          .update({ name: fund.name, finance_restriction: fund.restriction })
          .eq("church_id", churchId)
          .eq("id", fund.id);
        if (error) throw error;
        fundIds.set(index, fund.id);
      } else {
        let slug = slugify(fund.name);
        if (current.some((f) => f.name.toLowerCase() === fund.name.toLowerCase())) {
          throw new UserFacingError(`You already have a fund called ${fund.name}.`);
        }
        const { data: taken } = await admin.from("giving_funds").select("slug").eq("church_id", churchId);
        const slugs = new Set((taken ?? []).map((r) => r.slug as string));
        for (let n = 2; slugs.has(slug); n++) slug = `${slugify(fund.name)}-${n}`;
        const { data: inserted, error } = await admin
          .from("giving_funds")
          .insert({
            church_id: churchId,
            name: fund.name,
            slug,
            sort_order: order++,
            is_active: true,
            finance_restriction: fund.restriction,
          })
          .select("id")
          .single();
        if (error) throw error;
        fundIds.set(index, inserted.id as string);
      }
    }

    // Opening balances: each fund's share of checking and savings, against
    // net assets (restricted or not), so every fund balances on its own.
    const checking = requireSystemAccount(accounts, "operating_checking");
    const savings = requireSystemAccount(accounts, "savings");
    const unrestrictedNa = requireSystemAccount(accounts, "net_assets_unrestricted");
    const restrictedNa = requireSystemAccount(accounts, "net_assets_restricted");
    const weights = data.funds.map((f) => f.openingCents);
    const checkingParts = allocateCents(data.checkingCents, weights);
    const lines: { account_id: string; fund_id: string; amount_cents: number; memo: string }[] = [];
    data.funds.forEach((fund, index) => {
      if (!fund.openingCents) return;
      const fundId = fundIds.get(index)!;
      const fromChecking = Math.min(checkingParts[index], fund.openingCents);
      const fromSavings = fund.openingCents - fromChecking;
      if (fromChecking) lines.push({ account_id: checking.id, fund_id: fundId, amount_cents: fromChecking, memo: "Opening balance" });
      if (fromSavings) lines.push({ account_id: savings.id, fund_id: fundId, amount_cents: fromSavings, memo: "Opening balance" });
      lines.push({
        account_id: fund.restriction === "unrestricted" ? unrestrictedNa.id : restrictedNa.id,
        fund_id: fundId,
        amount_cents: -fund.openingCents,
        memo: "Opening balance",
      });
    });
    if (lines.length >= 2) {
      const { error } = await admin.rpc("finance_post_transaction", {
        p_church_id: churchId,
        p_actor: context.auth.userId,
        p_header: {
          txn_date: addDays(data.booksStartDate, -1),
          description: "Opening balances",
          source: "opening",
          source_key: "opening",
        },
        p_lines: lines,
      });
      if (error) throw error;
    }

    const { error: doneError } = await admin
      .from("finance_settings")
      .update({ setup_completed_at: new Date().toISOString() })
      .eq("church_id", churchId);
    if (doneError) throw doneError;

    await audit(admin, {
      churchId,
      actorId: context.auth.userId,
      action: "setup",
      entityType: "settings",
      after: { ...data },
    });

    // Bring Giving in now so the first Overview is already complete.
    await syncGivingToLedger(admin, churchId, context.timeZone).catch(() => {
      console.error("[finance] Giving sync after setup failed; the daily job will retry.");
    });

    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: financeError(error, "We couldn't finish setting up Finance. Nothing was saved to your books.") };
  }
}

/**
 * Cash and checks recorded in Giving sit in Undeposited Funds until they're
 * taken to the bank. This moves each fund's undeposited amount to checking.
 */
export async function recordBankDeposit(input: { date: string }): Promise<{ ok: true; cents: number } | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    if (!isYmd(input.date)) throw new UserFacingError("Pick the deposit date.");
    if (input.date > todayIn(context.timeZone)) throw new UserFacingError("The deposit date can't be in the future.");
    const accounts = await loadAccounts(admin, churchId);
    const undeposited = requireSystemAccount(accounts, "undeposited_funds");
    const checking = requireSystemAccount(accounts, "operating_checking");
    const totals = await loadTotals(admin, churchId, null, input.date);
    const byFund = new Map<string, number>();
    for (const row of totals) {
      if (row.accountId !== undeposited.id) continue;
      byFund.set(row.fundId, (byFund.get(row.fundId) ?? 0) + row.amountCents);
    }
    const lines = [...byFund.entries()]
      .filter(([, amount]) => amount > 0)
      .flatMap(([fundId, amount]) => [
        { account_id: checking.id, fund_id: fundId, amount_cents: amount },
        { account_id: undeposited.id, fund_id: fundId, amount_cents: -amount },
      ]);
    const total = lines.filter((l) => l.amount_cents > 0).reduce((s, l) => s + l.amount_cents, 0);
    if (!total) throw new UserFacingError("There's no cash or checks waiting to be deposited.");
    const { error } = await admin.rpc("finance_post_transaction", {
      p_church_id: churchId,
      p_actor: context.auth.userId,
      p_header: { txn_date: input.date, description: "Bank deposit: cash and checks", source: "deposit" },
      p_lines: lines,
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, cents: total };
  } catch (error) {
    return { ok: false, error: financeError(error, "We couldn't record the deposit.") };
  }
}

const transferSchema = z.object({
  fromFundId: z.string().uuid(),
  toFundId: z.string().uuid(),
  amountCents: z.number().int().min(1).max(100_000_000_000),
  date: ymd,
  note: z.string().trim().max(200).optional(),
});

/**
 * An interfund transfer (spec §7): the board moves money between funds. Each
 * fund balances through the Interfund Transfers line; cash moves with it.
 */
export async function transferBetweenFunds(input: z.infer<typeof transferSchema>): Promise<{ ok: true } | Fail> {
  try {
    const context = await requireTreasurer();
    const { admin, churchId } = context;
    const parsed = transferSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the transfer.");
    const data = parsed.data;
    if (data.fromFundId === data.toFundId) throw new UserFacingError("Pick two different funds.");
    const [accounts, funds] = await Promise.all([loadAccounts(admin, churchId), loadFunds(admin, churchId)]);
    const from = funds.find((f) => f.id === data.fromFundId);
    const to = funds.find((f) => f.id === data.toFundId);
    if (!from || !to) throw new UserFacingError("Pick funds from the list.");
    const checking = requireSystemAccount(accounts, "operating_checking");
    const transfers = requireSystemAccount(accounts, "interfund_transfers");
    const note = data.note?.trim();
    const { error } = await admin.rpc("finance_post_transaction", {
      p_church_id: churchId,
      p_actor: context.auth.userId,
      p_header: {
        txn_date: data.date,
        description: `Transfer from ${from.name} to ${to.name}${note ? `: ${note}` : ""}`,
        source: "transfer",
      },
      p_lines: [
        { account_id: transfers.id, fund_id: from.id, amount_cents: data.amountCents, memo: note },
        { account_id: checking.id, fund_id: from.id, amount_cents: -data.amountCents, memo: note },
        { account_id: checking.id, fund_id: to.id, amount_cents: data.amountCents, memo: note },
        { account_id: transfers.id, fund_id: to.id, amount_cents: -data.amountCents, memo: note },
      ],
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: financeError(error, "We couldn't move that money between funds.") };
  }
}

/** The Overview's "Bring in new gifts" button; also runs on every Overview load. */
export async function syncGivingNow(): Promise<{ ok: true; posted: number } | Fail> {
  try {
    const context = await requireTreasurer();
    const result = await syncGivingToLedger(context.admin, context.churchId, context.timeZone);
    revalidateFinance();
    return { ok: true, posted: result.posted };
  } catch (error) {
    return { ok: false, error: financeError(error, "We couldn't bring in the latest gifts.") };
  }
}

/** Funds offered in the setup wizard, with sensible restriction guesses. */
export async function loadSetupFunds(): Promise<
  { ok: true; funds: { id: string; name: string; restriction: z.infer<typeof restriction> }[] } | Fail
> {
  try {
    const context = await requireTreasurer();
    await ensureDefaultFunds(context.churchId);
    const funds = (await loadFunds(context.admin, context.churchId)).filter((f) => f.isActive);
    const general = generalFund(funds);
    return {
      ok: true,
      funds: funds.map((f) => ({
        id: f.id,
        name: f.name,
        restriction: f.id === general?.id ? "unrestricted" : f.restriction === "unrestricted" ? "donor_restricted" : f.restriction,
      })),
    };
  } catch (error) {
    return { ok: false, error: financeError(error, "We couldn't load your funds.") };
  }
}
