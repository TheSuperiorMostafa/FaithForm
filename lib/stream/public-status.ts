import type { SupabaseClient } from "@supabase/supabase-js";

import { getPublicStreamEventByChurchId } from "@/lib/stream/events";
import { getHlsPlaybackUrl } from "@/lib/stream/playback";
import { isPreviewIngestActive } from "@/lib/stream/preview-ingest";
import { getActiveStreamSession } from "@/lib/stream/sessions";
import { createAdminClient } from "@/lib/supabase/admin";

export type PublicLiveStatus = {
  eventTitle: string | null;
  startsAt: string | null;
  countdownEnabled: boolean;
  chatEnabled: boolean;
  status: "countdown" | "offline" | "live" | "ended";
  playbackUrl: string | null;
  streamEventId: string | null;
  speaker: string | null;
};

/**
 * Where a church's public stream is right now. Shared by the polling
 * endpoint (`/api/stream/public-status`) and the watch page's first render,
 * so both always agree.
 */
export async function getPublicLiveStatus(
  churchId: string,
  client?: SupabaseClient,
): Promise<PublicLiveStatus> {
  const admin = client ?? createAdminClient();
  const [event, session, previewIngestActive] = await Promise.all([
    getPublicStreamEventByChurchId(churchId, admin),
    getActiveStreamSession(churchId, admin),
    isPreviewIngestActive(churchId, admin),
  ]);

  const hasIngest = previewIngestActive || Boolean(session?.ingestStartedAt);

  let status: PublicLiveStatus["status"] = "offline";
  if (
    session &&
    hasIngest &&
    (session.status === "live" ||
      session.status === "waiting_for_encoder" ||
      session.status === "preparing")
  ) {
    status = "live";
  } else if (event?.status === "ended") {
    status = "ended";
  } else if (
    event?.status === "scheduled" &&
    event.countdownEnabled &&
    new Date(event.startsAt).getTime() > Date.now()
  ) {
    status = "countdown";
  }

  const playbackUrl =
    status === "live" && hasIngest && event?.id
      ? getHlsPlaybackUrl({ churchId, eventId: event.id, audience: "public" })
      : null;

  return {
    eventTitle: event?.title ?? null,
    startsAt: event?.startsAt ?? null,
    countdownEnabled: event?.countdownEnabled ?? false,
    chatEnabled: event?.chatEnabled ?? false,
    status,
    playbackUrl,
    streamEventId: event?.id ?? null,
    speaker: event?.speakers?.filter(Boolean).join(", ") || event?.speaker || null,
  };
}
