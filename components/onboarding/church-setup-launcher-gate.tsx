import { requestSetupHelp } from "@/app/dashboard/church-setup/actions";
import { CoachTourProvider } from "@/components/onboarding/coach-tour";
import { ChurchSetupLauncher } from "@/components/onboarding/church-setup-launcher";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { isFirstChurchAdminForAuth, loadChurchSetupPlan } from "@/lib/onboarding/church-setup-data";

/**
 * Mounted once in the dashboard layout, inside a Suspense with no fallback:
 * both pieces float above the page, so arriving late moves nothing.
 *
 * - `CoachTourProvider` runs the guided tour a "Show me" link started, and
 *   resumes it after a refresh.
 * - The launcher appears only for the church's first admin, and only while
 *   their setup has something left (it retires after the celebration).
 *
 * A failure here hides the launcher; it never breaks a dashboard page.
 */
export async function ChurchSetupLauncherGate() {
  let launcher: React.ReactNode = null;
  let userId: string | null = null;
  try {
    const auth = await getChurchAuth();
    // A platform admin working inside a church runs no church tours.
    if (auth && !auth.impersonation) userId = auth.userId;
    if (auth?.churchId && (await isFirstChurchAdminForAuth(auth))) {
      const access = await getFeatureAccess();
      const plan = await loadChurchSetupPlan(auth.churchId, access?.allowed ?? null);
      launcher = <ChurchSetupLauncher plan={plan} onRequestHelp={requestSetupHelp} />;
    }
  } catch (error) {
    console.error("[church-setup] launcher:", error instanceof Error ? error.name : "unknown");
  }

  return (
    <>
      {userId && <CoachTourProvider userId={userId} />}
      {launcher}
    </>
  );
}
