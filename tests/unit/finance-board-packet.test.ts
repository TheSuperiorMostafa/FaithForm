import "../support/stub-server-only";

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPacketFigures,
  checkNarrativeFigures,
  previousMonthEnd,
  ruleBasedNarrative,
} from "@/lib/finance/board-packet";
import type { Account, Fund, TotalsRow } from "@/lib/finance/types";

const account = (id: string, type: Account["type"], extra: Partial<Account> = {}): Account => ({
  id,
  parentId: null,
  code: null,
  name: id,
  type,
  isCategory: false,
  isSystem: false,
  systemKey: null,
  isActive: true,
  reportTag: null,
  sortOrder: 0,
  ...extra,
});

const accounts: Account[] = [
  account("Income", "income", { isCategory: true }),
  account("Gifts", "income", { parentId: "Income" }),
  account("Facilities", "expense", { isCategory: true }),
  account("Utilities", "expense", { parentId: "Facilities" }),
  account("Checking", "asset", { isSystem: true, systemKey: "operating_checking" }),
  account("Unrestricted", "net_assets", { isSystem: true, systemKey: "net_assets_unrestricted" }),
];

const funds: Fund[] = [
  {
    id: "general",
    name: "General",
    restriction: "unrestricted",
    description: null,
    targetCents: null,
    incomeAccountId: null,
    isDefault: true,
    isActive: true,
    sortOrder: 0,
  },
];

// November 2026: $5,000 in gifts, $1,234.56 on utilities. Debits positive.
const rows: TotalsRow[] = [
  { accountId: "Checking", fundId: "general", ministryId: null, month: "2026-11-01", amountCents: 500_000 },
  { accountId: "Gifts", fundId: "general", ministryId: null, month: "2026-11-01", amountCents: -500_000 },
  { accountId: "Utilities", fundId: "general", ministryId: null, month: "2026-11-01", amountCents: 123_456 },
  { accountId: "Checking", fundId: "general", ministryId: null, month: "2026-11-01", amountCents: -123_456 },
];

const figures = buildPacketFigures({
  periodEnd: "2026-11-30",
  startMonth: 1,
  accounts,
  funds,
  rows,
  budgets: [],
  reconciledThrough: "2026-10-31",
});

test("the packet covers the month before today", () => {
  assert.equal(previousMonthEnd("2026-12-06"), "2026-11-30");
  assert.equal(previousMonthEnd("2027-03-01"), "2027-02-28");
  assert.equal(previousMonthEnd("2027-01-15"), "2026-12-31");
});

test("packet figures add up the month", () => {
  assert.equal(figures.month.totalIncome.actualCents, 500_000);
  assert.equal(figures.month.totalExpense.actualCents, 123_456);
  assert.equal(figures.month.net.actualCents, 500_000 - 123_456);
});

test("the rule-based summary only uses numbers from the figures", () => {
  const text = ruleBasedNarrative(figures);
  assert.match(text, /November 2026/);
  assert.deepEqual(checkNarrativeFigures(text, figures), { ok: true, unmatched: [] });
});

test("a summary with a made-up number is caught", () => {
  const ok = checkNarrativeFigures("The church received $5,000 and spent $1,234.56.", figures);
  assert.equal(ok.ok, true);
  // Rounded to the precision written still matches.
  assert.equal(checkNarrativeFigures("Spending was about $1,235.", figures).ok, true);
  const bad = checkNarrativeFigures("The church received $6,000, up 12% on last year.", figures);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.unmatched, ["$6,000", "12%"]);
});
