"use client";

import { Link2 } from "lucide-react";
import { StreamShareLinksPanel } from "@/components/live-streaming/stream-share-links-panel";
import { WATCH_LINKS_DESCRIPTION, WATCH_LINKS_TITLE } from "@/components/live-streaming/live-tabs";
import type { StreamShareLinks } from "@/lib/stream/share-links";

type WatchLinksCardProps = {
  shareLinks: StreamShareLinks;
  /** Off when a surrounding section already names it (Setup › Watch Page Setup). */
  showHeading?: boolean;
};

/** Watch page links and the website embed code, for Setup › Watch Page Setup. */
export function WatchLinksCard({ shareLinks, showHeading = true }: WatchLinksCardProps) {
  return (
    <div className="flex flex-col gap-4">
      {showHeading ? (
        <div className="flex items-start gap-3">
          <Link2 className="mt-1 size-5 shrink-0 text-accent" aria-hidden />
          <div className="flex flex-col gap-1">
            <h3 className="font-heading text-lg font-semibold">{WATCH_LINKS_TITLE}</h3>
            <p className="text-[15px] text-muted-foreground">{WATCH_LINKS_DESCRIPTION}</p>
          </div>
        </div>
      ) : null}
      <StreamShareLinksPanel shareLinks={shareLinks} />
    </div>
  );
}
