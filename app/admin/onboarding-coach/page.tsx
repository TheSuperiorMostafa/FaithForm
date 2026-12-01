import { OnboardingCoachPractice } from "@/components/onboarding/onboarding-coach-practice";
import { PracticeChrome } from "@/components/onboarding/practice-chrome";

export const dynamic = "force-dynamic";

/**
 * Practice mode for the Church Setup coach. The admin layout already limits
 * this to platform admins (`requireSuperAdmin`); the page reads no church and
 * writes nothing.
 */
export default function OnboardingCoachPracticePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PracticeChrome />
      <OnboardingCoachPractice />
    </div>
  );
}
