import { redirect } from "next/navigation";

import { EncoderDocsCard } from "@/components/live-streaming/encoder-docs-card";
import { EncoderPairingCard } from "@/components/live-streaming/encoder-pairing-card";
import { PlatformsCard } from "@/components/live-streaming/platforms-card";
import { StreamingSetupGuide } from "@/components/live-streaming/setup/streaming-setup-guide";
import { WatchLinksCard } from "@/components/live-streaming/watch-links-card";
import { WatchPageSettingsCard } from "@/components/live-streaming/watch-page-settings-card";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { SectionHeader } from "@/components/ui/page-header";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { listEncoderDevices } from "@/lib/stream/encoder";
import { getLiveBroadcastStatus } from "@/lib/stream/go-live";
import { listMediaSeries } from "@/lib/stream/media-library";
import { getRecordingSettings } from "@/lib/stream/recording-publication";
import { createClient } from "@/lib/supabase/server";
import { pageFeatureBlocked } from "@/lib/features/page-gate";
import { getWatchSetupContext } from "@/lib/watch/dashboard-stats";
import { getWatchSettings } from "@/lib/watch/settings";

export const dynamic = "force-dynamic";

export default async function StreamSetupPage() {
  if (await pageFeatureBlocked("live_stream")) return null;

  const supabase = createClient();
  const auth = await getChurchAuth();
  if (!auth) redirect("/login");

  const [status, devices, settings, series, access, watchSettings, watchContext] = await Promise.all([
    getLiveBroadcastStatus(auth.churchId, supabase),
    auth.isAdmin ? listEncoderDevices(auth.churchId, supabase) : Promise.resolve([]),
    getRecordingSettings(auth.churchId),
    listMediaSeries(auth.churchId),
    getFeatureAccess(),
    // Watch page settings are for admins: they hold where prayer requests go
    // and what was given, so other team members never load them.
    auth.isAdmin ? getWatchSettings(auth.churchId) : Promise.resolve(null),
    auth.isAdmin ? getWatchSetupContext(auth.churchId) : Promise.resolve(null),
  ]);

  const push = (platform: "youtube" | "facebook") => ({
    connected: status.platforms[platform].connected,
    detail:
      platform === "youtube" ? status.platforms.youtube.channelTitle : status.platforms.facebook.pageName,
    destinationReady: status.platforms[platform].destinationReady,
    lastPush: status.platforms[platform].lastPush,
    needsReconnect: status.platforms[platform].needsReconnect,
    reconnectReason: status.platforms[platform].reconnectReason,
  });

  return (
    <div className="flex w-full flex-col gap-8">
      <SectionHeader
        title="Set up streaming"
        description="Two steps. You only need to do this once."
      />

      <StreamingSetupGuide
        key={auth.churchId}
        churchId={auth.churchId}
        ingestServerUrl={status.settings.ingestServerUrl}
        autoGoLive={status.autoGoLive}
        isAdmin={auth.isAdmin}
        appEnabled={Boolean(access?.flags.member_app)}
        settings={settings}
        series={series.map((item) => ({ id: item.id, name: item.name }))}
        youtube={push("youtube")}
        facebook={push("facebook")}
      />

      {watchSettings && watchContext ? (
        <WatchPageSettingsCard
          key={`watch-${auth.churchId}`}
          initial={watchSettings}
          watchUrl={status.shareLinks.watchUrl}
          churchEmail={watchContext.churchEmail}
          usesFaithFormGiving={watchContext.usesFaithFormGiving}
          stats={watchContext.stats}
        />
      ) : null}

      <AdvancedSection
        title="Advanced"
        description="Optional remote OBS control, encoder settings, embed code, and how your last service reached YouTube and Facebook"
      >
        <EncoderPairingCard isAdmin={auth.isAdmin} devices={devices} />
        <div className="border-t border-border pt-5">
          <EncoderDocsCard />
        </div>
        <div className="border-t border-border pt-5">
          <WatchLinksCard shareLinks={status.shareLinks} />
        </div>
        <div className="flex flex-col gap-4 border-t border-border pt-5">
          <div className="flex flex-col gap-1">
            <h3 className="font-heading text-lg font-semibold">YouTube and Facebook</h3>
            <p className="text-[15px] text-muted-foreground">Whether your video reached them last time.</p>
          </div>
          <PlatformsCard isAdmin={auth.isAdmin} youtube={push("youtube")} facebook={push("facebook")} />
        </div>
      </AdvancedSection>
    </div>
  );
}
