import { ChurchSetupChecklistSkeleton } from "@/components/onboarding/church-setup-skeleton";
import { PracticeChrome } from "@/components/onboarding/practice-chrome";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";

/** The header and banner as real text; the preview controls and checklist shimmer. */
export default function OnboardingCoachPracticeLoading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PracticeChrome />
      <SkeletonContainer label="Onboarding coach practice" className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <p className="text-lg font-bold text-foreground">Preview a church at</p>
          <Skeleton className="h-[54px] w-full max-w-xl rounded-xl" />
        </div>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="flex min-w-0 flex-col gap-3">
            <p className="text-lg font-bold text-foreground">Church Setup page</p>
            <ChurchSetupChecklistSkeleton />
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <p className="text-lg font-bold text-foreground">Launcher</p>
            <Skeleton className="h-11 w-56 rounded-full" />
            <p className="mt-3 text-lg font-bold text-foreground">Guided tours</p>
            {Array.from({ length: 7 }).map((_, index) => (
              <Skeleton key={index} className="h-[68px] w-full rounded-2xl" />
            ))}
          </div>
        </div>
      </SkeletonContainer>
    </div>
  );
}
