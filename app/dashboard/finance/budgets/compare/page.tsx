import Link from "next/link";
import { ArrowLeft, ArrowLeftRight } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { BudgetStatusBadge } from "@/components/finance/budgets/parts";
import { CompareTable, type CompareRowGroup } from "@/components/finance/budgets/compare-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { SectionHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { compareBudgets, type BudgetTotals } from "@/lib/finance/budget-builder";
import { fiscalLabel } from "@/lib/finance/dates";
import { generalFund, getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";
import type { BudgetStatus } from "@/lib/finance/types";

import { loadBudgetLines, loadBudgets, type BudgetRecord } from "../data";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function single(value: string | string[] | undefined): string | null {
  return typeof value === "string" ? value : null;
}

type View =
  | { kind: "error" }
  | { kind: "pick"; message: string }
  | {
      kind: "ready";
      yearLabel: string;
      choices: { id: string; name: string }[];
      a: BudgetRecord;
      b: BudgetRecord;
      aTotals: BudgetTotals;
      bTotals: BudgetTotals;
      groups: CompareRowGroup[];
    };

function BackLink() {
  return (
    <Link href="/dashboard/finance/budgets" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-3 w-fit")}>
      <ArrowLeft aria-hidden />
      All budgets
    </Link>
  );
}

/** Two budgets of the same year side by side. */
export default async function CompareBudgetsPage({ searchParams }: PageProps) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return null;
  const query = await searchParams;
  const aId = single(query.a);
  const bId = single(query.b);

  let view: View = { kind: "error" };
  try {
    const books = await loadBooks(context.churchId);
    if (!isSetUp(books.settings)) {
      view = { kind: "pick", message: "Finish setting up Finance first. Budgets use your church's lines and funds." };
    } else {
      const budgets = await loadBudgets(books.admin, context.churchId);
      const a = budgets.find((x) => x.id === aId);
      const b = budgets.find((x) => x.id === bId);
      if (!a || !b) {
        view = { kind: "pick", message: "Pick two budgets for the same year from Budgets, then choose Compare." };
      } else if (a.fiscalYear !== b.fiscalYear) {
        view = { kind: "pick", message: "Those budgets are for different years. Compare two budgets for the same year." };
      } else {
        const start = books.settings.fiscalYearStartMonth;
        const lines = await loadBudgetLines(books.admin, context.churchId, [a.id, b.id]);
        const accounts = new Map(books.accounts.map((x) => [x.id, x]));
        const general = generalFund(books.funds)?.id ?? null;
        const fundNames = new Map(books.funds.map((f) => [f.id, f.name]));
        const result = compareBudgets(lines.get(a.id) ?? [], lines.get(b.id) ?? [], accounts);
        view = {
          kind: "ready",
          yearLabel: fiscalLabel(a.fiscalYear, start),
          choices: budgets.filter((x) => x.fiscalYear === a.fiscalYear).map((x) => ({ id: x.id, name: x.name })),
          a,
          b,
          aTotals: result.a,
          bTotals: result.b,
          groups: result.groups.map((group) => ({
            ...group,
            lineNames: Object.fromEntries(
              group.lines.map((line) => {
                const name = accounts.get(line.accountId)?.name ?? "Line";
                const fund = line.fundId === general ? null : fundNames.get(line.fundId);
                return [line.key, fund ? `${name} (${fund})` : name];
              }),
            ),
          })),
        };
      }
    }
  } catch (error) {
    console.error("[finance/budgets] compare failed to load", error);
    view = { kind: "error" };
  }

  if (view.kind !== "ready") {
    return (
      <div className="flex w-full flex-col gap-8">
        <BackLink />
        <SectionHeader title="Compare budgets" description="Two budgets for the same year, side by side." />
        {view.kind === "error" ? (
          <ErrorState title="The comparison didn't load" description="Nothing was changed. Refresh to try again." refreshOnRetry />
        ) : (
          <EmptyState
            icon={ArrowLeftRight}
            title="Pick two budgets to compare"
            description={view.message}
            action={
              <Link href="/dashboard/finance/budgets" className={buttonVariants({ size: "lg" })}>
                Go to Budgets
              </Link>
            }
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-4">
        <BackLink />
        <SectionHeader
          title="Compare budgets"
          description={`${view.yearLabel}: two versions side by side. The difference is the second minus the first.`}
        />
      </div>

      {view.choices.length > 2 && (
        <form method="get" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:flex-row sm:items-end dark:shadow-none">
          <label className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">First budget</span>
            <Select name="a" defaultValue={view.a.id}>
              {view.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">Second budget</span>
            <Select name="b" defaultValue={view.b.id}>
              {view.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <Button type="submit" variant="outline">
            <ArrowLeftRight aria-hidden />
            Compare
          </Button>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <SideCard label="First" budget={view.a} totals={view.aTotals} />
        <SideCard label="Second" budget={view.b} totals={view.bTotals} />
      </div>

      {view.groups.length ? (
        <CompareTable groups={view.groups} aName={view.a.name} bName={view.b.name} />
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-[15px] text-muted-foreground">
          Neither budget has any lines yet.
        </p>
      )}
    </div>
  );
}

function SideCard({ label, budget, totals }: { label: string; budget: BudgetRecord; totals: BudgetTotals }) {
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm text-muted-foreground">{label}</p>
          <Link
            href={`/dashboard/finance/budgets/${budget.id}`}
            className="font-heading text-lg font-bold text-foreground underline-offset-4 hover:underline"
          >
            {budget.name}
          </Link>
        </div>
        <BudgetStatusBadge status={budget.status as BudgetStatus} className="shrink-0" />
      </div>
      <dl className="grid grid-cols-3 gap-3 border-t border-border pt-4">
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Income</dt>
          <dd className="font-semibold">
            <Amount cents={totals.incomeCents} whole />
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Expenses</dt>
          <dd className="font-semibold">
            <Amount cents={totals.expenseCents} whole />
          </dd>
        </div>
        <div className="space-y-1">
          <dt className="text-sm text-muted-foreground">Surplus / (Deficit)</dt>
          <dd className="font-semibold">
            <Amount cents={totals.surplusCents} whole tone="signed" />
          </dd>
        </div>
      </dl>
    </Card>
  );
}
