import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Smartphone } from "lucide-react";

import {
  getCampusesForSettings,
  getInvitationsForSettings,
} from "@/app/dashboard/settings/faithform-actions";
import { getPendingJoinRequests } from "@/app/dashboard/people/claim-actions";
import { flyerColors } from "@/components/church-app/app-flyer-content";
import { AppQrCard } from "@/components/church-app/app-qr-card";
import { AutomaticCheckinSummaryCard } from "@/components/attendance/automatic-checkin-summary-card";
import { FaithFormVisibilityCard } from "@/components/member-app/app-visibility-card";
import { ChurchAppSettings } from "@/components/member-app/church-app-settings";
import { JoinRequestsPanel } from "@/components/people/join-requests-panel";
import { VisitorInvitationsCard } from "@/components/settings/visitor-invitations-card";
import { ChurchBrandColorsCard } from "@/components/settings/church-brand-colors-card";
import { BrandColorsSkeleton } from "@/components/settings/brand-colors-skeleton";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { SkeletonContainer } from "@/components/ui/skeleton";
import { readChurchAutomaticReadiness } from "@/lib/attendance/v2/geofence-config";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { getChurchAppInfo } from "@/lib/queries/church-app-info";
import { getChurchDiscoverySettings } from "@/lib/queries/faithform-settings";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

export default async function MemberAppPage() {
  if (await pageFeatureBlocked("member_app")) return null;

  const auth = await getChurchAuth();
  if (!auth) redirect("/login");

  if (!auth.churchId) {
    return (
      <div className="flex w-full flex-col items-center justify-center gap-3 py-16 text-center">
        <h2 className="text-xl font-semibold text-foreground">
          Your account isn&apos;t connected to a church yet
        </h2>
        <p className="max-w-md text-base text-muted-foreground">
          Ask your church admin for an invite, then come back here to manage
          how your church appears in the app.
        </p>
      </div>
    );
  }

  const [discovery, campuses, invitationPage, relationships, readiness, access, churchInfo] =
    await Promise.all([
      getChurchDiscoverySettings(auth.churchId),
      getCampusesForSettings(),
      getInvitationsForSettings(),
      getPendingJoinRequests(),
      // The same readiness the phones get; a failure only hides the card.
      readChurchAutomaticReadiness(auth.churchId).catch(() => null),
      getFeatureAccess(),
      getChurchAppInfo(auth.churchId).catch(() => null),
    ]);

  // The app no longer asks anyone to join, so new requests stop arriving.
  // Requests made from older app builds still get an answer here.
  const joinRequests = relationships.items.filter(
    (relationship) => relationship.state === "pending",
  );

  const canUseAttendance = access?.allowed.includes("attendance") ?? false;
  // The flyer can only promise app search when search will actually find the church.
  const findableInSearch = discovery.isDiscoverable && discovery.joinPolicy !== "invite_only";

  return (
    <div className="flex w-full flex-col gap-8">
      <PageHeader
        title="Church App"
        icon={Smartphone}
        description="Your church's page in the FaithForm app, and how people find and add your church."
      />

      <ChurchAppSettings
        churchInfo={churchInfo}
        canEdit={auth.isAdmin}
        editorFallback={
          <ErrorState
            title="We couldn't load your church page"
            description="Nothing was changed. Refresh the page to try again."
            compact
          />
        }
        colors={auth.isAdmin && (
          <section id="app-colors" className="scroll-mt-6" aria-label="App colors" data-coach="app-colors">
            <Suspense fallback={<SkeletonContainer label="App colors"><BrandColorsSkeleton /></SkeletonContainer>}>
              <ChurchBrandColorsCard churchId={auth.churchId} appEnabled />
            </Suspense>
          </section>
        )}
        access={
          <div className="flex flex-col gap-8">
            {joinRequests.length > 0 && <JoinRequestsPanel requests={joinRequests} />}

            <section className="flex flex-col gap-4" aria-labelledby="church-access-heading" data-coach="app-find-join">
              <SectionHeader
                id="church-access-heading"
                title="How people add your church"
                description="Each person has one church in the app. Invitation links are the easiest way in; being listed in search is optional."
              />
              <div className="grid gap-5 lg:grid-cols-2">
                <FaithFormVisibilityCard
                  isAdmin={auth.isAdmin}
                  isDiscoverable={discovery.isDiscoverable}
                  publicSummary={discovery.publicSummary}
                  joinPolicy={discovery.joinPolicy}
                  slug={discovery.slug}
                  campuses={campuses}
                  canFindAddress={auth.isAdmin && canUseAttendance}
                />
                <VisitorInvitationsCard
                  isAdmin={auth.isAdmin}
                  invitations={invitationPage.items}
                />
              </div>
              <AppQrCard
                churchName={churchInfo?.info.name ?? auth.churchName ?? ""}
                logoUrl={churchInfo?.info.logoUrl || null}
                colors={flyerColors(churchInfo?.context.primaryColor, churchInfo?.context.accentColor)}
                findableInSearch={findableInSearch}
              />
            </section>

            {readiness ? (
              <AutomaticCheckinSummaryCard
                problem={readiness.problem}
                watching={readiness.regions.map((region) => ({
                  campusName: region.campusName,
                  radiusMeters: region.radiusMeters,
                }))}
                nextWindow={readiness.windows[0] ?? null}
                canOpenSetup={canUseAttendance}
              />
            ) : null}
          </div>
        }
      />
    </div>
  );
}
