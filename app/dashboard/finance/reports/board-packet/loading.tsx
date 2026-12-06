import { ArrowLeft } from "lucide-react";

import { BOARD_PACKET_DESCRIPTION, BOARD_PACKET_TITLE } from "@/components/finance/reports/copy";
import { ReportCardSkeleton } from "@/components/finance/reports/report-skeleton";
import { buttonVariants } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";

/** Mirrors `page.tsx`: back link, header and its button, the month bar, the summary, then the figures. */
export default function BoardPacketLoading() {
  return (
    <SkeletonContainer label="Board packet" className="flex w-full flex-col gap-6">
      <div>
        <span aria-hidden className={buttonVariants({ variant: "ghost", size: "sm" })}>
          <ArrowLeft />
          All reports
        </span>
      </div>
      <SectionHeader
        title={BOARD_PACKET_TITLE}
        description={BOARD_PACKET_DESCRIPTION}
        action={<Skeleton className="h-12 w-52 rounded-[10px]" />}
      />
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:flex-row sm:items-end sm:justify-between sm:p-6 dark:shadow-none">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-[14rem] flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">Month</span>
            <Skeleton className="h-11 w-56 rounded-[10px]" />
          </div>
          <div className="flex min-h-11 items-center">
            <Skeleton className="h-8 w-28 rounded-full" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-11 w-48 rounded-[10px]" />
          <Skeleton className="h-11 w-40 rounded-[10px]" />
        </div>
      </div>
      <div aria-hidden className="overflow-hidden rounded-2xl border border-border bg-card shadow-card dark:shadow-none">
        <div className="flex flex-col gap-2 border-b border-border px-5 py-5 sm:px-6">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-5 w-full max-w-lg" />
        </div>
        <div className="flex max-w-3xl flex-col gap-5 px-5 py-5 sm:px-6">
          <SkeletonText lines={3} size="lg" />
          <SkeletonText lines={4} size="lg" lastLineWidth="w-2/5" />
          <SkeletonText lines={2} size="lg" lastLineWidth="w-1/2" />
        </div>
      </div>
      <ReportCardSkeleton rows={8} actions={false} />
    </SkeletonContainer>
  );
}
