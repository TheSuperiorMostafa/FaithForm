import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { billsNeedingReminder } from "@/lib/finance/bills";
import { todayIn } from "@/lib/finance/dates";
import { isSetUp, loadBills, loadSettings } from "@/lib/finance/server";
import { queueStaffNotification } from "@/lib/notifications/staff";

/**
 * Queues "Bills due" staff notifications for one church. Called by the daily
 * Finance cron. Each due date of each bill is queued once (the event key is
 * `${billId}:${dueDate}`, and the jobs table ignores duplicates), so running
 * this more than once a day is harmless. Autopay bills are left out.
 *
 * Returns how many bills were queued.
 */
export async function queueBillReminders(admin: SupabaseClient, churchId: string, timeZone: string): Promise<number> {
  const settings = await loadSettings(admin, churchId);
  if (!isSetUp(settings)) return 0;
  const bills = await loadBills(admin, churchId);
  const due = billsNeedingReminder(bills, todayIn(timeZone), settings.billReminderDays);
  for (const { bill, dueDate } of due) {
    await queueStaffNotification(
      { churchId, event: "finance_bills_due", eventKey: `${bill.id}:${dueDate}`, href: "/dashboard/finance/spending" },
      admin,
    );
  }
  return due.length;
}
