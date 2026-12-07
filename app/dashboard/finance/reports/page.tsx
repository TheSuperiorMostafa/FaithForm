import Link from "next/link";
import { FileBarChart, Presentation } from "lucide-react";

import { REPORTS_DESCRIPTION, REPORTS_TITLE } from "@/components/finance/reports/copy";
import { ReportControls } from "@/components/finance/reports/report-controls";
import { ReportView } from "@/components/finance/reports/report-view";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/page-header";
import { previousMonthEnd } from "@/lib/finance/board-packet";
import { addMonths, formatMonth, startOfMonth, todayIn, type Ymd } from "@/lib/finance/dates";
import {
  EXPENSE_GROUPS,
  EXPENSE_GROUP_LABELS,
  PERIOD_PRESETS,
  REPORT_KINDS,
  REPORT_SHORT_LABELS,
  loadReport,
  parseReportQuery,
  reportQueryParams,
  reportSubtitle,
} from "@/lib/finance/report-data";
import { getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

/** Month choices for "as of": newest first, back to when the books start (at most five years). */
function monthOptions(today: Ymd, booksStart: Ymd | null): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  const earliest = booksStart ? startOfMonth(booksStart) : addMonths(startOfMonth(today), -36);
  let cursor = startOfMonth(today);
  while (cursor >= earliest && options.length < 60) {
    options.push({ value: cursor.slice(0, 7), label: formatMonth(cursor) });
    cursor = addMonths(cursor, -1);
  }
  return options;
}

export default async function FinanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return null;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) {
    return (
      <EmptyState
        icon={FileBarChart}
        title="Reports start once Finance is set up"
        description="Set up your funds and opening balances first. Then Income & Expense, Fund Balances and the board packet build themselves."
        action={
          <Link href="/dashboard/finance" className={buttonVariants({ size: "lg" })}>
            Set up Finance
          </Link>
        }
      />
    );
  }

  const today = todayIn(context.timeZone);
  const query = parseReportQuery(await searchParams, { today, startMonth: books.settings.fiscalYearStartMonth });
  const result = await loadReport(books.admin, context.churchId, books, query);
  const months = monthOptions(today, books.settings.booksStartDate);
  if (!months.some((m) => m.value === query.asOf.slice(0, 7))) {
    months.push({ value: query.asOf.slice(0, 7), label: formatMonth(query.asOf) });
  }
  const lastMonth = previousMonthEnd(today);

  return (
    <div className="flex w-full flex-col gap-6">
      <SectionHeader
        title={REPORTS_TITLE}
        description={REPORTS_DESCRIPTION}
        action={
          <Link
            href={`/dashboard/finance/reports/board-packet?period=${lastMonth}`}
            className={buttonVariants({ size: "lg" })}
          >
            <Presentation className="size-5" aria-hidden />
            Board packet for {formatMonth(lastMonth)}
          </Link>
        }
      />
      <ReportControls
        state={{
          report: query.report,
          period: query.preset,
          asOf: query.asOf.slice(0, 7),
          from: query.range.from,
          to: query.range.to,
          fund: query.fundId ?? "",
          ministry: query.ministryId ?? "",
          groupBy: query.groupBy,
        }}
        reports={REPORT_KINDS.map((k) => ({ value: k, label: REPORT_SHORT_LABELS[k] }))}
        presets={PERIOD_PRESETS.map((p) => ({ value: p.value, label: p.label }))}
        groups={EXPENSE_GROUPS.map((g) => ({ value: g, label: EXPENSE_GROUP_LABELS[g] }))}
        months={months}
        funds={books.funds
          .filter((f) => f.isActive || f.id === query.fundId)
          .map((f) => ({ value: f.id, label: f.name }))}
        ministries={books.ministries
          .filter((m) => m.isActive || m.id === query.ministryId)
          .map((m) => ({ value: m.id, label: m.name }))}
      >
        <ReportView result={result} subtitle={reportSubtitle(result)} queryString={reportQueryParams(query).toString()} />
      </ReportControls>
    </div>
  );
}
