import { requestSetupHelp } from "@/app/dashboard/church-setup/actions";
import { markWelcomeTourSeen } from "@/app/dashboard/welcome-tour-actions";
import { CoachTourProvider } from "@/components/onboarding/coach-tour";
import { ChurchSetupLauncher } from "@/components/onboarding/church-setup-launcher";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { WelcomeTourCard } from "@/components/onboarding/welcome-tour-card";
import { isFirstChurchAdminForAuth, loadChurchSetupPlan } from "@/lib/onboarding/church-setup-data";
import { coachStartHref } from "@/lib/onboarding/coach-tours";
import { WELCOME_TOUR_ID } from "@/lib/onboarding/learn-tours";
import { shouldOfferWelcomeTour } from "@/lib/onboarding/welcome-tour";
import { createClient } from "@/lib/supabase/server";

/**
 * Mounted once in the dashboard layout, inside a Suspense with no fallback:
 * both pieces float above the page, so arriving late moves nothing.
 *
 * - `CoachTourProvider` runs the guided tour a "Show me" link started, and
 *   resumes it after a refresh.
 * - The launcher appears only for the church's first admin, and only while
 *   their setup has something left (it retires after the celebration).
 * - Anyone else new to the team is offered the welcome walkthrough, once.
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
    const firstAdmin = auth?.churchId ? await isFirstChurchAdminForAuth(auth) : false;
    if (auth?.churchId && firstAdmin) {
      const access = await getFeatureAccess();
      const plan = await loadChurchSetupPlan(auth.churchId, access?.allowed ?? null);
      launcher = <ChurchSetupLauncher plan={plan} onRequestHelp={requestSetupHelp} />;
    } else if (auth?.churchId && !auth.impersonation && auth.joinedAt) {
      // The seen flag rides in the signed session token: no extra round trip.
      const { data } = await createClient().auth.getClaims();
      const offer = shouldOfferWelcomeTour({
        joinedAt: auth.joinedAt,
        userMetadata: (data?.claims?.user_metadata as Record<string, unknown> | undefined) ?? null,
        impersonating: false,
        isFirstAdmin: false,
      });
      if (offer) {
        launcher = (
          <WelcomeTourCard
            churchName={auth.churchName}
            tourHref={coachStartHref(WELCOME_TOUR_ID)}
            onSeen={markWelcomeTourSeen}
          />
        );
      }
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
