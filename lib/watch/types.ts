/**
 * Shared shapes for the watch page (`/live/[slug]`, a church site's `/live`,
 * and the app's live web view). Client and server both import these, so this
 * file holds types and pure helpers only.
 */

/** Panel tabs, in the order they appear. A fifth (Bible) is planned. */
export const WATCH_TABS = ["pray", "give", "schedule", "notes"] as const;
export type WatchTab = (typeof WATCH_TABS)[number];

export function isWatchTab(value: unknown): value is WatchTab {
  return typeof value === "string" && (WATCH_TABS as readonly string[]).includes(value);
}

export type WatchDefaultTab = WatchTab | "auto";

export type WatchSettings = {
  prayerEmail: string | null;
  prayerRetentionDays: number;
  externalGivingUrl: string | null;
  defaultTab: WatchDefaultTab;
  notesTemplateEnabled: boolean;
  streamSource: "faithform" | "youtube";
  youtubeLiveUrl: string | null;
};

export const DEFAULT_WATCH_SETTINGS: WatchSettings = {
  prayerEmail: null,
  prayerRetentionDays: 180,
  externalGivingUrl: null,
  defaultTab: "auto",
  notesTemplateEnabled: true,
  streamSource: "faithform",
  youtubeLiveUrl: null,
};

/**
 * What a note, a prayer request or a gift is attached to. A service (stream
 * event) when there is one, so notes taken live are the same notes on the
 * replay; otherwise the recording itself.
 */
export type WatchSubject = {
  kind: "service" | "recording";
  id: string;
  streamEventId: string | null;
  recordingId: string | null;
};

export type WatchOutline = {
  intro: string | null;
  points: { title: string; summary: string; scripture: string | null }[];
  application: string | null;
  closing: string | null;
};

/** The header Notes starts with, from the service and its linked sermon. */
export type WatchSermonHeader = {
  title: string;
  speaker: string | null;
  /** ISO instant the service started (or was recorded). */
  date: string | null;
  passages: string[];
  outline: WatchOutline | null;
  sermonId: string | null;
};

export type WatchServiceItem = {
  id: string;
  title: string;
  startsAt: string;
  speaker: string | null;
  description: string | null;
};

export type WatchGiving =
  | {
      kind: "faithform";
      slug: string;
      churchName: string;
      stripeAccountId: string;
      logoUrl: string | null;
      primaryColor: string | null;
      accentColor: string | null;
      funds: unknown[];
    }
  | { kind: "external"; url: string }
  | { kind: "none" };

export type WatchMember = {
  userId: string;
  email: string | null;
  displayName: string | null;
};

export type WatchPlayback =
  | { kind: "live"; source: "hls"; url: string | null }
  | { kind: "live"; source: "youtube"; embedUrl: string }
  | { kind: "replay"; source: "hls" | "progressive"; url: string; posterUrl: string | null }
  | { kind: "none" };

export type WatchPageData = {
  church: {
    id: string;
    slug: string;
    name: string;
    timeZone: string;
    logoUrl: string | null;
    primaryColor: string | null;
    accentColor: string | null;
    websiteUrl: string | null;
  };
  settings: Pick<WatchSettings, "defaultTab" | "notesTemplateEnabled" | "streamSource">;
  /** "live" when a service is on now; "replay" otherwise. */
  mode: "live" | "replay";
  subject: WatchSubject | null;
  sermon: WatchSermonHeader | null;
  /** The live stream's current status; the client keeps polling it. */
  playback: WatchPlayback;
  schedule: WatchServiceItem[];
  giving: WatchGiving;
  member: WatchMember | null;
  /** Upcoming services this member asked to be reminded about. */
  remindedServiceIds: string[];
  /** Recording id when this page is one past message. */
  recordingId: string | null;
  /** Links in the header. */
  links: { pastMessagesHref: string; newHereHref: string | null; websiteHref: string | null };
  /** The address this page lives at, for sign-in return and share links. */
  basePath: string;
  embed: "app" | null;
  oauthProviders: ("google" | "apple")[];
  turnstileSiteKey: string | null;
};

/** Which tab opens first: Notes during a live service, Schedule otherwise. */
export function resolveInitialTab(
  requested: string | null | undefined,
  settingsDefault: WatchDefaultTab,
  mode: "live" | "replay",
): WatchTab {
  if (isWatchTab(requested)) return requested;
  if (settingsDefault !== "auto") return settingsDefault;
  return mode === "live" ? "notes" : "schedule";
}

/** Messages the watch page sends to the FaithForm app around its web view. */
export type WatchAppBridgeMessage =
  | { type: "give" }
  | { type: "close" }
  | { type: "openExternal"; url: string }
  | { type: "signIn" };

export const PRAYER_BODY_MAX = 2000;
export const NOTE_TEXT_MAX = 100_000;
