import Link from "next/link";
import { ChevronDown, ChevronRight, Receipt } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { fundsSummary, linesSummary } from "@/components/finance/spending/shared";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { List } from "@/components/ui/list-row";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDay } from "@/lib/finance/dates";
import { EXPENSE_PAGE_SIZE, expenseFiltersToQuery, type ExpenseFilters } from "@/lib/finance/expense-input";
import type { ExpenseList as ExpenseListData } from "@/lib/finance/spending-queries";
import type { Account, Fund } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

const BASE = "/dashboard/finance/spending";

/** The "4 expenses have no receipt" to-do. Tapping it applies the filter. */
export function MissingReceiptTodo({ count, filters }: { count: number; filters: ExpenseFilters }) {
  if (count === 0 || filters.missingReceipt) return null;
  const qs = expenseFiltersToQuery({ ...filters, missingReceipt: true, show: undefined });
  return (
    <Link
      href={`${BASE}?${qs}#expenses`}
      scroll={false}
      className="flex min-h-12 items-center gap-3 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-[15px] text-orange-900 transition-colors hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-100 dark:hover:bg-orange-500/15"
    >
      <Receipt className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">
          {count === 1 ? "1 expense has no receipt" : `${count} expenses have no receipt`}
        </span>
        <span className="hidden sm:inline">. Add one so your records are complete.</span>
      </span>
      <span className="shrink-0 font-semibold underline-offset-4">Show them</span>
    </Link>
  );
}

export function ExpenseList({
  data,
  filters,
  accounts,
  funds,
  canWrite,
}: {
  data: ExpenseListData;
  filters: ExpenseFilters;
  accounts: Pick<Account, "id" | "name">[];
  funds: Pick<Fund, "id" | "name">[];
  canWrite: boolean;
}) {
  const filtered =
    filters.range !== "all" ||
    filters.missingReceipt ||
    Boolean(filters.categoryId || filters.fundId || filters.vendorId || filters.ministryId);

  if (data.items.length === 0) {
    if (filtered) {
      return (
        <EmptyState
          compact
          icon={Receipt}
          title={filters.missingReceipt ? "Every expense here has a receipt" : "No expenses match these filters"}
          description="Try a different date range, or clear the filters."
        />
      );
    }
    return (
      <EmptyState
        compact
        icon={Receipt}
        title="No expenses yet"
        description={
          canWrite
            ? "Record what the church pays for, like supplies, utilities and repairs. Use Add expense at the top of this page."
            : "Expenses your treasurer records will show here."
        }
      />
    );
  }

  const shown = data.items.length;
  const more = data.matchingCount - shown;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px] text-muted-foreground" aria-live="polite">
        {data.matchingCount === 1 ? "1 expense" : `${data.matchingCount} expenses`} ·{" "}
        <Amount cents={data.matchingTotalCents} className="font-semibold text-foreground" />
      </p>
      <List label="Expenses">
        {data.items.map((item) => {
          const isVoid = item.status === "void";
          const title = item.vendorName ?? item.description ?? "Expense";
          const details = [formatDay(item.date), linesSummary(accounts, item.lines), fundsSummary(funds, item.lines)]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={item.id}>
              <Link
                href={`${BASE}/${item.id}`}
                className="flex min-h-[72px] items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-accent/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-4 sm:px-4"
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-base font-semibold text-foreground", isVoid && "text-muted-foreground")}>
                    {title}
                  </span>
                  <span className="mt-0.5 block truncate text-[15px] text-muted-foreground">{details}</span>
                  {(isVoid || !item.hasReceipt) && (
                    <span className="mt-2 flex flex-wrap gap-2">
                      {isVoid && <StatusBadge tone="neutral">Void</StatusBadge>}
                      {!isVoid && !item.hasReceipt && <StatusBadge tone="attention">No receipt</StatusBadge>}
                    </span>
                  )}
                </span>
                <Amount
                  cents={item.amountCents}
                  className={cn("shrink-0 text-right text-base font-semibold", isVoid && "text-muted-foreground line-through")}
                />
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </List>
      {more > 0 && (
        <Link
          href={`${BASE}?${expenseFiltersToQuery({ ...filters, show: shown + EXPENSE_PAGE_SIZE })}#expenses`}
          scroll={false}
          className={cn(buttonVariants({ variant: "outline" }), "self-center")}
        >
          <ChevronDown aria-hidden />
          Show {Math.min(more, EXPENSE_PAGE_SIZE)} more
        </Link>
      )}
    </div>
  );
}
