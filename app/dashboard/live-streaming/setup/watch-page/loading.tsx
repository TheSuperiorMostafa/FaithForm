import { ChevronDown } from "lucide-react";

import {
  WATCH_LINKS_DESCRIPTION,
  WATCH_LINKS_TITLE,
  WATCH_SETUP_ADMIN_ONLY_NOTE,
} from "@/components/live-streaming/live-tabs";
import { WatchPageSettingsCardSkeleton } from "@/components/live-streaming/watch-page-settings-card";
import { SkeletonContainer } from "@/components/ui/skeleton";
import { getChurchAuth } from "@/lib/auth/church";
import { isChurchFeatureEnabled } from "@/lib/features/access";

/** Watch Page Setup. The Setup tabs above it come from the layout, as real links. */
export default async function WatchPageSetupLoading() {
  // The watch page card is admin-only, and shows a giving count only when
  // Giving is on, so the skeleton asks the same two questions.
  const auth = await getChurchAuth();
  const isAdmin = Boolean(auth?.isAdmin && auth.churchId);
  const showGiving = isAdmin && auth ? await isChurchFeatureEnabled(auth.churchId, "giving") : false;

  return (
    <SkeletonContainer className="flex w-full flex-col gap-8" label="Watch page setup">
      {isAdmin ? (
        <WatchPageSettingsCardSkeleton showGiving={showGiving} />
      ) : (
        <p className="rounded-2xl border border-border bg-card px-5 py-4 text-[15px] text-muted-foreground">
          {WATCH_SETUP_ADMIN_ONLY_NOTE}
        </p>
      )}

      <div className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-border bg-card/50 px-5 py-3">
        <span className="space-y-0.5">
          <span className="block text-[15px] font-semibold">{WATCH_LINKS_TITLE}</span>
          <span className="block text-sm text-muted-foreground">{WATCH_LINKS_DESCRIPTION}</span>
        </span>
        <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      </div>
    </SkeletonContainer>
  );
}
