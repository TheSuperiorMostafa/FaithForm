/**
 * Bills (accounts payable, cash basis). A bill is a schedule; each due date on
 * it is an occurrence that is either paid (it became an expense), skipped, or
 * still owed. Owed occurrences inside the horizon are "committed": money that
 * is already spoken for even though it has not left the bank.
 *
 * `nextDueAfter` mirrors public.finance_bill_due_after in migration 0188, so
 * the page and the database always agree on the next due date.
 */

import { addDays, addMonths, daysBetween, type Ymd } from "@/lib/finance/dates";
import type { Bill, BillFrequency, Fund } from "@/lib/finance/types";

const STEP_MONTHS: Partial<Record<BillFrequency, number>> = { monthly: 1, quarterly: 3, annually: 12 };

/** The nth occurrence (0 = first) counted from the anchor, so days never drift. */
export function occurrence(firstDue: Ymd, frequency: BillFrequency, n: number): Ymd {
  if (frequency === "once") return firstDue;
  if (frequency === "weekly") return addDays(firstDue, 7 * n);
  return addMonths(firstDue, (STEP_MONTHS[frequency] ?? 1) * n);
}

export function nextDueAfter(firstDue: Ymd, frequency: BillFrequency, endDate: Ymd | null, after: Ymd): Ymd | null {
  let candidate: Ymd | null;
  if (frequency === "once") {
    candidate = firstDue > after ? firstDue : null;
  } else {
    let n = 0;
    candidate = firstDue;
    while (candidate <= after) {
      n += 1;
      if (n > 5000) return null;
      candidate = occurrence(firstDue, frequency, n);
    }
  }
  if (candidate && endDate && candidate > endDate) return null;
  return candidate;
}

/** Owed due dates of a bill from its next due date through `through`. */
export function owedDates(bill: Pick<Bill, "firstDueDate" | "frequency" | "endDate" | "nextDueDate">, through: Ymd): Ymd[] {
  const dates: Ymd[] = [];
  let due = bill.nextDueDate;
  while (due && due <= through && dates.length < 60) {
    dates.push(due);
    due = nextDueAfter(bill.firstDueDate, bill.frequency, bill.endDate, due);
  }
  return dates;
}

export type CommittedItem = {
  billId: string;
  name: string;
  vendorName: string | null;
  dueDate: Ymd;
  amountCents: number;
  isVariable: boolean;
  autopay: boolean;
  fundId: string;
  overdue: boolean;
  daysUntil: number;
};

export type Committed = {
  through: Ymd;
  totalCents: number;
  /** The part owed from funds that are available for anything. */
  unrestrictedCents: number;
  overdueCount: number;
  items: CommittedItem[];
};

/**
 * Everything owed from today through `horizonDays` ahead, including anything
 * already overdue, soonest first.
 */
export function committedBills(input: {
  bills: Bill[];
  funds: Fund[];
  today: Ymd;
  horizonDays: number;
}): Committed {
  const through = addDays(input.today, input.horizonDays);
  const unrestricted = new Set(input.funds.filter((f) => f.restriction === "unrestricted").map((f) => f.id));
  const items: CommittedItem[] = [];
  for (const bill of input.bills) {
    if (!bill.isActive) continue;
    for (const dueDate of owedDates(bill, through)) {
      items.push({
        billId: bill.id,
        name: bill.name,
        vendorName: bill.vendorName,
        dueDate,
        amountCents: bill.amountCents,
        isVariable: bill.isVariable,
        autopay: bill.autopay,
        fundId: bill.fundId,
        overdue: dueDate < input.today,
        daysUntil: daysBetween(input.today, dueDate),
      });
    }
  }
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name));
  return {
    through,
    totalCents: items.reduce((s, i) => s + i.amountCents, 0),
    unrestrictedCents: items.filter((i) => unrestricted.has(i.fundId)).reduce((s, i) => s + i.amountCents, 0),
    overdueCount: items.filter((i) => i.overdue).length,
    items,
  };
}

/** Bills whose reminder is due today or earlier and that are still owed. */
export function billsNeedingReminder(
  bills: Bill[],
  today: Ymd,
  defaultReminderDays: number,
): { bill: Bill; dueDate: Ymd }[] {
  const result: { bill: Bill; dueDate: Ymd }[] = [];
  for (const bill of bills) {
    if (!bill.isActive || !bill.nextDueDate || bill.autopay) continue;
    const lead = bill.reminderDays ?? defaultReminderDays;
    if (daysBetween(today, bill.nextDueDate) <= lead) result.push({ bill, dueDate: bill.nextDueDate });
  }
  return result;
}

/** "Due today", "Due in 3 days", "4 days overdue". */
export function dueLabel(daysUntil: number): string {
  if (daysUntil === 0) return "Due today";
  if (daysUntil === 1) return "Due tomorrow";
  if (daysUntil > 1) return `Due in ${daysUntil} days`;
  if (daysUntil === -1) return "1 day overdue";
  return `${Math.abs(daysUntil)} days overdue`;
}
