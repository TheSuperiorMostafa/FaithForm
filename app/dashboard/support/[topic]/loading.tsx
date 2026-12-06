import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";
import { HELP_PAGE_PATH } from "@/lib/support/help-topics";

/**
 * Mirrors one Help section's page: the back link and description are real;
 * the section name, its tour and the answers (which depend on the church's
 * tools) shimmer in the same grid.
 */
export default function HelpTopicLoading() {
  return (
    <SkeletonContainer className="flex w-full flex-col gap-8" label="help section">
      <div className="flex flex-col gap-2">
        <Link
          href={HELP_PAGE_PATH}
          className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg text-base font-semibold text-muted-foreground transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden />
          All help
        </Link>
        <header className="min-w-0 space-y-1.5">
          <Skeleton className="h-[35px] w-64 max-w-full sm:h-10" />
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">Quick answers to what churches ask most.</p>
        </header>
      </div>

      <Skeleton className="h-12 w-72 max-w-full rounded-[10px]" />

      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index}>
            <CardContent className="flex h-full flex-col gap-3 p-6">
              <Skeleton className="h-6 w-3/4" />
              <SkeletonText lines={3} className="flex-1" />
              <Skeleton className="h-11 w-44 rounded-[10px]" />
            </CardContent>
          </Card>
        ))}
      </div>
    </SkeletonContainer>
  );
}
