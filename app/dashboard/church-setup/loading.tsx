import { ChurchSetupChecklistSkeleton } from "@/components/onboarding/church-setup-skeleton";
import { ChurchSetupHeader } from "@/components/onboarding/church-setup-header";

/** The page's own header as real text; only the checklist's state shimmers. */
export default function ChurchSetupLoading() {
  return (
    <div className="flex w-full flex-col gap-8">
      <ChurchSetupHeader />
      <ChurchSetupChecklistSkeleton />
    </div>
  );
}
