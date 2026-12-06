import assert from "node:assert/strict";
import test from "node:test";

import {
  deactivateBlock,
  deleteBlock,
  fundDeactivateBlock,
  nextMonthToClose,
  reactivateBlock,
  reorderedSiblings,
  restrictionBlock,
  slugifyFundName,
  uniqueSlug,
  type AccountUsage,
} from "@/components/finance/settings/rules";
import { resolveSettingsSection } from "@/components/finance/settings/sections";
import { auditPhrase, auditSentence, shortActorName } from "@/lib/finance/audit-labels";
import type { Account } from "@/lib/finance/types";

function account(overrides: Partial<Account> & Pick<Account, "id" | "name">): Account {
  return {
    parentId: null,
    code: null,
    type: "expense",
    isCategory: false,
    isSystem: false,
    systemKey: null,
    isActive: true,
    reportTag: null,
    sortOrder: 0,
    ...overrides,
  };
}

const utilities = account({ id: "cat", name: "Church Utilities", isCategory: true, sortOrder: 10 });
const electric = account({ id: "l1", name: "Electric", parentId: "cat", sortOrder: 10 });
const gas = account({ id: "l2", name: "Gas", parentId: "cat", sortOrder: 20 });
const water = account({ id: "l3", name: "Water & Sewer", parentId: "cat", sortOrder: 30, isActive: false });
const fees = account({ id: "fees", name: "Bank & Processing Fees", parentId: "cat", sortOrder: 40, systemKey: "bank_fees", isSystem: true });
const chart = [utilities, electric, gas, water, fees];

const unused: AccountUsage = {
  ledgerEntries: false,
  budgetLines: false,
  bills: false,
  expenseSplits: false,
  paidFrom: false,
  childLines: false,
};

// ---------------------------------------------------------------------------
// Turning lines off and on
// ---------------------------------------------------------------------------

test("system lines can never be turned off", () => {
  assert.match(deactivateBlock(fees, chart) ?? "", /on its own/);
});

test("a category with lines still on can't be turned off", () => {
  assert.match(deactivateBlock(utilities, chart) ?? "", /Turn off the lines in Church Utilities first\. 3 lines are/);
  const allOff = chart.map((a) => (a.parentId === "cat" ? { ...a, isActive: false, systemKey: null } : a));
  assert.equal(deactivateBlock(utilities, allOff), null);
});

test("an ordinary line can be turned off", () => {
  assert.equal(deactivateBlock(electric, chart), null);
});

test("a line can't be turned back on under a category that is off", () => {
  const offCategory = { ...utilities, isActive: false };
  assert.match(reactivateBlock(water, [offCategory, water]) ?? "", /Turn Church Utilities back on first/);
  assert.equal(reactivateBlock(water, chart), null);
});

// ---------------------------------------------------------------------------
// Deleting lines
// ---------------------------------------------------------------------------

test("a line with nothing recorded, budgeted or billed can be deleted", () => {
  assert.equal(deleteBlock(electric, unused), null);
});

test("any use blocks deleting a line", () => {
  assert.match(deleteBlock(electric, { ...unused, ledgerEntries: true }) ?? "", /amounts in the books/);
  assert.match(deleteBlock(electric, { ...unused, expenseSplits: true }) ?? "", /Spending is recorded/);
  assert.match(deleteBlock(electric, { ...unused, paidFrom: true }) ?? "", /Spending is recorded/);
  assert.match(deleteBlock(electric, { ...unused, bills: true }) ?? "", /A bill uses/);
  assert.match(deleteBlock(electric, { ...unused, budgetLines: true }) ?? "", /A budget uses/);
});

test("system lines and categories holding lines are never deleted", () => {
  assert.match(deleteBlock(fees, unused) ?? "", /can't be deleted/);
  assert.match(deleteBlock(utilities, { ...unused, childLines: true }) ?? "", /still holds lines/);
  assert.equal(deleteBlock(utilities, unused), null);
});

// ---------------------------------------------------------------------------
// Ordering
// ---------------------------------------------------------------------------

test("moving a line swaps it with its neighbour and respaces the siblings", () => {
  assert.deepEqual(reorderedSiblings(gas, chart, "up"), [
    { id: "l2", sortOrder: 10 },
    { id: "l1", sortOrder: 20 },
    { id: "l3", sortOrder: 30 },
    { id: "fees", sortOrder: 40 },
  ]);
  assert.equal(reorderedSiblings(electric, chart, "up"), null);
  assert.equal(reorderedSiblings(fees, chart, "down"), null);
});

test("tied sort orders still move", () => {
  const tied = [
    account({ id: "a", name: "Alpha", parentId: "cat" }),
    account({ id: "b", name: "Beta", parentId: "cat" }),
  ];
  assert.deepEqual(reorderedSiblings(tied[1], tied, "up"), [
    { id: "b", sortOrder: 10 },
    { id: "a", sortOrder: 20 },
  ]);
});

test("top-level categories reorder only among their own type", () => {
  const income = account({ id: "inc", name: "Tithes & Offerings", isCategory: true, type: "income", sortOrder: 5 });
  assert.equal(reorderedSiblings(utilities, [...chart, income], "up"), null);
});

// ---------------------------------------------------------------------------
// Funds
// ---------------------------------------------------------------------------

test("the main fund stays available for anything and stays on", () => {
  const general = { name: "General", isDefault: true };
  assert.match(restrictionBlock(general, "board_designated") ?? "", /main fund/);
  assert.equal(restrictionBlock(general, "unrestricted"), null);
  assert.equal(restrictionBlock({ name: "Building", isDefault: false }, "donor_restricted"), null);
  assert.match(fundDeactivateBlock(general, 3) ?? "", /main fund/);
  assert.match(fundDeactivateBlock({ name: "Building", isDefault: false }, 0) ?? "", /at least one fund/);
  assert.equal(fundDeactivateBlock({ name: "Building", isDefault: false }, 1), null);
});

test("fund slugs follow Giving's rules and stay unique per church", () => {
  assert.equal(slugifyFundName("  Café Building Fund! "), "cafe-building-fund");
  assert.equal(uniqueSlug("building", ["general"]), "building");
  assert.equal(uniqueSlug("building", ["building", "building-2"]), "building-3");
});

// ---------------------------------------------------------------------------
// Closing the books
// ---------------------------------------------------------------------------

test("the next month to close follows the latest close", () => {
  assert.deepEqual(nextMonthToClose("2026-10-31", "2026-01-01", "2026-12-06"), {
    periodEnd: "2026-11-30",
    canClose: true,
  });
});

test("the current month can't be closed until it has ended", () => {
  assert.deepEqual(nextMonthToClose("2026-11-30", null, "2026-12-06"), { periodEnd: "2026-12-31", canClose: false });
  assert.deepEqual(nextMonthToClose("2026-11-30", null, "2026-12-31"), { periodEnd: "2026-12-31", canClose: false });
  assert.deepEqual(nextMonthToClose("2026-11-30", null, "2027-01-01"), { periodEnd: "2026-12-31", canClose: true });
});

test("with nothing closed, start from the month the books began, else last month", () => {
  assert.deepEqual(nextMonthToClose(null, "2026-07-15", "2026-12-06"), { periodEnd: "2026-07-31", canClose: true });
  assert.deepEqual(nextMonthToClose(null, null, "2026-03-10"), { periodEnd: "2026-02-28", canClose: true });
  assert.deepEqual(nextMonthToClose("2027-01-31", null, "2027-03-01"), { periodEnd: "2027-02-28", canClose: true });
});

test("settings sections resolve from the query string", () => {
  assert.equal(resolveSettingsSection("funds"), "funds");
  assert.equal(resolveSettingsSection(["close"]), "close");
  assert.equal(resolveSettingsSection("nope"), "books");
  assert.equal(resolveSettingsSection(undefined), "books");
});

// ---------------------------------------------------------------------------
// History sentences
// ---------------------------------------------------------------------------

test("a void names what was voided and why", () => {
  assert.equal(
    auditSentence(
      { action: "void", entityType: "transaction", before: { status: "posted" }, after: { reason: "Entered twice" }, transactionSource: "expense" },
      "Mostafa",
    ),
    "Mostafa voided an expense: Entered twice",
  );
});

test("gift descriptions are never quoted, and automatic gifts are credited to FaithForm", () => {
  const row = {
    action: "post",
    entityType: "transaction",
    before: null,
    after: { header: { source: "giving", description: "Gift from Jane Doe" } },
  };
  assert.equal(auditSentence(row, null), "FaithForm recorded a gift");
  assert.equal(
    auditPhrase({ action: "post", entityType: "transaction", before: null, after: { header: { source: "transfer", description: "Roof savings" } } }),
    "recorded a transfer between funds: Roof savings",
  );
});

test("budgets, periods and bills read plainly", () => {
  assert.equal(
    auditPhrase({ action: "adopt", entityType: "budget", before: { status: "draft" }, after: { status: "adopted", note: "Board vote 11/17" } }),
    "adopted a budget: Board vote 11/17",
  );
  assert.equal(
    auditPhrase({ action: "close_period", entityType: "period", before: null, after: { period_end: "2026-11-30" } }),
    "closed the books through Nov 30, 2026",
  );
  assert.equal(
    auditPhrase({ action: "reopen_period", entityType: "period", before: null, after: { period_end: "2026-11-30" } }),
    "reopened November 2026",
  );
  assert.equal(
    auditPhrase({ action: "skip", entityType: "bill", before: null, after: { due_date: "2026-12-01" } }),
    "skipped a bill due Dec 1, 2026",
  );
  assert.equal(
    auditPhrase({ action: "create", entityType: "expense", before: null, after: { expense: { amount_cents: 12000, description: "Walmart" } } }),
    "recorded an expense of $120.00: Walmart",
  );
});

test("settings, funds, lines, ministries and roles say what changed", () => {
  assert.equal(
    auditPhrase({ action: "update", entityType: "settings", before: { fiscal_year_start_month: 1 }, after: { fiscal_year_start_month: 7 } }),
    "changed the fiscal year to start in July",
  );
  assert.equal(
    auditPhrase({ action: "update", entityType: "settings", before: { pastor_sees_individual_giving: false }, after: { pastor_sees_individual_giving: true } }),
    "let pastors see individual giving",
  );
  assert.equal(
    auditPhrase({
      action: "update",
      entityType: "settings",
      before: { bill_reminder_days: 5, committed_horizon_days: 30 },
      after: { bill_reminder_days: 7, committed_horizon_days: 45 },
    }),
    "updated Finance settings",
  );
  assert.equal(
    auditPhrase({ action: "update", entityType: "fund", before: { name: "Building", finance_restriction: "unrestricted" }, after: { name: "Building", finance_restriction: "board_designated" } }),
    "marked Building as set aside by the board",
  );
  assert.equal(
    auditPhrase({ action: "update", entityType: "fund", before: { name: "Building" }, after: { name: "Building Fund" } }),
    "renamed the fund Building to Building Fund",
  );
  assert.equal(
    auditPhrase({ action: "update", entityType: "account", before: { name: "Gas", is_category: false }, after: { name: "Natural Gas", is_category: false } }),
    "renamed the line Gas to Natural Gas",
  );
  assert.equal(
    auditPhrase({ action: "deactivate", entityType: "account", before: { name: "Snow Removal" }, after: { name: "Snow Removal", is_category: false } }),
    "turned off the line Snow Removal",
  );
  assert.equal(
    auditPhrase({ action: "create", entityType: "ministry", before: null, after: { name: "Youth" } }),
    "added the ministry Youth",
  );
  assert.equal(
    auditPhrase({ action: "set_role", entityType: "member", before: { role: "board" }, after: { role: "pastor", label: "Pat Lee" } }),
    "made Pat Lee a pastor in Finance",
  );
});

test("unknown combinations fall back to a plain sentence", () => {
  assert.equal(auditPhrase({ action: "frobnicate", entityType: "vendor", before: null, after: null }), "changed a payee");
  assert.equal(auditPhrase({ action: "create", entityType: "vendor", before: null, after: null }), "added a payee");
  assert.equal(auditPhrase({ action: "weird", entityType: "opening_balance", before: null, after: null }), "changed opening balance");
  assert.equal(auditSentence({ action: "weird", entityType: "budget", before: null, after: null }, null), "Someone changed a budget");
});

test("actor names shorten to a first name or the email's name", () => {
  assert.equal(shortActorName("Mostafa Mubarak", "m@example.org"), "Mostafa");
  assert.equal(shortActorName(null, "pat@example.org"), "pat");
  assert.equal(shortActorName(null, null), null);
});
