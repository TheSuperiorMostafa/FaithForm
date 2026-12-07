import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { BudgetBuilder } from "@/components/finance/budgets/budget-builder";
import { buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { cn } from "@/lib/utils";
import { restoreBuilder } from "@/lib/finance/budget-builder";
import { fiscalLabel, fiscalPeriodStart, formatShortMonth, todayIn } from "@/lib/finance/dates";
import { generalFund, getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";

import { adoptedOn, loadBudget, loadBudgetLines, loadBudgets, loadHousingAllowances } from "../data";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ budgetId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The budget builder: one budget's lines, rules and live surplus. */
export default async function BudgetPage({ params }: PageProps) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return null; // The Finance layout explains why.
  const { budgetId } = await params;
  if (!UUID.test(budgetId)) notFound();

  let props: React.ComponentProps<typeof BudgetBuilder> | "not_found" | "not_set_up" | null = null;
  try {
    const books = await loadBooks(context.churchId);
    if (!isSetUp(books.settings)) {
      props = "not_set_up";
    } else {
      const budget = await loadBudget(books.admin, context.churchId, budgetId);
      if (!budget) {
        props = "not_found";
      } else {
        const start = books.settings.fiscalYearStartMonth;
        const [lines, housing, all] = await Promise.all([
          loadBudgetLines(books.admin, context.churchId, [budget.id]),
          loadHousingAllowances(books.admin, context.churchId, budget.fiscalYear),
          loadBudgets(books.admin, context.churchId),
        ]);
        const sameYear = all.filter((b) => b.fiscalYear === budget.fiscalYear && b.id !== budget.id);
        const restored = restoreBuilder(budget.rawAssumptions, lines.get(budget.id) ?? [], books.accounts);
        const amends = budget.amendsBudgetId ? all.find((b) => b.id === budget.amendsBudgetId) : undefined;
        props = {
          budget: {
            id: budget.id,
            name: budget.name,
            status: budget.status,
            fiscalYear: budget.fiscalYear,
            basedOn: budget.basedOn,
            adoptedOn: adoptedOn(budget),
            adoptionNote: budget.adoptionNote,
            amendsName: amends?.name ?? null,
          },
          yearLabel: fiscalLabel(budget.fiscalYear, start),
          monthLabels: Array.from({ length: 12 }, (_, i) =>
            formatShortMonth(fiscalPeriodStart(budget.fiscalYear, start, i + 1)),
          ),
          accounts: books.accounts,
          funds: books.funds.map((f) => ({ id: f.id, name: f.name, restriction: f.restriction, isActive: f.isActive })),
          generalFundId: generalFund(books.funds)?.id ?? null,
          initialBase: restored.base,
          initialAssumptions: restored.assumptions,
          canWrite: context.canWrite,
          housing: housing.map((h) => ({
            ministerName: h.ministerName,
            amountCents: h.amountCents,
            designatedOn: h.designatedOn,
          })),
          adoptedSibling: sameYear.find((b) => b.status === "adopted")?.name ?? null,
          compareWithId: (sameYear.find((b) => b.status === "adopted") ?? sameYear[0])?.id ?? null,
          today: todayIn(context.timeZone),
        };
      }
    }
  } catch (error) {
    console.error("[finance/budgets] budget failed to load", error);
  }

  if (props === "not_found" || props === "not_set_up" || !props) {
    const copy =
      props === "not_found"
        ? { title: "We couldn't find that budget", description: "It may have been deleted. Go back to Budgets to see the rest." }
        : props === "not_set_up"
          ? { title: "Finish setting up Finance first", description: "Budgets use your church's lines and funds." }
          : { title: "This budget didn't load", description: "Nothing you saved was lost. Refresh to try again." };
    return (
      <div className="flex w-full flex-col gap-8">
        <Link
          href="/dashboard/finance/budgets"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-3 w-fit")}
        >
          <ArrowLeft aria-hidden />
          All budgets
        </Link>
        <ErrorState title={copy.title} description={copy.description} refreshOnRetry={!props} />
      </div>
    );
  }

  return <BudgetBuilder key={props.budget.id} {...props} />;
}
