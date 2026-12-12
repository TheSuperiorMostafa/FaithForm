import { redirect } from "next/navigation";

import {
  WATCH_LINKS_DESCRIPTION,
  WATCH_LINKS_TITLE,
  WATCH_SETUP_ADMIN_ONLY_NOTE,
} from "@/components/live-streaming/live-tabs";
import { WatchLinksCard } from "@/components/live-streaming/watch-links-card";
import { WatchPageSettingsCard } from "@/components/live-streaming/watch-page-settings-card";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { getChurchAuth } from "@/lib/auth/church";
import { pageFeatureBlocked } from "@/lib/features/page-gate";
import { getLiveBroadcastStatus } from "@/lib/stream/go-live";
import { createClient } from "@/lib/supabase/server";
import { getWatchSetupContext } from "@/lib/watch/dashboard-stats";
import { getWatchSettings } from "@/lib/watch/settings";

export const dynamic = "force-dynamic";

/**
 * Watch Page Setup: everything people see when they watch. Its link, prayer,
 * giving, notes, the first tab, where the video comes from, and the links
 * and embed code for sharing it.
 */
export default async function WatchPageSetupPage() {
  if (await pageFeatureBlocked("live_stream")) return null;

  const supabase = createClient();
  const auth = await getChurchAuth();
  if (!auth) redirect("/login");

  const [status, watchSettings, watchContext] = await Promise.all([
    getLiveBroadcastStatus(auth.churchId, supabase),
    // Watch page settings are for admins: they hold where prayer requests go
    // and what was given, so other team members never load them.
    auth.isAdmin ? getWatchSettings(auth.churchId) : Promise.resolve(null),
    auth.isAdmin ? getWatchSetupContext(auth.churchId) : Promise.resolve(null),
  ]);

  return (
    <div className="flex w-full flex-col gap-8">
      {watchSettings && watchContext ? (
        <WatchPageSettingsCard
          key={`watch-${auth.churchId}`}
          initial={watchSettings}
          watchUrl={status.shareLinks.watchUrl}
          churchEmail={watchContext.churchEmail}
          usesFaithFormGiving={watchContext.usesFaithFormGiving}
          stats={watchContext.stats}
        />
      ) : (
        <p className="rounded-2xl border border-border bg-card px-5 py-4 text-[15px] text-muted-foreground">
          {WATCH_SETUP_ADMIN_ONLY_NOTE}
        </p>
      )}

      <AdvancedSection title={WATCH_LINKS_TITLE} description={WATCH_LINKS_DESCRIPTION}>
        <WatchLinksCard shareLinks={status.shareLinks} showHeading={false} />
      </AdvancedSection>
    </div>
  );
}
