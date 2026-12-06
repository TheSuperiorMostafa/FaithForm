import Link from "next/link";
import { ArrowLeftRight, PiggyBank, Target } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { BudgetStatusBadge } from "@/components/finance/budgets/parts";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { formatDay } from "@/lib/finance/dates";
import type { BudgetTotals } from "@/lib/finance/budget-builder";
import type { BudgetStatus } from "@/lib/finance/types";

export type BudgetCardData = {
  id: string;
  name: string;
  status: BudgetStatus;
  adoptedOn: string | null;
  adoptionNote: string | null;
  totals: BudgetTotals;
  /** The adopted budget for the current fiscal year. */
  isBaseline: boolean;
};

export type BudgetYearData = {
  fiscalYear: number;
  label: string;
  /** "July 2026 – June 2027", or null for a calendar year. */
  range: string | null;
  budgets: BudgetCardData[];
};

export function BudgetYears({ years }: { years: BudgetYearData[] }) {
  if (!years.length) {
    return (
      <EmptyState
        icon={PiggyBank}
        title="No budgets yet"
        description="Start one from last year's numbers, change a few percentages, and when the board approves it, adopt it. Reports then compare each month against it."
      />
    );
  }
  return (
    <div className="flex flex-col gap-10">
      {years.map((year) => (
        <BudgetYear key={year.fiscalYear} year={year} />
      ))}
    </div>
  );
}

function compareHref(budgets: BudgetCardData[]): string | null {
  if (budgets.length < 2) return null;
  const a = budgets.find((b) => b.status === "adopted") ?? budgets[0];
  const b = budgets.find((x) => x.id !== a.id)!;
  return `/dashboard/finance/budgets/compare?a=${a.id}&b=${b.id}`;
}

function BudgetYear({ year }: { year: BudgetYearData }) {
  const headingId = `budget-year-${year.fiscalYear}`;
  const compare = compareHref(year.budgets);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h3 id={headingId} className="font-heading text-lg font-bold text-foreground">
            {year.label}
          </h3>
          {year.range && <p className="text-[15px] text-muted-foreground">{year.range}</p>}
        </div>
        {compare && (
          <Link href={compare} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeftRight aria-hidden />
            Compare budgets
          </Link>
        )}
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {year.budgets.map((budget) => (
          <li key={budget.id}>
            <BudgetCard budget={budget} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BudgetCard({ budget }: { budget: BudgetCardData }) {
  const adopted = budget.adoptedOn && (budget.status === "adopted" || budget.status === "archived");
  return (
    <Link
      href={`/dashboard/finance/budgets/${budget.id}`}
      className={cn(
        "flex h-full flex-col gap-4 rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-card transition-colors hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:shadow-none",
        budget.isBaseline && "border-accent ring-1 ring-accent/40",
      )}
    >
      {budget.isBaseline && (
        <p className="flex items-center gap-2 text-sm font-semibold text-primary dark:text-accent">
          <Target aria-hidden className="size-4" />
          The budget we compare against
        </p>
      )}
      <div className="flex items-start justify-between gap-3">
        <h4 className="min-w-0 font-heading text-lg font-bold leading-snug text-foreground">{budget.name}</h4>
        <BudgetStatusBadge status={budget.status} className="shrink-0" />
      </div>
      {adopted && (
        <p className="-mt-2 text-[15px] text-muted-foreground">
          {budget.status === "archived" ? "Was adopted" : "Adopted"} {formatDay(budget.adoptedOn!)}
          {budget.adoptionNote ? ` · ${budget.adoptionNote}` : ""}
        </p>
      )}
      <dl className="mt-auto grid grid-cols-3 gap-3 border-t border-border pt-4">
        <Figure label="Income" cents={budget.totals.incomeCents} />
        <Figure label="Expenses" cents={budget.totals.expenseCents} />
        <Figure label="Surplus / (Deficit)" cents={budget.totals.surplusCents} signed />
      </dl>
    </Link>
  );
}

function Figure({ label, cents, signed }: { label: string; cents: number; signed?: boolean }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold text-foreground">
        <Amount cents={cents} whole tone={signed ? "signed" : "plain"} />
      </dd>
    </div>
  );
}
