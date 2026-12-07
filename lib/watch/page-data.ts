import "server-only";

import { isChurchFeatureEnabled } from "@/lib/features/access";
import { getGivableFundsForChurch } from "@/lib/giving/funds";
import { resolvePublishedContentRelationshipState } from "@/lib/mobile/v1/discovery-service";
import { getChurchBySlug } from "@/lib/queries/giving";
import { getSermonDetail } from "@/lib/sermons/v1/sermon-service";
import { getLinkedPresentation } from "@/lib/sermons/v1/service-links";
import { getPublicLiveStatus } from "@/lib/stream/public-status";
import { getWebRecording, listWebRecordings } from "@/lib/stream/web-recordings";
import { createAdminClient } from "@/lib/supabase/admin";
import { enabledOAuthProviders, getWatchMember } from "@/lib/watch/member";
import { listUpcomingWatchServices } from "@/lib/watch/schedule";
import { getWatchSettings, youtubeEmbedUrl } from "@/lib/watch/settings";
import type {
  WatchGiving,
  WatchPageData,
  WatchPlayback,
  WatchSermonHeader,
  WatchSubject,
} from "@/lib/watch/types";

/**
 * Everything the watch page needs for its first render, in one place, so the
 * page, a church site's `/live` and the app's web view all show the same
 * thing. Live status keeps updating on the client after this.
 */
export async function getWatchPageData(input: {
  slug: string;
  /** A specific past message (`/live/[slug]/watch/[id]`). */
  recordingId?: string | null;
  /** `/live/<slug>` on the platform, `/live` on a church's own domain. */
  basePath: string;
  embed?: "app" | null;
  websiteHref?: string | null;
}): Promise<WatchPageData | null> {
  const church = await getChurchBySlug(input.slug);
  if (!church) return null;
  if (!(await isChurchFeatureEnabled(church.churchId, "live_stream"))) return null;

  const admin = createAdminClient();
  const timeZone = church.timeZone ?? "America/New_York";

  const [settings, live, schedule, member, givingEnabled, churchRow] = await Promise.all([
    getWatchSettings(church.churchId, admin),
    getPublicLiveStatus(church.churchId, admin),
    listUpcomingWatchServices(church.churchId, 4, admin),
    getWatchMember(),
    isChurchFeatureEnabled(church.churchId, "giving"),
    admin.from("churches").select("website").eq("id", church.churchId).maybeSingle(),
  ]);

  // ---- What is playing ------------------------------------------------------
  let mode: WatchPageData["mode"] = "replay";
  let subject: WatchSubject | null = null;
  let playback: WatchPlayback = { kind: "none" };
  let recordingId: string | null = null;
  let header: Omit<WatchSermonHeader, "passages" | "outline" | "sermonId"> | null = null;

  const youtube =
    settings.streamSource === "youtube" ? youtubeEmbedUrl(settings.youtubeLiveUrl) : null;

  // A YouTube church never sends video to FaithForm, so its "live" comes from
  // the schedule: from five minutes before a public service until three hours
  // after it starts.
  const startsAtMs = live.startsAt ? Date.parse(live.startsAt) : Number.NaN;
  const youtubeWindow =
    youtube !== null &&
    live.status !== "ended" &&
    Number.isFinite(startsAtMs) &&
    startsAtMs <= Date.now() + 5 * 60_000 &&
    startsAtMs > Date.now() - 3 * 60 * 60_000;
  const isLiveNow = youtube ? youtubeWindow || live.status === "live" : live.status === "live";

  if (!input.recordingId && isLiveNow) {
    mode = "live";
    playback = youtube
      ? { kind: "live", source: "youtube", embedUrl: youtube }
      : { kind: "live", source: "hls", url: live.playbackUrl };
    if (live.streamEventId) {
      subject = {
        kind: "service",
        id: live.streamEventId,
        streamEventId: live.streamEventId,
        recordingId: null,
      };
    }
    header = {
      title: live.eventTitle ?? "Live service",
      speaker: live.speaker,
      date: live.startsAt,
    };
  } else {
    const targetId =
      input.recordingId ?? (await listWebRecordings(church.slug, 1))[0]?.id ?? null;
    const found = targetId ? await getWebRecording(church.slug, targetId, admin) : null;
    if (input.recordingId && !found) return null;
    if (found) {
      recordingId = found.recording.id;
      const { data: rec } = await admin
        .from("stream_recordings")
        .select("stream_event_id")
        .eq("id", found.recording.id)
        .maybeSingle();
      const eventId = (rec?.stream_event_id as string | null) ?? null;
      subject = eventId
        ? { kind: "service", id: eventId, streamEventId: eventId, recordingId: found.recording.id }
        : {
            kind: "recording",
            id: found.recording.id,
            streamEventId: null,
            recordingId: found.recording.id,
          };
      if (found.playback) {
        playback = {
          kind: "replay",
          source: found.playback.kind,
          url: found.playback.url,
          posterUrl: found.recording.posterUrl,
        };
      }
      header = {
        title: found.recording.title,
        speaker: found.recording.speakers.join(", ") || null,
        date: found.recording.recordedAt,
      };
    }
  }

  // ---- The sermon behind it (published sermons only) ------------------------
  let sermon: WatchSermonHeader | null = header
    ? { ...header, passages: [], outline: null, sermonId: null }
    : null;
  if (sermon && subject) {
    try {
      const relationship = await resolvePublishedContentRelationshipState(
        member?.userId ?? null,
        church.slug,
      );
      const linked =
        mode === "live" && subject.streamEventId
          ? await getLinkedPresentation(church.slug, relationship, "live", subject.streamEventId)
          : recordingId
            ? await getLinkedPresentation(church.slug, relationship, "recording", recordingId)
            : null;
      if (linked) {
        const detail = await getSermonDetail({
          userId: member?.userId ?? null,
          churchSlug: church.slug,
          sermonId: linked.sermonId,
        });
        if (detail) {
          sermon = {
            ...sermon,
            sermonId: linked.sermonId,
            passages: detail.scriptureRefs ?? [],
            outline: settings.notesTemplateEnabled ? (detail.outline ?? null) : null,
          };
        }
      }
    } catch {
      // A sermon that can't be read leaves the header without passages; the
      // service still plays and notes still save.
    }
  }

  // ---- Giving ---------------------------------------------------------------
  let giving: WatchGiving = { kind: "none" };
  if (givingEnabled && church.stripeChargesEnabled && church.stripeAccountId) {
    giving = {
      kind: "faithform",
      slug: church.slug,
      churchName: church.churchName,
      stripeAccountId: church.stripeAccountId,
      logoUrl: church.logoUrl,
      primaryColor: church.givingPrimaryColor,
      accentColor: church.givingAccentColor,
      funds: await getGivableFundsForChurch(church.churchId),
    };
  } else if (settings.externalGivingUrl) {
    giving = { kind: "external", url: settings.externalGivingUrl };
  }

  const website = (churchRow.data?.website as string | null) ?? null;

  let remindedServiceIds: string[] = [];
  if (member && schedule.length > 0) {
    const { data: reminders } = await admin
      .from("watch_reminders")
      .select("stream_event_id")
      .eq("user_id", member.userId)
      .in("stream_event_id", schedule.map((service) => service.id));
    remindedServiceIds = (reminders ?? []).map((row) => row.stream_event_id as string);
  }

  return {
    church: {
      id: church.churchId,
      slug: church.slug,
      name: church.churchName,
      timeZone,
      logoUrl: church.logoUrl,
      primaryColor: church.givingPrimaryColor,
      accentColor: church.givingAccentColor,
      websiteUrl: website,
    },
    settings: {
      defaultTab: settings.defaultTab,
      notesTemplateEnabled: settings.notesTemplateEnabled,
      streamSource: settings.streamSource,
    },
    mode,
    subject,
    sermon,
    playback,
    schedule,
    giving,
    member,
    remindedServiceIds,
    recordingId,
    links: {
      pastMessagesHref: `${input.basePath}/messages`,
      newHereHref: input.websiteHref ? `${input.websiteHref.replace(/\/$/, "")}/visit` : null,
      websiteHref: input.websiteHref ?? (website?.startsWith("https://") ? website : null),
    },
    basePath: input.basePath,
    embed: input.embed ?? null,
    oauthProviders: enabledOAuthProviders(),
    turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null,
  };
}
