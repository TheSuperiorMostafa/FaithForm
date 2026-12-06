"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { skipBill } from "@/app/dashboard/finance/spending/actions";
import { Amount } from "@/components/finance/fields";
import { useExpenseDialog } from "@/components/finance/spending/expense-dialog";
import { SubsectionHeader } from "@/components/finance/spending/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { List } from "@/components/ui/list-row";
import { StatusBadge } from "@/components/ui/status-badge";
import { dueLabel } from "@/lib/finance/bills";
import { formatDay } from "@/lib/finance/dates";
import { formatCents } from "@/lib/finance/money";
import type { PaymentMethod } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

export type UpcomingBill = {
  billId: string;
  name: string;
  vendorId: string | null;
  vendorName: string | null;
  dueDate: string;
  daysUntil: number;
  overdue: boolean;
  amountCents: number;
  isVariable: boolean;
  autopay: boolean;
  accountId: string;
  fundId: string;
  ministryId: string | null;
  paymentMethod: PaymentMethod;
};

/** Owed due dates in the next N days (and any overdue), with Pay and Skip. */
export function BillsComingUp({
  items,
  horizonDays,
  hasAnyBills,
  canWrite,
}: {
  items: UpcomingBill[];
  horizonDays: number;
  hasAnyBills: boolean;
  canWrite: boolean;
}) {
  const router = useRouter();
  const { open } = useExpenseDialog();
  const [skipping, setSkipping] = React.useState<string | null>(null);
  const total = items.reduce((s, i) => s + i.amountCents, 0);
  const anyVariable = items.some((i) => i.isVariable);

  const pay = (item: UpcomingBill) =>
    open({
      title: `Pay ${item.name}`,
      billId: item.billId,
      billDueDate: item.dueDate,
      vendorId: item.vendorId,
      vendorName: item.vendorName,
      amountCents: item.amountCents,
      amountIsEstimate: item.isVariable,
      paymentMethod: item.paymentMethod,
      description: item.name,
      splits: [{ accountId: item.accountId, fundId: item.fundId, ministryId: item.ministryId, amountCents: item.amountCents }],
    });

  const skip = async (item: UpcomingBill) => {
    const ok = await confirmAction({
      title: `Skip ${item.name} due ${formatDay(item.dueDate)}?`,
      description:
        "Use this when it was paid some other way, waived, or isn't owed this time. Nothing is recorded in the books, and the bill moves on to its next due date.",
      confirmLabel: "Skip this one",
    });
    if (!ok) return;
    const key = `${item.billId}:${item.dueDate}`;
    setSkipping(key);
    const result = await skipBill({ billId: item.billId, dueDate: item.dueDate });
    setSkipping(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      result.nextDueDate
        ? `Skipped ${item.name} for ${formatDay(item.dueDate)}. Next due ${formatDay(result.nextDueDate)}.`
        : `Skipped ${item.name} for ${formatDay(item.dueDate)}. No more due dates on this bill.`,
    );
    router.refresh();
  };

  return (
    <section aria-labelledby="bills-coming-up" className="flex flex-col gap-4">
      <SubsectionHeader
        id="bills-coming-up"
        title="Bills coming up"
        description={
          items.length
            ? `${anyVariable ? "About " : ""}${formatCents(total)} due in the next ${horizonDays} days${items.some((i) => i.overdue) ? ", including overdue bills" : ""}.`
            : `Bills due in the next ${horizonDays} days show here.`
        }
        action={
          hasAnyBills ? (
            <Link href="/dashboard/finance/spending/bills" className={buttonVariants({ variant: "outline" })}>
              <CalendarClock aria-hidden />
              All bills
            </Link>
          ) : undefined
        }
      />

      {items.length === 0 ? (
        hasAnyBills ? (
          <EmptyState
            compact
            icon={CalendarClock}
            title="Nothing due right now"
            description={`No bills are due in the next ${horizonDays} days.`}
          />
        ) : (
          <EmptyState
            compact
            icon={CalendarClock}
            title="Add your regular bills"
            description="Electric, insurance, the mortgage: add them once and FaithForm reminds you before each is due."
            action={
              canWrite ? (
                <Link href="/dashboard/finance/spending/bills?add=1" className={buttonVariants({ variant: "outline" })}>
                  <Plus aria-hidden />
                  Add a bill
                </Link>
              ) : undefined
            }
          />
        )
      ) : (
        <List label="Bills coming up">
          {items.map((item) => {
            const key = `${item.billId}:${item.dueDate}`;
            const busy = skipping === key;
            return (
              <li
                key={key}
                className="flex flex-col gap-3 rounded-2xl px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-foreground">{item.name}</p>
                  <p className="truncate text-[15px] text-muted-foreground">
                    {[item.vendorName, `Due ${formatDay(item.dueDate)}`].filter(Boolean).join(" · ")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <StatusBadge tone={item.overdue ? "attention" : item.daysUntil <= 3 ? "working" : "neutral"}>
                      {dueLabel(item.daysUntil)}
                    </StatusBadge>
                    {item.autopay && <StatusBadge tone="done">Paid automatically</StatusBadge>}
                  </div>
                </div>
                <p className="text-base font-semibold text-foreground sm:text-right">
                  {item.isVariable && <span className="font-normal text-muted-foreground">about </span>}
                  <Amount cents={item.amountCents} />
                </p>
                {canWrite && (
                  <div className={cn("flex flex-wrap gap-2 sm:flex-nowrap")}>
                    <Button onClick={() => pay(item)} disabled={busy} className="flex-1 sm:flex-none">
                      {item.autopay ? "Record payment" : "Pay"}
                    </Button>
                    <Button variant="outline" onClick={() => skip(item)} disabled={busy} className="flex-1 sm:flex-none">
                      {busy && <Loader2 className="animate-spin" aria-hidden />}
                      Skip this one
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </List>
      )}
    </section>
  );
}
