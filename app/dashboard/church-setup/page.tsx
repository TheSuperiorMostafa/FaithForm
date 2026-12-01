import { Suspense } from "react";
import { redirect } from "next/navigation";

import { requestSetupHelp } from "@/app/dashboard/church-setup/actions";
import { ChurchSetupChecklist } from "@/components/onboarding/church-setup-checklist";
import { ChurchSetupChecklistSkeleton } from "@/components/onboarding/church-setup-skeleton";
import { ChurchSetupHeader } from "@/components/onboarding/church-setup-header";
import { SETUP_CARD_CLASS } from "@/components/onboarding/church-setup-styles";
import { Card } from "@/components/ui/card";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { isFirstChurchAdminForAuth, loadChurchSetupPlan } from "@/lib/onboarding/church-setup-data";

export const dynamic = "force-dynamic";

/**
 * Church Setup: the guided checklist for a church's very first person, the
 * admin who accepted the invitation FaithForm sent when it created the church.
 * Teammates added later (and platform admins working inside a church) are
 * sent to Home; the same checklist also opens from the launcher on every
 * dashboard page.
 */
export default async function ChurchSetupPage() {
  const auth = await getChurchAuth();
  if (!auth) redirect("/login");
  if (!(await isFirstChurchAdminForAuth(auth))) redirect("/dashboard");

  return (
    <div className="flex w-full flex-col gap-8">
      <ChurchSetupHeader />
      <Suspense fallback={<ChurchSetupChecklistSkeleton />}>
        <ChurchSetupSection churchId={auth.churchId} />
      </Suspense>
    </div>
  );
}

async function ChurchSetupSection({ churchId }: { churchId: string }) {
  const access = await getFeatureAccess();
  const plan = await loadChurchSetupPlan(churchId, access?.allowed ?? null);
  return (
    <Card className={SETUP_CARD_CLASS}>
      <ChurchSetupChecklist plan={plan} onRequestHelp={requestSetupHelp} />
    </Card>
  );
}
