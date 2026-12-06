import assert from "node:assert/strict";
import test from "node:test";

import {
  expenseFiltersToQuery,
  expenseRangeDates,
  findVendorByName,
  fundCashFromTotals,
  guardrailWarnings,
  parseExpenseFilters,
  receiptMime,
  receiptProblem,
  remainingLabel,
  scheduleNextDue,
  splitRemaining,
  validateSplits,
  vendorPrefillLine,
} from "@/lib/finance/expense-input";

const FUND_GENERAL = { id: "f-gen", name: "General Fund", restriction: "unrestricted" as const, isActive: true };
const FUND_BUILDING = { id: "f-bld", name: "Building Fund", restriction: "donor_restricted" as const, isActive: true };
const FUND_MISSIONS = { id: "f-mis", name: "Missions", restriction: "board_designated" as const, isActive: true };
const FUNDS = [FUND_GENERAL, FUND_BUILDING, FUND_MISSIONS];
const ACCOUNTS = [
  { id: "a-kitchen", name: "Kitchen Supplies" },
  { id: "a-building", name: "Building & Property Improvements" },
  { id: "a-mission", name: "Mission Trips" },
];

test("splits: remaining amount is live and tolerant of half-typed rows", () => {
  assert.equal(splitRemaining(10_000, [{ amount: "40" }, { amount: "" }]), 6_000);
  assert.equal(splitRemaining(10_000, [{ amount: "40" }, { amount: "60.00" }]), 0);
  assert.equal(splitRemaining(10_000, [{ amount: "4o" }]), 10_000);
  assert.equal(splitRemaining(null, [{ amount: "5" }]), -500);
  assert.equal(remainingLabel(0), "Adds up to the total");
  assert.equal(remainingLabel(1_250), "$12.50 left to place");
  assert.equal(remainingLabel(-350), "$3.50 over the total");
});

test("splits: rows must have a line, a fund and add up to the total exactly", () => {
  const row = (accountId: string, fundId: string, amount: string, ministryId = "") => ({ accountId, fundId, amount, ministryId });
  assert.deepEqual(validateSplits(8_412, [row("a-kitchen", "f-gen", "")]), {
    ok: true,
    splits: [{ accountId: "a-kitchen", fundId: "f-gen", ministryId: null, amountCents: 8_412 }],
  });
  const split = validateSplits(10_000, [row("a-kitchen", "f-gen", "70"), row("a-mission", "f-mis", "30", "m-1")]);
  assert.ok(split.ok);
  assert.deepEqual(
    split.splits.map((s) => [s.accountId, s.amountCents, s.ministryId]),
    [
      ["a-kitchen", 7_000, null],
      ["a-mission", 3_000, "m-1"],
    ],
  );

  const short = validateSplits(10_000, [row("a-kitchen", "f-gen", "70"), row("a-mission", "f-mis", "20")]);
  assert.equal(short.ok, false);
  assert.match(!short.ok ? short.error : "", /Place the other \$10\.00/);
  const over = validateSplits(10_000, [row("a-kitchen", "f-gen", "70"), row("a-mission", "f-mis", "40")]);
  assert.match(!over.ok ? over.error : "", /\$10\.00 more than the total/);
  assert.equal(validateSplits(10_000, [row("", "f-gen", "100")]).ok, false);
  assert.equal(validateSplits(10_000, [row("a-kitchen", "", "100")]).ok, false);
  assert.equal(validateSplits(0, [row("a-kitchen", "f-gen", "")]).ok, false);
  assert.match((validateSplits(10_000, [row("a-kitchen", "f-gen", "100"), row("a-kitchen", "f-gen", "0")]) as { error: string }).error, /Row 2/);
});

test("vendor memory pre-fills only a live expense line", () => {
  const accounts = [
    { id: "a-kitchen", type: "expense" as const, isCategory: false, isActive: true },
    { id: "a-old", type: "expense" as const, isCategory: false, isActive: false },
    { id: "a-cat", type: "expense" as const, isCategory: true, isActive: true },
    { id: "a-cash", type: "asset" as const, isCategory: false, isActive: true },
  ];
  assert.equal(vendorPrefillLine({ defaultAccountId: "a-kitchen" }, accounts), "a-kitchen");
  assert.equal(vendorPrefillLine({ defaultAccountId: "a-old" }, accounts), null);
  assert.equal(vendorPrefillLine({ defaultAccountId: "a-cat" }, accounts), null);
  assert.equal(vendorPrefillLine({ defaultAccountId: "a-cash" }, accounts), null);
  assert.equal(vendorPrefillLine({ defaultAccountId: null }, accounts), null);
  assert.equal(vendorPrefillLine(null, accounts), null);
});

test("vendor names match ignoring case and extra spaces", () => {
  const vendors = [{ name: "Walmart" }, { name: "Duke  Energy" }];
  assert.equal(findVendorByName(vendors, "  walmart ")?.name, "Walmart");
  assert.equal(findVendorByName(vendors, "duke energy")?.name, "Duke  Energy");
  assert.equal(findVendorByName(vendors, "Walmar"), null);
  assert.equal(findVendorByName(vendors, "   "), null);
});

test("fund cash sums asset and liability rows per fund", () => {
  const accounts = [
    { id: "cash", type: "asset" as const },
    { id: "card", type: "liability" as const },
    { id: "kitchen", type: "expense" as const },
  ];
  const cash = fundCashFromTotals(
    [
      { accountId: "cash", fundId: "f-bld", amountCents: 50_000 },
      { accountId: "cash", fundId: "f-bld", amountCents: -10_000 },
      { accountId: "card", fundId: "f-bld", amountCents: -5_000 },
      { accountId: "kitchen", fundId: "f-bld", amountCents: 99_999 },
      { accountId: "cash", fundId: "f-gen", amountCents: 1_000 },
    ],
    accounts,
  );
  assert.deepEqual(cash, { "f-bld": 35_000, "f-gen": 1_000 });
});

test("guardrail warns when a restricted fund would go below zero, never for General", () => {
  const warnings = guardrailWarnings({
    splits: [
      { accountId: "a-mission", fundId: "f-mis", amountCents: 30_000 },
      { accountId: "a-mission", fundId: "f-mis", amountCents: 30_000 },
      { accountId: "a-kitchen", fundId: "f-gen", amountCents: 9_999_999 },
    ],
    funds: FUNDS,
    accounts: ACCOUNTS,
    fundCash: { "f-mis": 50_000, "f-gen": 100 },
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Missions has \$500\.00 on hand\. This would leave it \$100\.00 short/);

  const fine = guardrailWarnings({
    splits: [{ accountId: "a-mission", fundId: "f-mis", amountCents: 50_000 }],
    funds: FUNDS,
    accounts: ACCOUNTS,
    fundCash: { "f-mis": 50_000 },
  });
  assert.deepEqual(fine, []);
});

test("guardrail warns when a General expense uses a line named for a set-aside fund", () => {
  const warnings = guardrailWarnings({
    splits: [{ accountId: "a-building", fundId: "f-gen", amountCents: 1_000 }],
    funds: FUNDS,
    accounts: ACCOUNTS,
    fundCash: {},
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Building & Property Improvements is often paid from the Building Fund fund/);

  // The same line paid from the Building fund itself is fine (it has the money).
  assert.deepEqual(
    guardrailWarnings({
      splits: [{ accountId: "a-building", fundId: "f-bld", amountCents: 1_000 }],
      funds: FUNDS,
      accounts: ACCOUNTS,
      fundCash: { "f-bld": 5_000 },
    }),
    [],
  );
  // "Fund" alone never matches, and a plain line raises nothing.
  assert.deepEqual(
    guardrailWarnings({
      splits: [{ accountId: "a-kitchen", fundId: "f-gen", amountCents: 1_000 }],
      funds: FUNDS,
      accounts: ACCOUNTS,
      fundCash: {},
    }),
    [],
  );
});

test("filters round-trip through the URL and ignore junk", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  const filters = parseExpenseFilters({ range: "last_month", fund: id, vendor: "not-a-uuid", receipt: "missing", show: "60" });
  assert.equal(filters.range, "last_month");
  assert.equal(filters.fundId, id);
  assert.equal(filters.vendorId, null);
  assert.equal(filters.missingReceipt, true);
  assert.equal(filters.show, 75);
  assert.equal(expenseFiltersToQuery(filters), `range=last_month&fund=${id}&receipt=missing&show=75`);

  const defaults = parseExpenseFilters({ range: "decade", show: "-3" });
  assert.equal(defaults.range, "all");
  assert.equal(defaults.show, 25);
  assert.equal(expenseFiltersToQuery(defaults), "");
});

test("date presets are calendar ranges in the church's today", () => {
  assert.deepEqual(expenseRangeDates("month", "2026-12-06"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(expenseRangeDates("last_month", "2027-01-15"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(expenseRangeDates("last_month", "2027-03-31"), { from: "2027-02-01", to: "2027-02-28" });
  assert.deepEqual(expenseRangeDates("year", "2026-12-06"), { from: "2026-01-01", to: "2026-12-31" });
  assert.equal(expenseRangeDates("all", "2026-12-06"), null);
});

test("new bills start at the first due date, or the next one from today when it's past", () => {
  const today = "2026-12-06";
  assert.equal(scheduleNextDue({ firstDueDate: "2026-12-15", frequency: "monthly", endDate: null, today }), "2026-12-15");
  assert.equal(scheduleNextDue({ firstDueDate: "2026-12-06", frequency: "monthly", endDate: null, today }), "2026-12-06");
  assert.equal(scheduleNextDue({ firstDueDate: "2026-01-31", frequency: "monthly", endDate: null, today }), "2026-12-31");
  assert.equal(scheduleNextDue({ firstDueDate: "2026-03-01", frequency: "quarterly", endDate: null, today }), "2027-03-01");
  assert.equal(scheduleNextDue({ firstDueDate: "2026-11-01", frequency: "once", endDate: null, today }), null);
  assert.equal(scheduleNextDue({ firstDueDate: "2026-01-15", frequency: "monthly", endDate: "2026-11-30", today }), null);
});

test("editing a schedule keeps paid history and keeps overdue dates owed", () => {
  const today = "2026-12-06";
  // Paid through Nov 15: the next owed date on the new schedule follows it.
  assert.equal(
    scheduleNextDue({ firstDueDate: "2026-01-20", frequency: "monthly", endDate: null, today, lastSettled: "2026-11-15" }),
    "2026-11-20",
  );
  // Never paid and already overdue on Nov 1: moving the day to the 3rd keeps Nov 3 owed.
  assert.equal(
    scheduleNextDue({ firstDueDate: "2026-01-03", frequency: "monthly", endDate: null, today, previousNextDue: "2026-11-01" }),
    "2026-11-03",
  );
  // Never paid, not overdue: counts from today.
  assert.equal(
    scheduleNextDue({ firstDueDate: "2026-01-03", frequency: "monthly", endDate: null, today, previousNextDue: "2026-12-20" }),
    "2027-01-03",
  );
});

test("receipts: photo or PDF up to 4MB, HEIC by extension", () => {
  assert.equal(receiptMime({ type: "image/jpeg", name: "r.jpg" }), "image/jpeg");
  assert.equal(receiptMime({ type: "", name: "IMG_0001.HEIC" }), "image/heic");
  assert.equal(receiptMime({ type: "image/heif", name: "x.heif" }), "image/heic");
  assert.equal(receiptMime({ type: "application/octet-stream", name: "scan.pdf" }), "application/pdf");
  assert.equal(receiptMime({ type: "image/gif", name: "r.gif" }), null);
  assert.equal(receiptMime({ type: "text/plain", name: "r.pdf" }), null);
  assert.equal(receiptProblem({ type: "application/pdf", name: "a.pdf", size: 4 * 1024 * 1024 }), null);
  assert.match(receiptProblem({ type: "application/pdf", name: "a.pdf", size: 4 * 1024 * 1024 + 1 }) ?? "", /4MB/);
  assert.match(receiptProblem({ type: "image/gif", name: "a.gif", size: 10 }) ?? "", /photo/);
});
