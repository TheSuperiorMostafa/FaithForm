import { BalanceSheetTable } from "@/components/finance/reports/balance-sheet-table";
import { FundBalancesTable } from "@/components/finance/reports/fund-balances-table";
import { IncomeExpenseTable } from "@/components/finance/reports/income-expense-table";
import { ReportCard } from "@/components/finance/reports/report-view";
import { StatusBadge } from "@/components/ui/status-badge";
import type { PacketFigures } from "@/lib/finance/board-packet";
import { formatDay } from "@/lib/finance/dates";

/** The packet's figures, exactly as stored when it was built (what the summary was written from). */
export function PacketFiguresView({ figures }: { figures: PacketFigures }) {
  const reconciled = figures.reconciledThrough;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-5 py-4 shadow-card sm:px-6 dark:shadow-none">
        <span className="text-[15px] font-semibold text-foreground">Bank reconciliation</span>
        {reconciled ? (
          <StatusBadge tone={reconciled >= figures.periodEnd ? "done" : "attention"}>
            Books reconciled through {formatDay(reconciled)}
          </StatusBadge>
        ) : (
          <StatusBadge tone="attention">Not reconciled yet</StatusBadge>
        )}
      </div>
      <ReportCard
        title="Income & Expense"
        subtitle={`${figures.monthLabel} · compared with the budget`}
        notes={[figures.month.budgetNote]}
      >
        <IncomeExpenseTable data={figures.month} caption={`Income & Expense, ${figures.monthLabel}`} />
      </ReportCard>
      <ReportCard
        title="Income & Expense: year to date"
        subtitle={`${figures.fiscalYearLabel} through ${formatDay(figures.periodEnd)}`}
        notes={[figures.ytd.budgetNote]}
      >
        <IncomeExpenseTable data={figures.ytd} caption={`Income & Expense, ${figures.fiscalYearLabel} year to date`} />
      </ReportCard>
      <ReportCard title="Fund Balances" subtitle={figures.monthLabel}>
        <FundBalancesTable data={figures.fundBalances} caption={`Fund Balances, ${figures.monthLabel}`} />
      </ReportCard>
      <ReportCard title="Statement of Financial Position" subtitle={`As of ${formatDay(figures.periodEnd)}`}>
        <BalanceSheetTable data={figures.balanceSheet} caption={`Statement of Financial Position, ${formatDay(figures.periodEnd)}`} />
      </ReportCard>
    </div>
  );
}
