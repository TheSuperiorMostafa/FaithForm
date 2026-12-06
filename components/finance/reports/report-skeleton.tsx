import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Loading pieces that match the report geometry exactly: the same card,
 * padding, borders and row heights. Static words (labels, button text)
 * render as real text; only the figures shimmer.
 */

/** A SegmentedControl's frame with its real choices, none chosen yet. */
export function SegmentedSkeleton({ labels }: { labels: string[] }) {
  return (
    <div aria-hidden className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
      {labels.map((label) => (
        <span
          key={label}
          className="flex min-h-11 items-center rounded-lg px-4 text-[15px] font-semibold text-muted-foreground"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

export function StaticButton({ label, variant = "outline", className }: { label: string; variant?: "outline" | "default"; className?: string }) {
  return (
    <span aria-hidden className={cn(buttonVariants({ variant }), className)}>
      {label}
    </span>
  );
}

/** A statement card with a table of shimmering rows. */
export function ReportCardSkeleton({
  rows = 10,
  columns = 4,
  actions = true,
}: {
  rows?: number;
  columns?: number;
  actions?: boolean;
}) {
  return (
    <div aria-hidden className="overflow-hidden rounded-2xl border border-border bg-card shadow-card dark:shadow-none">
      <div className="flex flex-col gap-4 border-b border-border px-5 py-5 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-7 w-56 max-w-full" />
          <Skeleton className="h-5 w-40" />
        </div>
        {actions && (
          <div className="flex flex-wrap gap-2">
            <StaticButton label="Download PDF" />
            <StaticButton label="Download spreadsheet (CSV)" />
          </div>
        )}
      </div>
      <div className="py-3">
        <div className="flex justify-end px-5 pb-3 sm:px-6">
          <Skeleton className="h-11 w-36 rounded-[10px]" />
        </div>
        <div className="flex flex-col">
          {Array.from({ length: rows }).map((_, i) => {
            const category = i % 4 === 0;
            return (
              <div
                key={i}
                className={cn(
                  "flex h-[45px] items-center gap-6 border-b border-border/60 pl-5 pr-5 sm:pl-6 sm:pr-6",
                  category && "bg-muted/60",
                )}
              >
                <Skeleton className={cn("h-4", category ? "w-40" : "w-32 sm:w-52", !category && "ml-6")} />
                <div className="ml-auto flex gap-6">
                  {Array.from({ length: columns }).map((__, c) => (
                    <Skeleton key={c} className={cn("h-4 w-16 sm:w-20", c > 0 && "hidden sm:block")} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground sm:px-6">
        Cash basis: income when received, expenses when paid.
      </p>
    </div>
  );
}
