"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";

import {
  HeadRow,
  Money,
  MoneyRow,
  ReportTable,
  VarianceAmount,
  VariancePct,
} from "@/components/finance/reports/report-table";
import { Button } from "@/components/ui/button";
import type { CategoryFigures, LineFigures, StatementFigures } from "@/lib/finance/report-data";
import { cn } from "@/lib/utils";

/**
 * Income & Expense, budget vs actual. Categories show their totals and open
 * to their lines; "Show every line" opens them all. Budget columns are
 * hidden (and the note says why) when there is no adopted budget.
 */
export function IncomeExpenseTable({
  data,
  caption,
  defaultExpanded = false,
}: {
  data: StatementFigures;
  caption: string;
  defaultExpanded?: boolean;
}) {
  const allKeys = React.useMemo(
    () => [...data.income, ...data.expense].map((c) => c.key),
    [data.income, data.expense],
  );
  const [open, setOpen] = React.useState<Set<string>>(() => new Set(defaultExpanded ? allKeys : []));
  const allOpen = allKeys.length > 0 && allKeys.every((k) => open.has(k));
  const budget = data.hasBudget;
  const columns = budget ? ["Actual", "Budget", "Variance $", "Variance %"] : ["Actual"];

  const cells = (l: Pick<LineFigures, "actualCents" | "budgetCents" | "varianceCents" | "variancePct" | "favorable">) =>
    budget
      ? [
          <Money key="a" cents={l.actualCents} />,
          <Money key="b" cents={l.budgetCents} muted />,
          <VarianceAmount key="v" cents={l.varianceCents} favorable={l.favorable} />,
          <VariancePct key="p" value={l.variancePct} favorable={l.favorable} />,
        ]
      : [<Money key="a" cents={l.actualCents} />];

  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const section = (label: string, blocks: CategoryFigures[], total: LineFigures) => (
    <tbody>
      <MoneyRow label={<span className="font-heading text-base">{label}</span>} cells={columns.map(() => null)} tone="line" />
      {blocks.length === 0 && (
        <MoneyRow
          label={<span className="text-muted-foreground">Nothing recorded</span>}
          cells={cells({ actualCents: 0, budgetCents: 0, varianceCents: 0, variancePct: null, favorable: true })}
          indent={1}
        />
      )}
      {blocks.map((block) => {
        const expanded = open.has(block.key);
        const single = block.lines.length === 1 && block.lines[0].key === block.key;
        return (
          <React.Fragment key={block.key}>
            <MoneyRow
              tone="category"
              indent={1}
              label={
                single ? (
                  block.name
                ) : (
                  <button
                    type="button"
                    onClick={() => toggle(block.key)}
                    aria-expanded={expanded}
                    className="-my-2 flex min-h-11 w-full items-center gap-2 rounded-lg text-left font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <ChevronRight
                      aria-hidden
                      className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", expanded && "rotate-90")}
                    />
                    <span className="min-w-0">{block.name}</span>
                    <span className="sr-only">{expanded ? ", hide lines" : ", show lines"}</span>
                  </button>
                )
              }
              cells={cells(block)}
            />
            {expanded &&
              !single &&
              block.lines.map((line) => <MoneyRow key={line.key} label={line.name} cells={cells(line)} indent={2} />)}
          </React.Fragment>
        );
      })}
      <MoneyRow label={total.name} cells={cells(total)} tone="total" />
    </tbody>
  );

  return (
    <div className="flex flex-col gap-3">
      {allKeys.length > 0 && (
        <div className="flex justify-end px-5 sm:px-6">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(allOpen ? new Set() : new Set(allKeys))}
            aria-pressed={allOpen}
          >
            {allOpen ? "Show categories only" : "Show every line"}
          </Button>
        </div>
      )}
      <ReportTable caption={caption} minWidth={budget ? "min-w-[680px]" : "min-w-[360px]"}>
        <HeadRow first="" columns={columns} />
        {section("Income", data.income, data.totalIncome)}
        {section("Expenses", data.expense, data.totalExpense)}
        <tbody>
          <MoneyRow
            tone="grand"
            label="Net Surplus / (Deficit)"
            cells={
              budget
                ? [
                    <Money key="a" cents={data.net.actualCents} />,
                    <Money key="b" cents={data.net.budgetCents} muted />,
                    <VarianceAmount
                      key="v"
                      cents={data.net.varianceCents}
                      favorable={data.net.varianceCents >= 0}
                    />,
                    null,
                  ]
                : [<Money key="a" cents={data.net.actualCents} />]
            }
          />
        </tbody>
      </ReportTable>
    </div>
  );
}
