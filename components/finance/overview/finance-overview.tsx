import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileText,
  Lightbulb,
  Lock,
  Receipt,
  Scale,
} from "lucide-react";

import { Amount, type FundOption } from "@/components/finance/fields";
import {
  DepositButton,
  SyncGivingButton,
  TransferButton,
} from "@/components/finance/overview/overview-actions";
import { TrendChart } from "@/components/finance/overview/trend-chart";
import { READ_ONLY_NOTE } from "@/components/finance/copy";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { dueLabel } from "@/lib/finance/bills";
import {
  addDays,
  endOfMonth,
  formatDay,
  formatMonth,
  startOfMonth,
} from "@/lib/finance/dates";
import { formatCents, formatPercent } from "@/lib/finance/money";
import type { OverviewData } from "@/lib/finance/overview";
import { RESTRICTION_LABELS } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

/**
 * The pastor's one-screen answer to "how are we doing?" (spec §6.7): four
 * numbers, the year's trend, and what needs attention. Bills feed
 * "committed", so Available to spend is money that isn't already spoken for.
 */
export function FinanceOverview({
  data,
  canWrite,
  funds,
}: {
  data: OverviewData;
  canWrite: boolean;
  funds: FundOption[];
}) {
  const { statement } = data;
  const throughMonth = formatMonth(data.today);
  const lastMonthEnd = addDays(startOfMonth(data.today), -1);
  // The oldest month that ended but isn't closed yet.
  const monthToClose = data.closedThrough
    ? data.closedThrough < lastMonthEnd
      ? endOfMonth(addDays(data.closedThrough, 1))
      : null
    : data.settings.booksStartDate &&
        lastMonthEnd >= data.settings.booksStartDate
      ? lastMonthEnd
      : null;

  return (
    <div className="flex flex-col gap-8">
      {!canWrite && (
        <p className="rounded-2xl border border-border bg-card px-4 py-3 text-[15px] text-muted-foreground">
          {READ_ONLY_NOTE}
        </p>
      )}

      <section aria-labelledby="glance-heading" className="flex flex-col gap-4">
        <h2 id="glance-heading" className="sr-only">
          At a glance
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <AvailableTile data={data} />
          <BudgetTile
            label="Income this year"
            actual={statement.totalIncome.actualCents}
            budget={
              statement.hasBudget ? statement.totalIncome.budgetCents : null
            }
            through={throughMonth}
            kind="income"
          />
          <BudgetTile
            label="Expenses this year"
            actual={statement.totalExpense.actualCents}
            budget={
              statement.hasBudget ? statement.totalExpense.budgetCents : null
            }
            through={throughMonth}
            kind="expense"
          />
          <SurplusTile
            actual={statement.net.actualCents}
            budget={statement.hasBudget ? statement.net.budgetCents : null}
          />
        </div>
        {!statement.hasBudget && (
          <p className="text-[15px] text-muted-foreground">
            No budget adopted for this year yet.{" "}
            <Link
              href="/dashboard/finance/budgets"
              className="font-semibold text-primary underline-offset-4 hover:underline dark:text-accent"
            >
              Start a budget
            </Link>{" "}
            to see how the year compares.
          </p>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-5 p-5 sm:p-6 lg:col-span-2">
          <SectionHeader
            title="The last 12 months"
            description="Gifts and other income against what the church spent."
            action={canWrite ? <SyncGivingButton /> : undefined}
          />
          <TrendChart points={data.trend} />
        </Card>

        <Card className="flex flex-col gap-4 p-5 sm:p-6">
          <SectionHeader
            title={
              <span className="flex items-center gap-2">
                <Lightbulb className="size-5 text-accent" aria-hidden />
                Things to know
              </span>
            }
          />
          {data.notes.length ? (
            <ul className="flex flex-col gap-3 text-[15px] leading-relaxed">
              {data.notes.map((note) => (
                <li key={note} className="flex gap-3">
                  <span
                    aria-hidden
                    className="mt-2 size-1.5 shrink-0 rounded-full bg-accent"
                  />
                  {note}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] text-muted-foreground">
              Nothing unusual. Every category is within 10% of budget.
            </p>
          )}
          {data.latestPacket && (
            <Link
              href="/dashboard/finance/reports/board-packet"
              className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-primary hover:underline dark:text-accent"
            >
              <FileText className="size-4" aria-hidden />
              {formatMonth(data.latestPacket.periodEnd)} board packet
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          )}
        </Card>
      </div>

      <div
        className={cn(
          "grid gap-6",
          canWrite ? "lg:grid-cols-3" : "lg:grid-cols-2",
        )}
      >
        {canWrite && (
          <Card className="flex flex-col gap-3 p-5 sm:p-6">
            <SectionHeader title="Treasurer's to-do" />
            <ul className="flex flex-col divide-y divide-border">
              {data.committed.overdueCount > 0 && (
                <TodoItem
                  icon={AlertTriangle}
                  tone="attention"
                  href="/dashboard/finance/spending"
                >
                  {data.committed.overdueCount === 1
                    ? "1 bill is overdue"
                    : `${data.committed.overdueCount} bills are overdue`}
                </TodoItem>
              )}
              {data.missingReceipts > 0 && (
                <TodoItem
                  icon={Receipt}
                  href="/dashboard/finance/spending?receipt=missing"
                >
                  {data.missingReceipts === 1
                    ? "1 expense has no receipt"
                    : `${data.missingReceipts} expenses have no receipt`}
                </TodoItem>
              )}
              {data.undepositedCents > 0 && (
                <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-[15px]">
                  <span className="flex items-center gap-3">
                    <Scale
                      className="size-5 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    {formatCents(data.undepositedCents)} in cash and checks to
                    deposit
                  </span>
                  <DepositButton
                    undepositedCents={data.undepositedCents}
                    today={data.today}
                  />
                </li>
              )}
              {monthToClose && (
                <TodoItem
                  icon={Lock}
                  href="/dashboard/finance/settings?section=close"
                >
                  Close the books for {formatMonth(monthToClose)}
                </TodoItem>
              )}
              <TodoItem
                icon={CalendarClock}
                href="/dashboard/finance/settings?section=books"
              >
                {data.settings.reconciledThrough
                  ? `Bank reconciled through ${formatDay(data.settings.reconciledThrough)}`
                  : "Mark when you've matched the bank statement"}
              </TodoItem>
            </ul>
          </Card>
        )}
        <Card className="flex flex-col gap-4 p-5 sm:p-6">
          <SectionHeader
            title="Bills coming up"
            description={`Due in the next ${data.settings.committedHorizonDays} days: ${formatCents(data.committed.totalCents)} committed.`}
            action={
              <Link
                href="/dashboard/finance/spending"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                All spending
              </Link>
            }
          />
          {data.committed.items.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {data.committed.items.slice(0, 5).map((item) => (
                <li
                  key={`${item.billId}-${item.dueDate}`}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {item.name}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {formatDay(item.dueDate, { withYear: false })}
                      {item.autopay ? " · Paid automatically" : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular-nums font-semibold">
                      {item.isVariable ? "about " : ""}
                      {formatCents(item.amountCents)}
                    </span>
                    <StatusBadge
                      tone={
                        item.overdue
                          ? "attention"
                          : item.daysUntil <= 3
                            ? "working"
                            : "neutral"
                      }
                    >
                      {dueLabel(item.daysUntil)}
                    </StatusBadge>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 text-[15px] text-muted-foreground">
              <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
              Nothing due soon.{" "}
              {canWrite && (
                <Link
                  href="/dashboard/finance/spending/bills"
                  className="font-semibold text-primary hover:underline dark:text-accent"
                >
                  Add your regular bills
                </Link>
              )}
            </p>
          )}
        </Card>

        <Card className="flex flex-col gap-4 p-5 sm:p-6">
          <SectionHeader
            title="Funds"
            description="What each fund holds today."
            action={
              canWrite ? (
                <TransferButton funds={funds} today={data.today} />
              ) : undefined
            }
          />
          <ul className="flex flex-col divide-y divide-border">
            {data.funds.map((fund) => (
              <li
                key={fund.fundId}
                className="flex items-center justify-between gap-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {fund.name}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {RESTRICTION_LABELS[fund.restriction]}
                  </span>
                </span>
                <Amount
                  cents={fund.endingCents}
                  className="shrink-0 text-base font-semibold"
                />
              </li>
            ))}
          </ul>
          <Link
            href="/dashboard/finance/reports?report=funds"
            className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-primary hover:underline dark:text-accent"
          >
            Fund balances report
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Card>
      </div>
    </div>
  );
}

function AvailableTile({ data }: { data: OverviewData }) {
  const negative = data.availableCents < 0;
  return (
    <div className="flex flex-col justify-between sm:min-h-44 gap-4 rounded-2xl bg-primary p-5 text-primary-foreground shadow-card sm:p-6 dark:bg-card dark:text-card-foreground dark:ring-1 dark:ring-accent/40">
      <div>
        <p className="text-[15px] font-semibold opacity-90">
          Available to spend
        </p>
        <p
          className={cn(
            "mt-1 font-heading text-[34px] font-bold leading-none tabular-nums",
            negative && "text-red-200 dark:text-red-400",
          )}
        >
          {formatCents(data.availableCents, { whole: true })}
        </p>
      </div>
      <dl className="grid gap-1 text-sm opacity-90">
        <div className="flex justify-between gap-3">
          <dt>Cash for anything</dt>
          <dd className="tabular-nums">
            {formatCents(data.unrestrictedCashCents, { whole: true })}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Bills committed</dt>
          <dd className="tabular-nums">
            −{formatCents(data.committed.unrestrictedCents, { whole: true })}
          </dd>
        </div>
        <div className="flex justify-between gap-3 opacity-80">
          <dt>Set aside in other funds</dt>
          <dd className="tabular-nums">
            {formatCents(data.setAsideCashCents, { whole: true })}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function BudgetTile({
  label,
  actual,
  budget,
  through,
  kind,
}: {
  label: string;
  actual: number;
  budget: number | null;
  through: string;
  kind: "income" | "expense";
}) {
  const pct = budget ? (actual / budget) * 100 : null;
  // Amber when giving trails budget by more than 5%, or spending runs over it.
  const good = pct === null ? true : kind === "income" ? pct >= 95 : pct <= 100;
  return (
    <Card className="flex flex-col justify-between sm:min-h-44 gap-4 p-5 sm:p-6">
      <div>
        <p className="text-[15px] font-semibold text-muted-foreground">
          {label}
        </p>
        <p className="mt-1 font-heading text-[30px] font-bold leading-none tabular-nums">
          {formatCents(actual, { whole: true })}
        </p>
      </div>
      {budget ? (
        <div className="flex flex-col gap-2">
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="meter"
            aria-label={`${label}: ${formatPercent(pct)} of budget`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, pct ?? 0))}
          >
            <div
              className={cn(
                "h-full rounded-full",
                good ? "bg-emerald-600 dark:bg-emerald-500" : "bg-amber-500",
              )}
              style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%` }}
            />
          </div>
          <p className="text-sm text-muted-foreground">
            {formatPercent(pct)} of {formatCents(budget, { whole: true })}{" "}
            budgeted through {through}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Since the start of the year
        </p>
      )}
    </Card>
  );
}

function SurplusTile({
  actual,
  budget,
}: {
  actual: number;
  budget: number | null;
}) {
  const deficit = actual < 0;
  return (
    <Card className="flex flex-col justify-between sm:min-h-44 gap-4 p-5 sm:p-6">
      <div>
        <p className="text-[15px] font-semibold text-muted-foreground">
          {deficit ? "Deficit this year" : "Surplus this year"}
        </p>
        <p
          className={cn(
            "mt-1 font-heading text-[30px] font-bold leading-none tabular-nums",
            deficit
              ? "text-red-700 dark:text-red-400"
              : "text-emerald-700 dark:text-emerald-400",
          )}
        >
          {formatCents(actual, { whole: true })}
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        {budget === null
          ? "Income minus expenses since the year began"
          : `Budget expected ${formatCents(budget, { whole: true })} by now`}
      </p>
    </Card>
  );
}

function TodoItem({
  icon: Icon,
  href,
  children,
  tone,
}: {
  icon: typeof Receipt;
  href: string;
  children: React.ReactNode;
  tone?: "attention";
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-11 items-center justify-between gap-3 py-3 text-[15px] hover:text-primary dark:hover:text-accent"
      >
        <span className="flex items-center gap-3">
          <Icon
            className={cn(
              "size-5 shrink-0",
              tone === "attention" ? "text-amber-600" : "text-muted-foreground",
            )}
            aria-hidden
          />
          {children}
        </span>
        <ArrowRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </Link>
    </li>
  );
}
