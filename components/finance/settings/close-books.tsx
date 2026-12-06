"use client";

import { Lock, LockOpen } from "lucide-react";

import { closeBooksMonth, reopenBooksMonth } from "@/app/dashboard/finance/settings/actions";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { addDays, formatDay, formatMonth } from "@/lib/finance/dates";

export function CloseBooks({
  closedThrough,
  nextPeriodEnd,
  canCloseNext,
  canWrite,
}: {
  closedThrough: string | null;
  nextPeriodEnd: string;
  canCloseNext: boolean;
  canWrite: boolean;
}) {
  const { pending, run } = useSettingsAction();
  const nextMonth = formatMonth(nextPeriodEnd);
  const latestMonth = closedThrough ? formatMonth(closedThrough) : null;

  const close = async () => {
    const ok = await confirmAction({
      title: `Close ${nextMonth}?`,
      description: `After this, nothing can be recorded, changed or voided on or before ${formatDay(nextPeriodEnd)}, so the reports the board sees for ${nextMonth} stay the same. If something was missed, you can reopen it.`,
      confirmLabel: `Close ${nextMonth}`,
    });
    if (!ok) return;
    await run(() => closeBooksMonth(nextPeriodEnd), `${nextMonth} is closed. Your books are closed through ${formatDay(nextPeriodEnd)}.`);
  };

  const reopen = async () => {
    if (!closedThrough || !latestMonth) return;
    const ok = await confirmAction({
      title: `Reopen ${latestMonth}?`,
      description: `Entries dated in ${latestMonth} can be recorded, changed or voided again, so reports the board already has for that month may change. Close it again when you're done.`,
      confirmLabel: `Reopen ${latestMonth}`,
    });
    if (!ok) return;
    await run(() => reopenBooksMonth(closedThrough), `${latestMonth} is open again.`);
  };

  return (
    <Card className="flex flex-col gap-5 p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/[0.07] text-primary dark:bg-accent/15 dark:text-accent"
          >
            <Lock className="size-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="font-heading text-xl font-bold text-foreground">
              {closedThrough ? `Books closed through ${formatDay(closedThrough)}` : "No months closed yet"}
            </p>
            <p className="text-[15px] text-muted-foreground">
              Closing a month locks it. Nothing dated in a closed month can be recorded, changed or voided, so
              the numbers the board saw never move.
            </p>
          </div>
        </div>
        <StatusBadge tone={canCloseNext ? "ready" : "neutral"} className="self-start">
          {canCloseNext ? `${nextMonth} is ready to close` : `${nextMonth} is still open`}
        </StatusBadge>
      </div>
      {canWrite && (
        <div className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:flex-wrap sm:items-center">
          <Button size="lg" disabled={pending || !canCloseNext} onClick={close}>
            <Lock aria-hidden />
            {`Close ${nextMonth}`}
          </Button>
          {closedThrough && latestMonth && (
            <Button size="lg" variant="outline" disabled={pending} onClick={reopen}>
              <LockOpen aria-hidden />
              {`Reopen ${latestMonth}`}
            </Button>
          )}
          {!canCloseNext && (
            <p className="text-sm text-muted-foreground">
              {`You can close ${nextMonth} once it ends, on ${formatDay(addDays(nextPeriodEnd, 1))}.`}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
