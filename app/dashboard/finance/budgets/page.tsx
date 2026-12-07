import Link from "next/link";
import { Settings2 } from "lucide-react";

import { BudgetYears, type BudgetYearData } from "@/components/finance/budgets/budget-list";
import { BUDGETS_DESCRIPTION, ReadOnlyNote } from "@/components/finance/budgets/parts";
import { StartBudgetButton, type YearChoice } from "@/components/finance/budgets/start-budget-dialog";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SectionHeader } from "@/components/ui/page-header";
import {
  budgetYearChoices,
  defaultBudgetName,
  defaultBudgetYear,
  totalsFromRows,
} from "@/lib/finance/budget-builder";
import { fiscalLabel, fiscalYearOf, fiscalYearRange, formatMonth, todayIn } from "@/lib/finance/dates";
import { getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";

import { adoptedOn, loadBudgetLines, loadBudgets } from "./data";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

/** Budgets: every budget by year, newest first, and "Start a budget". */
export default async function BudgetsPage() {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return null; // The Finance layout explains why.

  let view: { years: BudgetYearData[]; choices: YearChoice[]; defaultYear: number } | "not_set_up" | null = null;
  try {
    const books = await loadBooks(context.churchId);
    if (!isSetUp(books.settings)) {
      view = "not_set_up";
    } else {
      const start = books.settings.fiscalYearStartMonth;
      const today = todayIn(context.timeZone);
      const currentYear = fiscalYearOf(today, start);
      const budgets = await loadBudgets(books.admin, context.churchId);
      const lines = await loadBudgetLines(
        books.admin,
        context.churchId,
        budgets.map((b) => b.id),
      );
      const years = new Map<number, BudgetYearData>();
      for (const budget of budgets) {
        const range = fiscalYearRange(budget.fiscalYear, start);
        const year = years.get(budget.fiscalYear) ?? {
          fiscalYear: budget.fiscalYear,
          label: fiscalLabel(budget.fiscalYear, start),
          range: start === 1 ? null : `${formatMonth(range.from)} – ${formatMonth(range.to)}`,
          budgets: [],
        };
        year.budgets.push({
          id: budget.id,
          name: budget.name,
          status: budget.status,
          adoptedOn: adoptedOn(budget),
          adoptionNote: budget.adoptionNote,
          totals: totalsFromRows(lines.get(budget.id) ?? [], books.accounts),
          isBaseline: budget.status === "adopted" && budget.fiscalYear === currentYear,
        });
        years.set(budget.fiscalYear, year);
      }
      view = {
        years: [...years.values()],
        choices: budgetYearChoices(today, start).map((value) => ({
          value,
          label: fiscalLabel(value, start),
          defaultName: defaultBudgetName(value, start),
        })),
        defaultYear: defaultBudgetYear(today, start),
      };
    }
  } catch (error) {
    console.error("[finance/budgets] list failed to load", error);
  }

  const header = (action?: React.ReactNode) => (
    <SectionHeader title="Budgets" description={BUDGETS_DESCRIPTION} action={action} />
  );

  if (view === "not_set_up") {
    return (
      <div className="flex w-full flex-col gap-8">
        {header()}
        <EmptyState
          icon={Settings2}
          title="Finish setting up Finance first"
          description="Budgets use your church's lines and funds. Setup takes about 15 minutes."
          action={
            <Link href="/dashboard/finance" className={buttonVariants({ size: "lg" })}>
              Go to Finance setup
            </Link>
          }
        />
      </div>
    );
  }

  if (!view) {
    return (
      <div className="flex w-full flex-col gap-8">
        {header()}
        <ErrorState
          title="Budgets didn't load"
          description="Nothing you saved was lost. Refresh to try again."
          refreshOnRetry
        />
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-8">
      {header(
        context.canWrite ? <StartBudgetButton years={view.choices} defaultYear={view.defaultYear} /> : undefined,
      )}
      {!context.canWrite && <ReadOnlyNote />}
      <BudgetYears years={view.years} />
    </div>
  );
}
