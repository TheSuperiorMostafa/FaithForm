import assert from "node:assert/strict";
import test from "node:test";

import { budgetSurplus, buildBudget, lineKey, toBudgetRows } from "@/lib/finance/budget-math";
import {
  baseFromActuals,
  baseFromPriorBudget,
  blankBase,
  budgetYearChoices,
  compareBudgets,
  defaultBudgetName,
  defaultBudgetYear,
  formatPct,
  groupByCategory,
  housingAllowanceBudgeted,
  parsePercent,
  pruneAssumptions,
  readAssumptions,
  restoreBuilder,
  ruleLabel,
  suffixedName,
} from "@/lib/finance/budget-builder";
import type { Account, BudgetLineRow, TotalsRow } from "@/lib/finance/types";

// A July fiscal year: FY 2026 runs July 2025 – June 2026.
const START = 7;
const FY_MONTHS = [
  "2025-07-01", "2025-08-01", "2025-09-01", "2025-10-01", "2025-11-01", "2025-12-01",
  "2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01", "2026-06-01",
];

function account(
  id: string,
  name: string,
  type: Account["type"],
  options: Partial<Pick<Account, "parentId" | "isCategory" | "reportTag" | "sortOrder" | "isActive">> = {},
): Account {
  return {
    id,
    parentId: options.parentId ?? null,
    code: null,
    name,
    type,
    isCategory: options.isCategory ?? false,
    isSystem: false,
    systemKey: null,
    isActive: options.isActive ?? true,
    reportTag: options.reportTag ?? null,
    sortOrder: options.sortOrder ?? 0,
  };
}

const ACCOUNTS: Account[] = [
  account("cat-tithes", "Tithes & Offerings", "income", { isCategory: true, sortOrder: 10 }),
  account("tithes", "General Tithes & Offerings", "income", { parentId: "cat-tithes", sortOrder: 11 }),
  account("online", "Online Giving", "income", { parentId: "cat-tithes", sortOrder: 12 }),
  account("cat-staff", "Salary & Benefits", "expense", { isCategory: true, sortOrder: 40 }),
  account("salary", "Pastor Salary", "expense", { parentId: "cat-staff", sortOrder: 41, reportTag: "pastor_salary" }),
  account("housing", "Pastor Housing Allowance", "expense", { parentId: "cat-staff", sortOrder: 42, reportTag: "pastor_housing" }),
  account("cat-util", "Church Utilities", "expense", { isCategory: true, sortOrder: 30 }),
  account("electric", "Electric", "expense", { parentId: "cat-util", sortOrder: 31 }),
  account("checking", "Operating Checking", "asset", { sortOrder: 1 }),
  account("old", "Old line", "expense", { parentId: "cat-util", sortOrder: 39, isActive: false }),
];
const MAP = new Map(ACCOUNTS.map((a) => [a.id, a]));
const GENERAL = "fund-general";
const BUILDING = "fund-building";

function row(accountId: string, month: string, amountCents: number, fundId = GENERAL, ministryId: string | null = null): TotalsRow {
  return { accountId, fundId, ministryId, month, amountCents };
}

/** Last fiscal year's ledger, as finance_account_totals returns it (signed, debit +). */
function priorYearTotals(): TotalsRow[] {
  const rows: TotalsRow[] = [];
  const tithes = [700_000, 700_000, 900_000, 900_000, 900_000, 1_500_000, 900_000, 900_000, 900_000, 900_000, 900_000, 900_000];
  FY_MONTHS.forEach((month, i) => {
    rows.push(row("tithes", month, -tithes[i])); // income is a credit
    rows.push(row("online", month, -300_037));
    rows.push(row("salary", month, 433_333));
    rows.push(row("housing", month, 150_000));
    rows.push(row("checking", month, 999_999)); // balance sheet: ignored
  });
  rows.push(row("tithes", "2026-03-01", 25_000)); // a refund in March
  rows.push(row("tithes", "2025-10-01", -500_000, BUILDING)); // a Building Fund gift
  const electric = [80_000, 85_000, 40_000, 40_000, 40_000, 40_000, 40_000, 40_000, 40_000, 40_000, 40_000, 40_000];
  FY_MONTHS.forEach((month, i) => {
    if (i === 2) {
      // September split across two ministries: one line in the budget.
      rows.push(row("electric", month, 20_000, GENERAL, "ministry-a"));
      rows.push(row("electric", month, 20_000, GENERAL, "ministry-b"));
    } else {
      rows.push(row("electric", month, electric[i]));
    }
  });
  return rows;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

test("acceptance: last year's actuals +8% income / +4% expense with salary locked is exact", () => {
  const base = baseFromActuals(priorYearTotals(), ACCOUNTS, START);

  const annualOf = (accountId: string, fundId = GENERAL) =>
    base.find((l) => l.accountId === accountId && l.fundId === fundId)?.annualCents;
  assert.equal(annualOf("tithes"), 10_975_000);
  assert.equal(annualOf("tithes", BUILDING), 500_000);
  assert.equal(annualOf("online"), 3_600_444);
  assert.equal(annualOf("salary"), 5_199_996);
  assert.equal(annualOf("housing"), 1_800_000);
  assert.equal(annualOf("electric"), 565_000);
  assert.equal(base.some((l) => l.accountId === "checking"), false, "balance-sheet lines are not budgeted");
  assert.equal(base.length, 6);

  const salaryKey = lineKey("salary", GENERAL);
  const assumptions = { incomePct: 8, expensePct: 4, locked: [salaryKey], seasonality: "prior_year" as const };
  const built = buildBudget({ base, accounts: MAP, assumptions });

  const builtOf = (accountId: string, fundId = GENERAL) => built.find((l) => l.accountId === accountId && l.fundId === fundId)!;
  assert.equal(builtOf("tithes").annualCents, 11_853_000);
  assert.equal(builtOf("tithes", BUILDING).annualCents, 540_000);
  assert.equal(builtOf("online").annualCents, 3_888_480); // 3,600,444 × 1.08 = 3,888,479.52
  assert.equal(builtOf("salary").annualCents, 5_199_996); // locked
  assert.equal(builtOf("salary").rule, "locked");
  assert.equal(builtOf("housing").annualCents, 1_872_000);
  assert.equal(builtOf("electric").annualCents, 587_600);

  assert.deepEqual(budgetSurplus(built, MAP), {
    incomeCents: 16_281_480,
    expenseCents: 7_659_596,
    surplusCents: 8_621_884,
  });

  for (const line of built) {
    assert.equal(line.months.length, 12);
    assert.equal(sum(line.months), line.annualCents, `${line.key} months add up to the year`);
    assert.ok(line.months.every((m) => Number.isInteger(m) && m >= 0));
  }
  // Seasonality: December (fiscal month 6) is the big giving month; summer dips.
  const tithes = builtOf("tithes").months;
  assert.equal(Math.max(...tithes), tithes[5]);
  assert.ok(tithes[0] < tithes[2]);
  // The locked salary keeps last year's even months exactly.
  assert.deepEqual(builtOf("salary").months, Array(12).fill(433_333));

  // What gets saved: 12 fiscal months per line, summing to the same totals.
  const rows = toBudgetRows(built);
  assert.equal(rows.length, built.length * 12);
  assert.ok(rows.every((r) => r.month >= 1 && r.month <= 12));
  assert.equal(sum(rows.filter((r) => r.accountId === "tithes" && r.fundId === GENERAL).map((r) => r.amountCents)), 11_853_000);

  // Spread evenly instead: still exact.
  const even = buildBudget({ base, accounts: MAP, assumptions: { ...assumptions, seasonality: "even" } });
  for (const line of even) assert.equal(sum(line.months), line.annualCents);
  assert.ok(Math.max(...even[0].months) - Math.min(...even[0].months) <= 1);
});

test("rules: fixed beats locked beats line % beats category % beats global %", () => {
  const base = baseFromActuals(priorYearTotals(), ACCOUNTS, START);
  const assumptions = {
    incomePct: 8,
    expensePct: 4,
    categoryPct: { "cat-util": 10 },
    linePct: { [lineKey("online", GENERAL)]: -5 },
    lineAmounts: { [lineKey("housing", GENERAL)]: 2_000_000 },
    locked: [lineKey("salary", GENERAL), lineKey("housing", GENERAL)],
  };
  const built = buildBudget({ base, accounts: MAP, assumptions });
  const label = (id: string) => ruleLabel(built.find((l) => l.accountId === id && l.fundId === GENERAL)!, MAP, assumptions);
  assert.equal(label("housing"), "Fixed by board");
  assert.equal(label("salary"), "Locked");
  assert.equal(label("online"), "−5% (this line)");
  assert.equal(label("electric"), "+10% (Church Utilities)");
  assert.equal(label("tithes"), "+8% (all income)");
  assert.equal(ruleLabel({ key: "x", accountId: "electric", rule: "global" }, MAP, { expensePct: 4 }), "+4% (all expenses)");
  assert.equal(ruleLabel({ key: "x", accountId: "electric", rule: "global" }, MAP, {}), "Same as last year");
  assert.equal(housingAllowanceBudgeted(built, MAP), 2_000_000);
});

test("starting points: blank and last year's budget", () => {
  const blank = blankBase(ACCOUNTS, GENERAL);
  assert.deepEqual(
    blank.map((l) => l.accountId),
    ["tithes", "online", "electric", "salary", "housing"],
    "active income then expense lines, by category order, no categories, no balance sheet, no inactive lines",
  );
  assert.ok(blank.every((l) => l.annualCents === 0 && l.fundId === GENERAL));

  const prior: BudgetLineRow[] = [];
  for (let month = 1; month <= 12; month++) {
    prior.push({ accountId: "electric", fundId: GENERAL, ministryId: null, month, amountCents: month === 1 ? 100_000 : 50_000 });
    prior.push({ accountId: "tithes", fundId: GENERAL, ministryId: null, month, amountCents: 1_000_000 });
  }
  const base = baseFromPriorBudget(prior, ACCOUNTS);
  assert.deepEqual(base.map((l) => [l.accountId, l.annualCents]), [["tithes", 12_000_000], ["electric", 650_000]]);
  assert.equal(base[1].pattern?.[0], 100_000);
});

test("default year: next year in the last three months of this one", () => {
  // January fiscal year.
  assert.equal(defaultBudgetYear("2026-09-30", 1), 2026);
  assert.equal(defaultBudgetYear("2026-10-01", 1), 2027);
  assert.equal(defaultBudgetYear("2026-12-06", 1), 2027);
  // July fiscal year: FY 2027 runs Jul 2026 – Jun 2027; its last quarter is April–June 2027.
  assert.equal(defaultBudgetYear("2026-12-06", 7), 2027);
  assert.equal(defaultBudgetYear("2027-04-02", 7), 2028);
  assert.deepEqual(budgetYearChoices("2026-12-06", 1), [2026, 2027]);
  assert.equal(defaultBudgetName(2027, 1), "2027 Budget");
  assert.equal(defaultBudgetName(2027, 7), "FY 2027 Budget");
  assert.equal(suffixedName("2027 Budget", "copy"), "2027 Budget (copy)");
  assert.equal(suffixedName("x".repeat(80), "copy").length, 80);
});

test("saved assumptions: base round-trips, junk is dropped, draft never re-applies a %", () => {
  const base = baseFromActuals(priorYearTotals(), ACCOUNTS, START);
  const assumptions = { incomePct: 8, expensePct: 4, locked: [lineKey("salary", GENERAL)], seasonality: "prior_year" as const };
  const built = buildBudget({ base, accounts: MAP, assumptions });
  const stored = JSON.parse(JSON.stringify({ ...assumptions, base }));

  const restored = restoreBuilder(stored, toBudgetRows(built), ACCOUNTS);
  const rebuilt = buildBudget({ base: restored.base, accounts: MAP, assumptions: restored.assumptions });
  assert.deepEqual(rebuilt.map((l) => l.annualCents), built.map((l) => l.annualCents));

  // Without a stored base, the saved months become the starting point, with no % on top.
  const fallback = restoreBuilder({}, toBudgetRows(built), ACCOUNTS);
  const again = buildBudget({ base: fallback.base, accounts: MAP, assumptions: fallback.assumptions });
  assert.equal(sum(again.map((l) => l.annualCents)), sum(built.map((l) => l.annualCents)));

  assert.deepEqual(
    readAssumptions({ incomePct: "8", expensePct: 4, linePct: { a: 5000, b: 3 }, lineAmounts: { c: -1, d: 10 }, seasonality: "weird", locked: [1, "k"] }),
    { expensePct: 4, linePct: { b: 3 }, lineAmounts: { d: 10 }, locked: ["k"] },
  );
  assert.deepEqual(readAssumptions(null), {});

  assert.deepEqual(
    pruneAssumptions({ incomePct: 1, linePct: { gone: 3, [lineKey("tithes", GENERAL)]: 2 }, locked: ["gone"] }, base),
    { incomePct: 1, linePct: { [lineKey("tithes", GENERAL)]: 2 } },
  );
});

test("percent boxes and labels", () => {
  assert.equal(parsePercent(""), undefined);
  assert.equal(parsePercent(" 8 "), 8);
  assert.equal(parsePercent("+4%"), 4);
  assert.equal(parsePercent("-2.5"), -2.5);
  assert.equal(parsePercent("−3"), -3);
  assert.equal(parsePercent("abc"), null);
  assert.equal(parsePercent("-101"), null);
  assert.equal(formatPct(8), "+8%");
  assert.equal(formatPct(-4), "−4%");
  assert.equal(formatPct(2.5), "+2.5%");
  assert.equal(formatPct(0), "0%");
});

test("groups and compare", () => {
  const base = baseFromActuals(priorYearTotals(), ACCOUNTS, START);
  const built = buildBudget({ base, accounts: MAP, assumptions: { incomePct: 8, expensePct: 4 } });
  const groups = groupByCategory(built, MAP);
  assert.deepEqual(groups.map((g) => g.name), ["Tithes & Offerings", "Church Utilities", "Salary & Benefits"]);
  assert.equal(groups[0].annualCents, sum(groups[0].lines.map((l) => l.annualCents)));

  const a = toBudgetRows(built);
  const b = toBudgetRows(buildBudget({ base, accounts: MAP, assumptions: { incomePct: 8, expensePct: 4, categoryPct: { "cat-util": 20 } } }));
  const result = compareBudgets(a, b, MAP);
  const util = result.groups.find((g) => g.categoryId === "cat-util")!;
  assert.equal(util.aCents, 587_600);
  assert.equal(util.bCents, 678_000);
  assert.equal(util.diffCents, 90_400);
  assert.equal(result.groups.find((g) => g.categoryId === "cat-tithes")!.diffCents, 0);
  assert.equal(result.a.surplusCents - result.b.surplusCents, 90_400);

  // A line only in one budget still shows, against zero.
  const onlyB = compareBudgets([], a.filter((r) => r.accountId === "electric"), MAP);
  assert.equal(onlyB.groups.length, 1);
  assert.equal(onlyB.groups[0].lines[0].aCents, 0);
});
