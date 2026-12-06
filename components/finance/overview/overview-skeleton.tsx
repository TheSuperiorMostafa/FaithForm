import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";

/** Matches FinanceOverview: four tiles, trend + side cards, bills + funds. */
export function FinanceOverviewSkeleton() {
  return (
    <SkeletonContainer label="Finance overview" className="flex flex-col gap-8">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col justify-between sm:min-h-44 gap-4 rounded-2xl bg-primary/90 p-5 sm:p-6 dark:bg-card dark:ring-1 dark:ring-accent/40">
          <div aria-hidden className="flex flex-col gap-2">
            <Skeleton className="h-4 w-32 bg-white/20 dark:bg-muted" />
            <Skeleton className="h-9 w-40 bg-white/20 dark:bg-muted" />
          </div>
          <div aria-hidden className="flex flex-col gap-2">
            <Skeleton className="h-3.5 w-full bg-white/15 dark:bg-muted" />
            <Skeleton className="h-3.5 w-full bg-white/15 dark:bg-muted" />
            <Skeleton className="h-3.5 w-4/5 bg-white/15 dark:bg-muted" />
          </div>
        </div>
        {[0, 1, 2].map((i) => (
          <Card key={i} className="flex flex-col justify-between sm:min-h-44 gap-4 p-5 sm:p-6">
            <div aria-hidden className="flex flex-col gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-36" />
            </div>
            <div aria-hidden className="flex flex-col gap-2">
              <Skeleton className="h-2 w-full rounded-full" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-5 p-5 sm:p-6 lg:col-span-2">
          <SectionHeader title="The last 12 months" description="Gifts and other income against what the church spent." />
          <Skeleton aria-hidden className="aspect-[720/280] h-auto w-full rounded-xl" />
        </Card>
        <Card className="flex flex-col gap-4 p-5 sm:p-6">
          <SectionHeader title="Things to know" />
          <SkeletonText lines={4} />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {["Treasurer's to-do", "Bills coming up", "Funds"].map((title) => (
          <Card key={title} className="flex flex-col gap-4 p-5 sm:p-6">
            <SectionHeader title={title} />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} aria-hidden className="flex items-center justify-between gap-4 py-1.5">
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3.5 w-24" />
                </div>
                <Skeleton className="h-5 w-16" />
              </div>
            ))}
          </Card>
        ))}
      </div>
    </SkeletonContainer>
  );
}
