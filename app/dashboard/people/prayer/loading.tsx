import {
  PeopleTabs,
  PRAYER_DESCRIPTION,
  PRAYER_FILTERS,
  PRAYER_TITLE,
} from "@/components/people/people-tabs";
import { List } from "@/components/ui/list-row";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";
import { getChurchAuth } from "@/lib/auth/church";
import { canReadPrayerRequests } from "@/lib/watch/prayer";
import { cn } from "@/lib/utils";

/**
 * Mirrors the prayer inbox: header, links, the Open / All choice, then
 * request rows. Words that never change are real text; only requests shimmer.
 */
export default async function PrayerRequestsLoading() {
  const auth = await getChurchAuth();
  return (
    <SkeletonContainer className="flex w-full flex-col gap-8" label="prayer requests">
      <PageHeader title={PRAYER_TITLE} description={PRAYER_DESCRIPTION} />

      <PeopleTabs showPrayer={auth ? canReadPrayerRequests(auth) : false} />

      <div className="flex flex-col gap-5">
        <div className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
          {PRAYER_FILTERS.map((option, index) => (
            <span
              key={option.value}
              className={cn(
                "inline-flex min-h-11 items-center rounded-lg px-4 text-[15px] font-semibold",
                index === 0 ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {option.label}
            </span>
          ))}
        </div>

        <List>
          {Array.from({ length: 4 }).map((_, i) => (
            <li key={i} className="flex flex-col gap-3 px-3 py-4 sm:px-4">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 space-y-1.5 py-0.5">
                  <Skeleton className={i % 2 === 0 ? "h-5 w-36" : "h-5 w-28"} />
                  <Skeleton className="h-4 w-48" />
                </div>
                <Skeleton className="h-7 w-20 rounded-full" />
              </div>
              <SkeletonText lines={i % 2 === 0 ? 3 : 2} lastLineWidth={i % 2 === 0 ? "w-2/5" : "w-3/4"} />
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-11 w-36 rounded-[10px]" />
                <Skeleton className="h-11 w-32 rounded-[10px]" />
                <Skeleton className="h-11 w-24 rounded-[10px]" />
              </div>
            </li>
          ))}
        </List>
      </div>
    </SkeletonContainer>
  );
}
