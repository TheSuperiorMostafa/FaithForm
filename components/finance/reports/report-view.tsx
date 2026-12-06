import type * as React from "react";
import { Receipt } from "lucide-react";

import { BalanceSheetTable } from "@/components/finance/reports/balance-sheet-table";
import { ExpenseDetailTable } from "@/components/finance/reports/expense-detail-table";
import { FundBalancesTable } from "@/components/finance/reports/fund-balances-table";
import { IncomeExpenseTable } from "@/components/finance/reports/income-expense-table";
import { ReportDownloads } from "@/components/finance/reports/report-downloads";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CASH_BASIS_NOTE, REPORT_TITLES, type ReportResult } from "@/lib/finance/report-data";

/** A statement card: title, period, downloads, any notes, then the table. */
export function ReportCard({
  title,
  subtitle,
  actions,
  notes,
  children,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
  notes?: React.ReactNode[];
  children: React.ReactNode;
}) {
  const shown = (notes ?? []).filter(Boolean);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 border-b border-border px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0 space-y-1">
          <h3 className="font-heading text-xl font-bold text-foreground">{title}</h3>
          <p className="text-[15px] text-muted-foreground">{subtitle}</p>
        </div>
        {actions}
      </div>
      {shown.length > 0 && (
        <div className="flex flex-col gap-1 border-b border-border bg-muted/40 px-5 py-3 text-[15px] text-foreground/80 sm:px-6">
          {shown.map((note, i) => (
            <p key={i}>{note}</p>
          ))}
        </div>
      )}
      <div className="py-3">{children}</div>
      <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground sm:px-6">{CASH_BASIS_NOTE}</p>
    </Card>
  );
}

export function ReportView({
  result,
  subtitle,
  queryString,
}: {
  result: ReportResult;
  subtitle: string;
  /** The page's query, so the downloads rebuild exactly what's on screen. */
  queryString: string;
}) {
  const title = REPORT_TITLES[result.kind];
  const actions = <ReportDownloads query={queryString} report={result.kind} what={`${title} report`} />;
  const caption = `${title}, ${subtitle}`;

  switch (result.kind) {
    case "income-expense":
      return (
        <ReportCard title={title} subtitle={subtitle} actions={actions} notes={[result.data.budgetNote]}>
          <IncomeExpenseTable data={result.data} caption={caption} />
        </ReportCard>
      );
    case "fund-balances":
      return (
        <ReportCard title={title} subtitle={subtitle} actions={actions}>
          <FundBalancesTable data={result.data} caption={caption} />
        </ReportCard>
      );
    case "balance-sheet":
      return (
        <ReportCard title={title} subtitle={subtitle} actions={actions}>
          <BalanceSheetTable data={result.data} caption={caption} />
        </ReportCard>
      );
    case "expense-detail": {
      const d = result.data;
      const notes = [
        d.voidCount
          ? `${d.voidCount === 1 ? "1 voided expense is" : `${d.voidCount} voided expenses are`} shown struck through and not counted in the totals.`
          : null,
        d.missingReceiptCount
          ? `${d.missingReceiptCount === 1 ? "1 expense is" : `${d.missingReceiptCount} expenses are`} missing a receipt.`
          : null,
      ];
      return (
        <ReportCard title={title} subtitle={subtitle} actions={actions} notes={notes}>
          {d.groups.length ? (
            <ExpenseDetailTable data={d} caption={caption} />
          ) : (
            <div className="px-5 py-3 sm:px-6">
              <EmptyState
                compact
                icon={Receipt}
                title="No expenses in this period"
                description="Expenses your treasurer records under Spending show up here, grouped the way you choose."
              />
            </div>
          )}
        </ReportCard>
      );
    }
  }
}
