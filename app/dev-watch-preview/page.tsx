import { notFound } from "next/navigation";

import { WatchPage } from "@/components/watch/server/render-watch";
import type { WatchPageData } from "@/lib/watch/types";

import "@/components/watch/watch.css";
import "@/app/give/[slug]/give-branding.css";

export const dynamic = "force-dynamic";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Local preview of the watch page (video, Pray, Give, Schedule, Notes) with no
 * sign-in or database. `?mode=live` shows the live layout (no stream is
 * playing), `?tab=pray|give|schedule|notes` picks the opening tab and
 * `?embed=app` shows it as the app's web view does. Sending a prayer or
 * setting a reminder here calls the real APIs and fails, which is expected.
 */
export default async function DevWatchPreview({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; tab?: string; embed?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const query = await searchParams;
  const live = query.mode === "live";
  const now = Date.now();

  const data: WatchPageData = {
    church: {
      id: "00000000-0000-4000-8000-000000000001",
      slug: "dev-preview-church",
      name: "Grace Community Church",
      timeZone: "America/New_York",
      logoUrl: null,
      primaryColor: "#1f4e5f",
      accentColor: "#c58b2a",
      websiteUrl: null,
    },
    settings: { defaultTab: "auto", notesTemplateEnabled: true, streamSource: "faithform" },
    mode: live ? "live" : "replay",
    subject: { kind: "recording", id: "00000000-0000-4000-8000-000000000002", streamEventId: null, recordingId: "00000000-0000-4000-8000-000000000002" },
    sermon: {
      title: "Hope that holds",
      speaker: "Pastor Dana Reyes",
      date: new Date(now - 2 * DAY).toISOString(),
      passages: ["Romans 5:1-5", "Hebrews 6:19"],
      outline: {
        intro: "Hope is not wishful thinking; it is confidence anchored in what God has already done.",
        points: [
          { title: "Hope begins with peace", summary: "Justified by faith, we have peace with God.", scripture: "Romans 5:1" },
          { title: "Hope grows through hardship", summary: "Suffering produces endurance, character and hope.", scripture: "Romans 5:3-4" },
          { title: "Hope is an anchor", summary: "Firm and secure, it holds when everything else moves.", scripture: "Hebrews 6:19" },
        ],
        application: "Name one place this week where you need an anchor, and pray about it daily.",
        closing: null,
      },
      sermonId: null,
    },
    playback: live
      ? { kind: "live", source: "hls", url: null }
      : { kind: "replay", source: "progressive", url: "/marketing/faithform-film-v1-720p.mp4", posterUrl: null },
    schedule: [
      { id: "00000000-0000-4000-8000-000000000011", title: "Sunday Worship", startsAt: new Date(now + 2 * DAY).toISOString(), speaker: "Pastor Dana Reyes", description: null },
      { id: "00000000-0000-4000-8000-000000000012", title: "Wednesday Prayer Night", startsAt: new Date(now + 5 * DAY).toISOString(), speaker: null, description: null },
      { id: "00000000-0000-4000-8000-000000000013", title: "Sunday Worship", startsAt: new Date(now + 9 * DAY).toISOString(), speaker: "Pastor Sam Okafor", description: null },
    ],
    giving: { kind: "external", url: "https://example.org/give" },
    member: null,
    remindedServiceIds: [],
    recordingId: live ? null : "00000000-0000-4000-8000-000000000002",
    links: { pastMessagesHref: "/dev-watch-preview", newHereHref: null, websiteHref: null },
    basePath: "/dev-watch-preview",
    embed: query.embed === "app" ? "app" : null,
    oauthProviders: ["google", "apple"],
    turnstileSiteKey: null,
  };

  return <WatchPage data={data} tab={query.tab} />;
}
