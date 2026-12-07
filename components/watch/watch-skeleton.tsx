import { CalendarDays, Gift, HandHeart, Menu, NotebookPen } from "lucide-react";

import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";


const TABS = [
  { label: "Pray", icon: HandHeart },
  { label: "Give", icon: Gift },
  { label: "Schedule", icon: CalendarDays },
  { label: "Notes", icon: NotebookPen },
];

/**
 * Loading state for the watch page. Same grid as WatchShell: header, black
 * video stage with the title bar under it, and the panel with its tab bar.
 */
export function WatchSkeleton() {
  return (
    <SkeletonContainer
      label="Watch page"
      data-watch-shell=""
      className="grid h-[100dvh] grid-rows-[52px_minmax(0,1fr)] overflow-hidden bg-background text-foreground lg:grid-rows-[64px_minmax(0,1fr)]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-lg lg:size-9" />
          <Skeleton className="h-5 w-40" />
        </div>
        <div className="hidden items-center gap-1 lg:flex">
          <span className="inline-flex min-h-11 items-center px-3 text-sm font-medium text-muted-foreground">
            Past messages
          </span>
          <span aria-hidden className="mx-2 h-6 w-px bg-border" />
          <Skeleton className="h-11 w-28 rounded-lg" />
        </div>
        <span className="inline-flex min-h-11 items-center gap-2 px-3 text-sm font-medium lg:hidden">
          <Menu className="size-5" aria-hidden />
          Menu
        </span>
      </header>

      <div className="flex min-h-0 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_clamp(340px,26vw,440px)] lg:grid-rows-[minmax(0,1fr)]">
        <section aria-hidden className="relative flex min-h-0 shrink-0 flex-col bg-black lg:shrink">
          <div className="relative aspect-video max-h-[56dvh] w-full lg:aspect-auto lg:max-h-none lg:flex-1" />
          <div className="hidden h-[72px] shrink-0 flex-col justify-center gap-2 bg-background px-6 lg:flex">
            <Skeleton className="h-5 w-72 max-w-full" />
            <Skeleton className="h-3.5 w-40" />
          </div>
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-border bg-card px-4 py-2.5 lg:hidden">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-28" />
          </div>
        </section>

        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] bg-card lg:border-l lg:border-border">
          <div aria-hidden className="min-h-0 overflow-hidden px-4 py-5 sm:px-5">
            <Skeleton className="mb-4 h-6 w-40" />
            <div className="rounded-2xl border border-border p-5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="mt-2 h-6 w-3/4" />
              <SkeletonText lines={2} size="sm" className="mt-3" />
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
                <Skeleton className="h-16 rounded-xl" />
              </div>
            </div>
            <div className="mt-5 space-y-3">
              <Skeleton className="h-20 rounded-2xl" />
              <Skeleton className="h-20 rounded-2xl" />
            </div>
          </div>
          <div className="grid h-[calc(64px+env(safe-area-inset-bottom))] grid-cols-4 border-t border-border pb-[env(safe-area-inset-bottom)] lg:h-[72px] lg:pb-0">
            {TABS.map(({ label, icon: Icon }) => (
              <span key={label} className="flex flex-col items-center justify-center gap-1 text-xs font-semibold text-muted-foreground">
                <Icon className="size-5" strokeWidth={1.75} aria-hidden />
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </SkeletonContainer>
  );
}
