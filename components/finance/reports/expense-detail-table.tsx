import Link from "next/link";
import { Paperclip } from "lucide-react";

import { HeadRow, Money, MoneyRow, ReportTable } from "@/components/finance/reports/report-table";
import { formatDay } from "@/lib/finance/dates";
import type { ExpenseDetailFigures } from "@/lib/finance/report-data";
import { cn } from "@/lib/utils";

/**
 * Expenses in the period, grouped by category, vendor or ministry. Each row
 * opens the expense (and its receipt). Voids are listed struck through and
 * left out of every total.
 */
export function ExpenseDetailTable({ data, caption }: { data: ExpenseDetailFigures; caption: string }) {
  const columns = ["Date", "Line", "Fund", "Receipt", "Amount"];
  return (
    <ReportTable caption={caption} minWidth="min-w-[820px]">
      <HeadRow first="Paid to" columns={columns} />
      {data.groups.map((group) => (
        <tbody key={group.key}>
          <MoneyRow
            label={group.name}
            tone="category"
            cells={[null, null, null, null, <Money key="t" cents={group.totalCents} />]}
          />
          {group.rows.map((row) => {
            const title = row.vendor ?? row.description ?? "Expense";
            const detail = row.vendor && row.description ? row.description : null;
            return (
              <MoneyRow
                key={row.key}
                indent={1}
                struck={row.isVoid}
                label={
                  <Link
                    href={`/dashboard/finance/spending/${row.expenseId}`}
                    className="-my-1.5 flex min-h-11 flex-col justify-center rounded-lg font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-accent"
                  >
                    <span className="truncate">{title}</span>
                    {(detail || row.isVoid) && (
                      <span className="truncate text-sm font-normal text-muted-foreground">
                        {row.isVoid ? "Voided" : ""}
                        {row.isVoid && detail ? " · " : ""}
                        {detail}
                      </span>
                    )}
                    <span className="sr-only">, open this expense</span>
                  </Link>
                }
                cells={[
                  <span key="d" className="text-foreground/80">{formatDay(row.date)}</span>,
                  <span key="l" className="block max-w-[12rem] truncate text-left">{row.line}</span>,
                  <span key="f" className="block max-w-[10rem] truncate text-left">{row.fund}</span>,
                  <span
                    key="r"
                    className={cn(
                      "inline-flex items-center gap-1.5 text-sm font-medium",
                      row.hasReceipt ? "text-foreground/80" : "text-orange-800 dark:text-orange-300",
                    )}
                  >
                    {row.hasReceipt ? (
                      <>
                        <Paperclip aria-hidden className="size-4" /> Attached
                      </>
                    ) : (
                      "Missing"
                    )}
                  </span>,
                  <Money key="a" cents={row.amountCents} muted={row.isVoid} />,
                ]}
              />
            );
          })}
        </tbody>
      ))}
      <tbody>
        <MoneyRow
          label="Total expenses"
          tone="grand"
          cells={[null, null, null, null, <Money key="t" cents={data.totalCents} />]}
        />
      </tbody>
    </ReportTable>
  );
}
