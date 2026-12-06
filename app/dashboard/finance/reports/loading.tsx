import { REPORTS_DESCRIPTION, REPORTS_TITLE } from "@/components/finance/reports/copy";
import { ReportCardSkeleton, SegmentedSkeleton } from "@/components/finance/reports/report-skeleton";
import { SectionHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";

/** Mirrors `page.tsx`: header and its button, the report and period choices, then the statement card. */
export default function FinanceReportsLoading() {
  return (
    <SkeletonContainer label="Reports" className="flex w-full flex-col gap-6">
      <SectionHeader
        title={REPORTS_TITLE}
        description={REPORTS_DESCRIPTION}
        action={<Skeleton className="h-12 w-72 max-w-full rounded-[10px]" />}
      />
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6 dark:shadow-none">
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">Report</span>
            <SegmentedSkeleton labels={["Income & Expense", "Fund Balances", "Expense detail", "Balance Sheet"]} />
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-5">
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">Period</span>
              <SegmentedSkeleton labels={["Month", "Quarter", "Year to date", "Year", "Custom range"]} />
            </div>
            <div className="flex min-w-[12rem] flex-col gap-2">
              <Skeleton className="my-[3px] h-[18px] w-24" />
              <Skeleton className="h-11 w-48 rounded-[10px]" />
            </div>
          </div>
        </div>
        <ReportCardSkeleton />
      </div>
    </SkeletonContainer>
  );
}
