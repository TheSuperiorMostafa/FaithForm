import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { donationLines, payoutAllocation, type DonationRow, type PostingLine as Line } from "@/lib/finance/giving-postings";
import { todayIn, type Ymd } from "@/lib/finance/dates";
import { generalFund, loadAccounts, loadFunds, loadSettings, systemAccount } from "@/lib/finance/server";
import type { Account, Fund } from "@/lib/finance/types";

/**
 * Giving → ledger (spec §4.5, §6.3).
 *
 * Reads the gifts and payouts Giving already records and posts each one once.
 * Every posting carries a source_key ("donation:<id>", "refund:<id>",
 * "payout:<id>"), and the database refuses a second transaction with the same
 * key, so running this again, concurrently, or after a crash never doubles a
 * gift. It never writes to Giving's own tables.
 *
 *   Online gift:   Dr Stripe Clearing / Cr income        (in the gift's fund)
 *   Stripe fee:    Dr Bank & Processing Fees / Cr Clearing (same fund)
 *   Payout:        Dr Operating Checking / Cr Clearing   (split by fund)
 *   Cash/check:    Dr Undeposited Funds / Cr income
 *   Refund:        Dr income / Cr Stripe Clearing
 *
 * Designated gifts post to their own fund, never General: the most important
 * correctness rule in the system. Descriptions never carry donor names.
 */

type PayoutRow = { id: string; amount_cents: number; status: string; arrival_date: string | null; created_at: string };

export type SyncResult = { posted: number; skipped: number; failed: number };

function dateIn(timestamp: string, timeZone: string): Ymd {
  return todayIn(timeZone, new Date(timestamp));
}

async function existingKeys(admin: SupabaseClient, churchId: string): Promise<Set<string>> {
  const keys = new Set<string>();
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await admin
      .from("finance_ledger_transactions")
      .select("source_key")
      .eq("church_id", churchId)
      .in("source", ["giving", "cash_batch"])
      .not("source_key", "is", null)
      .range(from, from + page - 1);
    if (error) throw error;
    for (const row of data ?? []) keys.add(row.source_key as string);
    if (!data || data.length < page) break;
  }
  return keys;
}

async function post(
  admin: SupabaseClient,
  churchId: string,
  header: { txn_date: Ymd; description: string; source: string; source_key: string; source_ref?: string },
  lines: Line[],
): Promise<void> {
  const { error } = await admin.rpc("finance_post_transaction", {
    p_church_id: churchId,
    p_actor: null,
    p_header: header,
    p_lines: lines,
  });
  if (error) throw error;
}

function incomeAccountFor(
  row: DonationRow,
  fund: Fund | undefined,
  accounts: Account[],
): Account | null {
  if (fund?.incomeAccountId) {
    const chosen = accounts.find((a) => a.id === fund.incomeAccountId && a.type === "income" && !a.isCategory);
    if (chosen) return chosen;
  }
  if (row.metadata?.source === "offline") {
    const method = String(row.metadata?.payment_method ?? "");
    return systemAccount(accounts, method === "cash" ? "loose_plate" : "general_tithes");
  }
  return systemAccount(accounts, "online_giving");
}

/** Posts every gift, refund and payout since the books started. Safe to repeat. */
export async function syncGivingToLedger(
  admin: SupabaseClient,
  churchId: string,
  timeZone: string,
  options: { limit?: number } = {},
): Promise<SyncResult> {
  const result: SyncResult = { posted: 0, skipped: 0, failed: 0 };
  const settings = await loadSettings(admin, churchId);
  if (!settings?.setupCompletedAt || !settings.booksStartDate) return result;

  const [accounts, funds] = await Promise.all([loadAccounts(admin, churchId), loadFunds(admin, churchId)]);
  const clearing = systemAccount(accounts, "stripe_clearing");
  const undeposited = systemAccount(accounts, "undeposited_funds");
  const fees = systemAccount(accounts, "bank_fees");
  const checking = systemAccount(accounts, "operating_checking");
  const general = generalFund(funds);
  if (!clearing || !undeposited || !fees || !checking || !general) return result;

  const fundsById = new Map(funds.map((f) => [f.id, f]));
  const keys = await existingKeys(admin, churchId);
  const limit = options.limit ?? 500;
  // Gifts are dated in the church's time zone; a small margin before the
  // start date catches late-evening gifts, then the date check decides.
  const since = new Date(`${settings.booksStartDate}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 1);

  const { data: donations, error } = await admin
    .from("giving_donations")
    .select("id, amount_cents, status, fund_id, stripe_fee_cents, net_amount_cents, created_at, updated_at, metadata")
    .eq("church_id", churchId)
    .in("status", ["succeeded", "refunded", "disputed"])
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: true })
    .limit(5000);
  if (error) throw error;

  let budget = limit;
  for (const row of (donations ?? []) as DonationRow[]) {
    if (budget <= 0) break;
    const date = dateIn(row.created_at, timeZone);
    if (date < settings.booksStartDate || row.amount_cents <= 0) continue;
    const fund = row.fund_id && fundsById.has(row.fund_id) ? fundsById.get(row.fund_id)! : general;
    const income = incomeAccountFor(row, fund, accounts);
    if (!income) continue;

    const giftKey = `donation:${row.id}`;
    if (!keys.has(giftKey)) {
      budget--;
      try {
        const posting = donationLines({
          row,
          fundId: fund.id,
          incomeAccountId: income.id,
          clearingId: clearing.id,
          undepositedId: undeposited.id,
          feesId: fees.id,
        });
        await post(
          admin,
          churchId,
          { txn_date: date, description: posting.description, source: posting.source, source_key: giftKey, source_ref: row.id },
          posting.lines,
        );
        keys.add(giftKey);
        result.posted++;
      } catch (err) {
        result.failed++;
        console.error("[finance sync] Could not post a gift.", (err as Error).message);
      }
    } else {
      result.skipped++;
    }

    const refunded = row.status === "refunded" || row.status === "disputed";
    const refundKey = `refund:${row.id}`;
    if (refunded && row.metadata?.source !== "offline" && keys.has(giftKey) && !keys.has(refundKey)) {
      budget--;
      try {
        const refundDate = dateIn(row.updated_at, timeZone);
        await post(
          admin,
          churchId,
          {
            txn_date: refundDate < date ? date : refundDate,
            description: row.status === "disputed" ? "Disputed gift" : "Refunded gift",
            source: "giving",
            source_key: refundKey,
            source_ref: row.id,
          },
          [
            { account_id: income.id, fund_id: fund.id, amount_cents: row.amount_cents },
            { account_id: clearing.id, fund_id: fund.id, amount_cents: -row.amount_cents },
          ],
        );
        keys.add(refundKey);
        result.posted++;
      } catch (err) {
        result.failed++;
        console.error("[finance sync] Could not post a refund.", (err as Error).message);
      }
    }
  }

  const { data: payouts, error: payoutError } = await admin
    .from("giving_payouts")
    .select("id, amount_cents, status, arrival_date, created_at")
    .eq("church_id", churchId)
    .eq("status", "paid")
    .order("arrival_date", { ascending: true });
  if (payoutError) throw payoutError;

  for (const payout of (payouts ?? []) as PayoutRow[]) {
    if (budget <= 0) break;
    const key = `payout:${payout.id}`;
    if (keys.has(key) || payout.amount_cents <= 0) continue;
    const date = dateIn(payout.arrival_date ?? payout.created_at, timeZone);
    if (date < settings.booksStartDate) continue;
    budget--;
    try {
      const { data: held, error: heldError } = await admin.rpc("finance_account_totals", {
        p_church_id: churchId,
        p_from: null,
        p_to: date,
      });
      if (heldError) throw heldError;
      const byFund = new Map<string, number>();
      for (const row of (held ?? []) as { account_id: string; fund_id: string; amount_cents: number }[]) {
        if (row.account_id !== clearing.id) continue;
        byFund.set(row.fund_id, (byFund.get(row.fund_id) ?? 0) + Number(row.amount_cents));
      }
      const split = payoutAllocation(payout.amount_cents, byFund, general.id);
      const lines: Line[] = [];
      for (const [fundId, cents] of split) {
        if (!cents) continue;
        lines.push(
          { account_id: checking.id, fund_id: fundId, amount_cents: cents },
          { account_id: clearing.id, fund_id: fundId, amount_cents: -cents },
        );
      }
      await post(admin, churchId, { txn_date: date, description: "Online giving deposit", source: "giving", source_key: key, source_ref: payout.id }, lines);
      keys.add(key);
      result.posted++;
    } catch (err) {
      result.failed++;
      console.error("[finance sync] Could not post a payout.", (err as Error).message);
    }
  }

  return result;
}
