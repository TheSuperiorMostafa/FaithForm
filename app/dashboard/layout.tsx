import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Toaster } from "sonner";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { ImpersonationBanner } from "@/components/dashboard/impersonation-banner";
import { WhatsNewGate } from "@/components/dashboard/whats-new-gate";
import { ChurchSetupLauncherGate } from "@/components/onboarding/church-setup-launcher-gate";
import { CloudImagePicker } from "@/components/uploads/cloud-image-picker";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { cloudPickConfigFromEnv } from "@/lib/uploads/cloud-pick";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [auth, featureAccess] = await Promise.all([
    getChurchAuth(),
    getFeatureAccess(),
  ]);

  // No staff membership, no dashboard — including for a signed-in FaithForm
  // visitor who arrived here on a stale or misrouted link. `/login` is the one
  // place that decides what a signed-in account without a church should see,
  // and it renders that state rather than bouncing back here: this pair used
  // to redirect to each other, which the browser showed as a blank page.
  // Authorization itself is unchanged — nothing here grants access.
  if (!auth) {
    redirect("/login");
  }

  return (
    <>
      <DashboardShell
        userEmail={auth.userEmail}
        churchName={auth.churchName}
        role={auth.role}
        allowedFeatures={featureAccess?.allowed ?? []}
        banner={
          auth.impersonation ? (
            <ImpersonationBanner churchName={auth.churchName} expiresAt={auth.impersonation.expiresAt} />
          ) : null
        }
      >
        {children}
      </DashboardShell>
      {/* The newest release this person hasn't seen, for the features they can open. */}
      <Suspense fallback={null}>
        <WhatsNewGate />
      </Suspense>
      {/* The first admin's Church Setup launcher and "Show me" coach marks; both float, so no fallback. */}
      <Suspense fallback={null}>
        <ChurchSetupLauncherGate />
      </Suspense>
      {/* "Add a picture": Your computer, Google Drive or Dropbox for every image upload. */}
      <CloudImagePicker config={cloudPickConfigFromEnv()} />
      <Toaster richColors position="top-center" />
    </>
  );
}
