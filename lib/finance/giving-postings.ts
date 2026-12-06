/**
 * The ledger lines for Giving's postings (spec §4.5). Pure, so the rules can
 * be tested without a database; lib/finance/giving-sync.ts posts them.
 */

import { allocateCents } from "@/lib/finance/money";

export type DonationRow = {
  id: string;
  amount_cents: number;
  status: string;
  fund_id: string | null;
  stripe_fee_cents: number | null;
  net_amount_cents: number | null;
  created_at: string;
  updated_at: string;
  metadata: Record<string, unknown> | null;
};

export type PostingLine = { account_id: string; fund_id: string; amount_cents: number; memo?: string };
type Line = PostingLine;

export function donationFee(row: Pick<DonationRow, "amount_cents" | "stripe_fee_cents" | "net_amount_cents">): number {
  if (row.net_amount_cents !== null && row.net_amount_cents !== undefined) {
    return Math.max(0, row.amount_cents - row.net_amount_cents);
  }
  return Math.max(0, row.stripe_fee_cents ?? 0);
}

/** The ledger lines for one gift. Pure, so the postings can be tested. */
export function donationLines(input: {
  row: Pick<DonationRow, "amount_cents" | "stripe_fee_cents" | "net_amount_cents" | "metadata">;
  fundId: string;
  incomeAccountId: string;
  clearingId: string;
  undepositedId: string;
  feesId: string;
}): { source: "giving" | "cash_batch"; description: string; lines: Line[] } {
  const { row, fundId } = input;
  const offline = row.metadata?.source === "offline";
  if (offline) {
    const method = String(row.metadata?.payment_method ?? "other");
    return {
      source: "cash_batch",
      description: method === "cash" ? "Cash gift" : method === "check" ? "Check gift" : "Offline gift",
      lines: [
        { account_id: input.undepositedId, fund_id: fundId, amount_cents: row.amount_cents },
        { account_id: input.incomeAccountId, fund_id: fundId, amount_cents: -row.amount_cents },
      ],
    };
  }
  const fee = Math.min(donationFee(row), row.amount_cents);
  const lines: Line[] = [
    { account_id: input.clearingId, fund_id: fundId, amount_cents: row.amount_cents },
    { account_id: input.incomeAccountId, fund_id: fundId, amount_cents: -row.amount_cents },
  ];
  if (fee > 0) {
    lines.push(
      { account_id: input.feesId, fund_id: fundId, amount_cents: fee, memo: "Processing fee" },
      { account_id: input.clearingId, fund_id: fundId, amount_cents: -fee, memo: "Processing fee" },
    );
  }
  return { source: "giving", description: "Online gift", lines };
}

/**
 * Splits a payout across funds by what each fund has waiting in Stripe
 * Clearing, so each fund's cash moves to the bank in proportion. Any part of
 * the payout beyond what clearing holds (gifts not posted yet) goes to the
 * General Fund.
 */
export function payoutAllocation(
  amountCents: number,
  clearingByFund: Map<string, number>,
  generalFundId: string,
): Map<string, number> {
  const entries = [...clearingByFund.entries()].filter(([, cents]) => cents > 0);
  const held = entries.reduce((s, [, cents]) => s + cents, 0);
  const result = new Map<string, number>();
  const covered = Math.min(amountCents, held);
  if (covered > 0) {
    const parts = allocateCents(covered, entries.map(([, cents]) => cents));
    entries.forEach(([fundId], i) => {
      if (parts[i]) result.set(fundId, parts[i]);
    });
  }
  const extra = amountCents - covered;
  if (extra !== 0) result.set(generalFundId, (result.get(generalFundId) ?? 0) + extra);
  return result;
}

