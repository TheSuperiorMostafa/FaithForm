import assert from "node:assert/strict";
import test from "node:test";

import { committedBills, dueLabel, nextDueAfter, owedDates, billsNeedingReminder } from "@/lib/finance/bills";
import { applyPercent, buildBudget, budgetSurplus, lineKey, spreadAnnual } from "@/lib/finance/budget-math";
import { buildSeedAccounts, DEFAULT_CHART } from "@/lib/finance/chart";
import {
  addMonths,
  fiscalPeriodOf,
  fiscalYearOf,
  fiscalYearRange,
  isYmd,
  presetRange,
} from "@/lib/finance/dates";
import { allocateCents, formatCents, parseDollarsToCents } from "@/lib/finance/money";
import { donationLines, payoutAllocation } from "@/lib/finance/giving-postings";
import type { Account, Bill, Fund } from "@/lib/finance/types";

test("money: cents round-trip and statement formatting", () => {
  assert.equal(parseDollarsToCents("1,234.5"), 123450);
  assert.equal(parseDollarsToCents("$12"), 1200);
  assert.equal(parseDollarsToCents(".07"), 7);
  assert.equal(parseDollarsToCents("12.345"), null);
  assert.equal(parseDollarsToCents("-3"), null);
  assert.equal(parseDollarsToCents("-3", { allowNegative: true }), -300);
  assert.equal(parseDollarsToCents("0"), null);
  assert.equal(parseDollarsToCents("abc"), null);
  assert.equal(formatCents(-123456), "($1,234.56)");
  assert.equal(formatCents(5000, { whole: true }), "$50");
});

test("money: allocation is exact", () => {
  const parts = allocateCents(100, [1, 1, 1]);
  assert.deepEqual(parts, [34, 33, 33]);
  for (const total of [0, 1, 99, 12345, 999999]) {
    const split = allocateCents(total, [3, 0, 7, 2]);
    assert.equal(split.reduce((a, b) => a + b, 0), total);
    assert.equal(split[1], 0);
  }
});

test("dates: month math never drifts and fiscal years are named for their end", () => {
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2027-01-31", 2), "2027-03-31");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.deepEqual(fiscalYearRange(2027, 1), { from: "2027-01-01", to: "2027-12-31" });
  assert.deepEqual(fiscalYearRange(2027, 7), { from: "2026-07-01", to: "2027-06-30" });
  assert.equal(fiscalYearOf("2026-08-15", 7), 2027);
  assert.equal(fiscalYearOf("2027-03-15", 7), 2027);
  assert.equal(fiscalPeriodOf("2026-07-01", 7), 1);
  assert.equal(fiscalPeriodOf("2027-06-30", 7), 12);
  assert.deepEqual(presetRange("quarter", "2027-02-10", 1), { from: "2027-01-01", to: "2027-03-31" });
  assert.deepEqual(presetRange("ytd", "2027-02-10", 1), { from: "2027-01-01", to: "2027-02-28" });
  assert.deepEqual(presetRange("quarter", "2026-08-10", 7), { from: "2026-07-01", to: "2026-09-30" });
  assert.ok(isYmd("2027-02-28"));
  assert.ok(!isYmd("2027-02-30"));
});

test("chart: every category's lines share its type and system keys are unique", () => {
  const rows = buildSeedAccounts("nazarene", (() => {
    let n = 0;
    return () => `id-${n++}`;
  })());
  const keys = rows.map((r) => r.systemKey).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length);
  for (const key of ["operating_checking", "stripe_clearing", "undeposited_funds", "bank_fees", "online_giving", "interfund_transfers"]) {
    assert.ok(keys.includes(key as never), `${key} is seeded`);
  }
  for (const row of rows.filter((r) => r.parentId)) {
    const parent = rows.find((r) => r.id === row.parentId)!;
    assert.equal(row.type, parent.type);
    assert.equal(row.isCategory, false);
  }
  assert.ok(rows.some((r) => r.name === "District Ministry Budget"), "Nazarene naming");
  assert.equal(DEFAULT_CHART.filter((c) => c.type === "expense").length, 8, "eight expense categories incl. Denominational");
});

const ACCOUNTS: Account[] = [
  { id: "cat-income", parentId: null, code: "4000", name: "Tithes", type: "income", isCategory: true, isSystem: true, systemKey: null, isActive: true, reportTag: null, sortOrder: 1 },
  { id: "tithes", parentId: "cat-income", code: "4010", name: "General Tithes", type: "income", isCategory: false, isSystem: true, systemKey: "general_tithes", isActive: true, reportTag: null, sortOrder: 2 },
  { id: "cat-staff", parentId: null, code: "5300", name: "Salary", type: "expense", isCategory: true, isSystem: true, systemKey: null, isActive: true, reportTag: null, sortOrder: 3 },
  { id: "salary", parentId: "cat-staff", code: "5310", name: "Pastor Salary", type: "expense", isCategory: false, isSystem: true, systemKey: null, isActive: true, reportTag: "pastor_salary", sortOrder: 4 },
  { id: "cat-util", parentId: null, code: "5200", name: "Utilities", type: "expense", isCategory: true, isSystem: true, systemKey: null, isActive: true, reportTag: null, sortOrder: 5 },
  { id: "electric", parentId: "cat-util", code: "5210", name: "Electric", type: "expense", isCategory: false, isSystem: true, systemKey: null, isActive: true, reportTag: null, sortOrder: 6 },
];

test("budget: last year +8% income / +4% expense with salary locked is exact, and months sum to annual", () => {
  const accounts = new Map(ACCOUNTS.map((a) => [a.id, a]));
  const pattern = [8, 7, 8, 8, 9, 7, 5, 5, 8, 9, 10, 16].map((v) => v * 10_000);
  const built = buildBudget({
    accounts,
    base: [
      { accountId: "tithes", fundId: "general", annualCents: 25_000_000, pattern },
      { accountId: "salary", fundId: "general", annualCents: 6_000_000 },
      { accountId: "electric", fundId: "general", annualCents: 1_234_567 },
    ],
    assumptions: { incomePct: 8, expensePct: 4, locked: [lineKey("salary", "general")], seasonality: "prior_year" },
  });
  const by = new Map(built.map((l) => [l.accountId, l]));
  assert.equal(by.get("tithes")!.annualCents, 27_000_000);
  assert.equal(by.get("salary")!.annualCents, 6_000_000);
  assert.equal(by.get("salary")!.rule, "locked");
  assert.equal(by.get("electric")!.annualCents, applyPercent(1_234_567, 4));
  for (const line of built) {
    assert.equal(line.months.length, 12);
    assert.equal(line.months.reduce((a, b) => a + b, 0), line.annualCents);
  }
  // Seasonality: December (largest weight) gets the most.
  const tithes = by.get("tithes")!.months;
  assert.equal(Math.max(...tithes), tithes[11]);
  const totals = budgetSurplus(built, accounts);
  assert.equal(totals.surplusCents, 27_000_000 - 6_000_000 - applyPercent(1_234_567, 4));
});

test("budget: fixed amounts beat locks beat line % beat category % beat global %", () => {
  const accounts = new Map(ACCOUNTS.map((a) => [a.id, a]));
  const base = [
    { accountId: "salary", fundId: "g", annualCents: 100_000 },
    { accountId: "electric", fundId: "g", annualCents: 100_000 },
  ];
  const fixed = buildBudget({ accounts, base, assumptions: { expensePct: 4, lineAmounts: { "salary:g": 120_000 }, locked: ["salary:g"] } });
  assert.equal(fixed[0].annualCents, 120_000);
  assert.equal(fixed[0].rule, "fixed");
  const category = buildBudget({ accounts, base, assumptions: { expensePct: 4, categoryPct: { "cat-util": 10 } } });
  assert.equal(category[1].annualCents, 110_000);
  assert.equal(category[1].rule, "category");
  const line = buildBudget({ accounts, base, assumptions: { expensePct: 4, categoryPct: { "cat-util": 10 }, linePct: { "electric:g": -5 } } });
  assert.equal(line[1].annualCents, 95_000);
  assert.deepEqual(spreadAnnual(1200, undefined, "even"), Array(12).fill(100));
});

const FUNDS: Fund[] = [
  { id: "general", name: "General", restriction: "unrestricted", description: null, targetCents: null, incomeAccountId: null, isDefault: true, isActive: true, sortOrder: 0 },
  { id: "building", name: "Building", restriction: "donor_restricted", description: null, targetCents: null, incomeAccountId: null, isDefault: false, isActive: true, sortOrder: 1 },
];

function bill(partial: Partial<Bill>): Bill {
  return {
    id: "b",
    name: "Electric",
    vendorId: null,
    vendorName: "Duke Energy",
    accountId: "electric",
    fundId: "general",
    ministryId: null,
    amountCents: 41_000,
    isVariable: true,
    frequency: "monthly",
    firstDueDate: "2027-01-31",
    nextDueDate: "2027-01-31",
    endDate: null,
    paymentMethod: "ach",
    autopay: false,
    reminderDays: null,
    notes: null,
    isActive: true,
    ...partial,
  };
}

test("bills: schedules anchor on the first due date and match the database", () => {
  assert.equal(nextDueAfter("2027-01-31", "monthly", null, "2027-01-31"), "2027-02-28");
  assert.equal(nextDueAfter("2027-01-31", "monthly", null, "2027-02-28"), "2027-03-31");
  assert.equal(nextDueAfter("2027-01-15", "quarterly", null, "2027-01-15"), "2027-04-15");
  assert.equal(nextDueAfter("2027-01-04", "weekly", null, "2027-01-04"), "2027-01-11");
  assert.equal(nextDueAfter("2027-01-15", "once", null, "2027-01-15"), null);
  assert.equal(nextDueAfter("2027-01-15", "monthly", "2027-03-01", "2027-02-15"), null);
  assert.deepEqual(owedDates(bill({}), "2027-04-01"), ["2027-01-31", "2027-02-28", "2027-03-31"]);
});

test("bills: committed counts overdue and upcoming due dates inside the horizon", () => {
  const committed = committedBills({
    bills: [
      bill({ id: "electric", nextDueDate: "2027-01-28", firstDueDate: "2027-01-28" }),
      bill({ id: "insurance", name: "Insurance", fundId: "general", frequency: "annually", amountCents: 250_000, firstDueDate: "2027-02-20", nextDueDate: "2027-02-20", isVariable: false }),
      bill({ id: "roof", name: "Roof loan", fundId: "building", amountCents: 90_000, firstDueDate: "2027-02-05", nextDueDate: "2027-02-05" }),
      bill({ id: "far", name: "Far away", firstDueDate: "2027-06-01", nextDueDate: "2027-06-01" }),
      bill({ id: "stopped", isActive: false }),
    ],
    funds: FUNDS,
    today: "2027-02-01",
    horizonDays: 30,
  });
  assert.deepEqual(
    committed.items.map((i) => `${i.billId}@${i.dueDate}`),
    ["electric@2027-01-28", "roof@2027-02-05", "insurance@2027-02-20", "electric@2027-02-28"],
  );
  assert.equal(committed.overdueCount, 1);
  assert.equal(committed.totalCents, 41_000 + 90_000 + 250_000 + 41_000);
  assert.equal(committed.unrestrictedCents, 41_000 + 250_000 + 41_000);
  assert.equal(dueLabel(-4), "4 days overdue");
  assert.equal(dueLabel(1), "Due tomorrow");
});

test("bills: reminders go out within the lead time and never for autopay", () => {
  const due = billsNeedingReminder(
    [
      bill({ id: "soon", nextDueDate: "2027-02-04" }),
      bill({ id: "later", nextDueDate: "2027-02-20" }),
      bill({ id: "auto", nextDueDate: "2027-02-02", autopay: true }),
      bill({ id: "custom", nextDueDate: "2027-02-12", reminderDays: 14 }),
    ],
    "2027-02-01",
    5,
  );
  assert.deepEqual(due.map((d) => d.bill.id), ["soon", "custom"]);
});

test("giving: a $100 Building gift posts to Building with its fee, and lines balance per fund", () => {
  const posting = donationLines({
    row: { amount_cents: 10_000, stripe_fee_cents: 320, net_amount_cents: 9_680, metadata: {} },
    fundId: "building",
    incomeAccountId: "online",
    clearingId: "clearing",
    undepositedId: "undeposited",
    feesId: "fees",
  });
  assert.equal(posting.source, "giving");
  assert.ok(posting.lines.every((l) => l.fund_id === "building"));
  assert.equal(posting.lines.reduce((s, l) => s + l.amount_cents, 0), 0);
  assert.deepEqual(
    posting.lines.filter((l) => l.account_id === "fees").map((l) => l.amount_cents),
    [320],
  );
  const cash = donationLines({
    row: { amount_cents: 2_000, stripe_fee_cents: 0, net_amount_cents: 2_000, metadata: { source: "offline", payment_method: "cash" } },
    fundId: "general",
    incomeAccountId: "plate",
    clearingId: "clearing",
    undepositedId: "undeposited",
    feesId: "fees",
  });
  assert.equal(cash.source, "cash_batch");
  assert.deepEqual(cash.lines.map((l) => [l.account_id, l.amount_cents]), [["undeposited", 2_000], ["plate", -2_000]]);
});

test("giving: payouts split by what each fund holds in clearing; extra goes to General", () => {
  const split = payoutAllocation(9_680, new Map([["building", 9_680]]), "general");
  assert.deepEqual([...split], [["building", 9_680]]);
  const mixed = payoutAllocation(15_000, new Map([["general", 6_000], ["building", 4_000]]), "general");
  assert.equal(mixed.get("general"), 6_000 + 5_000);
  assert.equal(mixed.get("building"), 4_000);
  const partial = payoutAllocation(5_000, new Map([["general", 6_000], ["building", 4_000]]), "general");
  assert.equal((partial.get("general") ?? 0) + (partial.get("building") ?? 0), 5_000);
  assert.equal(partial.get("general"), 3_000);
});
