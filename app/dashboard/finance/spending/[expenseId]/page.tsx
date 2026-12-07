import { Receipt } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { ExpenseDialogProvider, type ExpensePrefill } from "@/components/finance/spending/expense-dialog";
import { ExpenseReceipts, ExpenseVoidActions } from "@/components/finance/spending/expense-detail-actions";
import { FinanceUnavailable } from "@/components/finance/spending/finance-unavailable";
import { BackToSpending, ReadOnlyNote, fundName, lineName } from "@/components/finance/spending/shared";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDay, todayIn } from "@/lib/finance/dates";
import { isUuid } from "@/lib/finance/expense-input";
import { getFinanceContext, isSetUp, loadBooks, loadVendors } from "@/lib/finance/server";
import { loadExpenseDetail, loadSpendingOptions } from "@/lib/finance/spending-queries";
import { PAYMENT_METHOD_LABELS } from "@/lib/finance/types";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

function stamp(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso));
}

export default async function ExpensePage({ params }: { params: Promise<{ expenseId: string }> }) {
  if (await pageFeatureBlocked("finance")) return null;
  const { expenseId } = await params;
  const context = await getFinanceContext();
  if (!context) return <FinanceUnavailable reason="access" />;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) return <FinanceUnavailable reason="setup" />;
  const { admin, accounts, funds, ministries } = books;

  const detail = isUuid(expenseId) ? await loadExpenseDetail(admin, context.churchId, expenseId) : null;
  if (!detail) {
    return (
      <div className="flex w-full flex-col gap-8">
        <BackToSpending />
        <EmptyState
          icon={Receipt}
          title="We couldn't find that expense"
          description="It may have been opened from an old link. Go back to Spending to see every expense."
        />
      </div>
    );
  }

  const isVoid = detail.status === "void";
  const canVoid = context.canWrite && detail.status === "posted" && Boolean(detail.transactionId);
  const today = todayIn(context.timeZone);
  // Loaded for any treasurer, so "Void and record again" keeps its dialog after the page refreshes.
  const options = context.canWrite
    ? await loadSpendingOptions({
        admin,
        churchId: context.churchId,
        accounts,
        funds,
        ministries,
        vendors: await loadVendors(admin, context.churchId),
        today,
        withFundCash: true,
      })
    : null;

  const title = detail.vendorName ?? detail.description ?? "Expense";
  const recordAgain: ExpensePrefill = {
    title: "Record it again",
    date: detail.date <= today ? detail.date : today,
    vendorId: detail.vendorId,
    vendorName: detail.vendorName,
    amountCents: detail.amountCents,
    description: detail.description ?? "",
    paymentMethod: detail.paymentMethod,
    checkNumber: detail.checkNumber ?? "",
    paidFromAccountId: detail.paidFromAccountId,
    notes: detail.notes ?? "",
    billId: detail.billId,
    billDueDate: detail.billDueDate,
    splits: detail.lines.map((l) => ({ accountId: l.accountId, fundId: l.fundId, ministryId: l.ministryId, amountCents: l.amountCents })),
  };
  const ministryName = (id: string | null) => (id ? (ministries.find((m) => m.id === id)?.name ?? null) : null);
  const paidFrom = detail.paidFromAccountId ? lineName(accounts, detail.paidFromAccountId) : null;
  const tz = context.timeZone;

  const facts: { label: string; value: React.ReactNode }[] = [
    {
      label: "Paid with",
      value: `${PAYMENT_METHOD_LABELS[detail.paymentMethod]}${detail.checkNumber ? ` #${detail.checkNumber}` : ""}`,
    },
    ...(paidFrom ? [{ label: "Paid from", value: paidFrom }] : []),
    ...(detail.vendorName ? [{ label: "Vendor", value: detail.vendorName }] : []),
    ...(detail.description ? [{ label: "What it was for", value: detail.description }] : []),
    ...(detail.billName
      ? [{ label: "Bill", value: `${detail.billName}${detail.billDueDate ? `, due ${formatDay(detail.billDueDate)}` : ""}` }]
      : []),
    {
      label: "Recorded",
      value: `${stamp(detail.createdAt, tz)}${detail.createdByName ? ` by ${detail.createdByName}` : ""}`,
    },
  ];

  const content = (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-4">
        <BackToSpending />
        <SectionHeader
          title={title}
          description={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{formatDay(detail.date)}</span>
              <span aria-hidden>·</span>
              <Amount cents={detail.amountCents} className={isVoid ? "line-through" : "font-semibold text-foreground"} />
              {isVoid && <StatusBadge tone="neutral">Void</StatusBadge>}
            </span>
          }
          action={canVoid ? <ExpenseVoidActions expenseId={detail.id} label={title} recordAgain={recordAgain} /> : undefined}
        />
      </div>
      {!context.canWrite && <ReadOnlyNote />}

      {isVoid && (
        <div className="rounded-2xl border border-border bg-muted/50 px-5 py-4 text-[15px]">
          <p className="font-semibold text-foreground">
            Voided{detail.voidedAt ? ` ${stamp(detail.voidedAt, tz)}` : ""}
            {detail.voidedByName ? ` by ${detail.voidedByName}` : ""}
          </p>
          {detail.voidReason && <p className="mt-1 text-foreground">“{detail.voidReason}”</p>}
          <p className="mt-1 text-muted-foreground">
            The original stays on record. A reversing entry
            {detail.reversalDate ? ` dated ${formatDay(detail.reversalDate)}` : ""} takes it back out of the books.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-6">
          <Card className="p-6">
            <h3 className="font-heading text-lg font-semibold">Where it went</h3>
            <ul className="mt-4 divide-y divide-border">
              {detail.lines.map((line, i) => (
                <li key={i} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold text-foreground">{lineName(accounts, line.accountId)}</p>
                    <p className="truncate text-[15px] text-muted-foreground">
                      {[fundName(funds, line.fundId), ministryName(line.ministryId), line.memo].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Amount cents={line.amountCents} className="shrink-0 text-base font-semibold" />
                </li>
              ))}
              {detail.lines.length > 1 && (
                <li className="flex items-center justify-between gap-4 py-3">
                  <p className="text-base font-semibold text-foreground">Total</p>
                  <Amount cents={detail.amountCents} className="shrink-0 text-base font-bold" />
                </li>
              )}
            </ul>
          </Card>
          <Card className="p-6">
            <h3 className="font-heading text-lg font-semibold">Details</h3>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              {facts.map((fact) => (
                <div key={fact.label} className="min-w-0 space-y-1">
                  <dt className="text-sm text-muted-foreground">{fact.label}</dt>
                  <dd className="break-words text-[15px] font-medium text-foreground">{fact.value}</dd>
                </div>
              ))}
            </dl>
            {detail.notes && (
              <div className="mt-4 space-y-1 border-t border-border pt-4">
                <p className="text-sm text-muted-foreground">Notes</p>
                <p className="whitespace-pre-wrap text-[15px] text-foreground">{detail.notes}</p>
              </div>
            )}
          </Card>
        </div>
        <Card className="self-start p-6">
          <h3 className="font-heading text-lg font-semibold">Receipt</h3>
          <div className="mt-4">
            <ExpenseReceipts
              expenseId={detail.id}
              files={detail.attachments.map((a) => ({ id: a.id, fileName: a.fileName, mime: a.mime }))}
              canWrite={context.canWrite}
            />
          </div>
        </Card>
      </div>
    </div>
  );

  return (
    <ExpenseDialogProvider options={options} canWrite={context.canWrite}>
      {content}
    </ExpenseDialogProvider>
  );
}
