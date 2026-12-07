import {
  Baby as BabyIcon,
  BookOpen,
  Captions,
  ListOrdered,
  Contact,
  FolderOpen,
  Globe,
  Heart,
  Landmark,
  HeartHandshake,
  Megaphone,
  Phone,
  RadioTower,
  Smartphone,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

/**
 * The single source of truth for gateable product areas.
 *
 * Two independent switches decide whether someone sees a feature:
 *   1. Account level: a platform admin turns the feature on/off for a church
 *                       (`church_features`). Off means nobody in that church
 *                       sees it, admins included.
 *   2. User level:    a church admin grants individual members access
 *                       (`church_users.feature_permissions`). Church admins
 *                       implicitly hold every grant.
 *
 * Effective access = account enabled AND (church admin OR explicit grant).
 */
export const FEATURE_KEYS = [
  "attendance",
  "attendance_follow_up",
  "people",
  "checkin",
  "announcements",
  "sermon_builder",
  "live_stream",
  "sermon_media",
  "voice_assistant",
  "giving",
  "finance",
  "library",
  "website",
  "member_app",
  "groups",
  "service_plans",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export type FeatureDefinition = {
  key: FeatureKey;
  label: string;
  description: string;
  /** Primary destination for this feature. */
  href: string;
  icon: LucideIcon;
  /**
   * Every dashboard route prefix the feature owns. Used by route guards and by
   * nav filtering, so nested pages (e.g. /dashboard/giving/donors) are covered
   * without listing them one by one.
   */
  routes: string[];
  /**
   * What visitors lose when this is switched off, for the features that reach
   * past the dashboard. Rendered on the toggle so a platform admin is told the
   * consequence before flipping it rather than discovering it from a church.
   *
   * Absent means the feature is staff-facing only and switching it off is
   * invisible to the public.
   */
  publicImpact?: string;
  /**
   * The email this feature sends for a church, in the words a platform admin
   * reads beside its Emails switch. That switch silences only these messages
   * and leaves the feature itself running (`church_features.emails_enabled`).
   *
   * Absent means the feature sends no email of its own, so it gets no switch.
   * Sign-in links are deliberately never listed: a donor must always be able to
   * reach and manage their own gifts.
   */
  emails?: string;
  /**
   * Whether a church with no saved switch has this feature. Almost everything
   * ships on; a feature with a running cost per use (transcription) ships off
   * until a platform admin turns it on for that church.
   */
  defaultEnabled?: boolean;
};

export const FEATURES: FeatureDefinition[] = [
  {
    key: "attendance",
    label: "Attendance",
    description:
      "Who came: the weekly sheet, service rosters, and check-ins from the app, QR codes and the kiosk.",
    href: "/dashboard/attendance",
    icon: Users,
    routes: ["/dashboard/attendance"],
  },
  {
    key: "attendance_follow_up",
    label: "Follow-up",
    description:
      "Pastor-only. Pick which absentees get a check-in text after a service, and read prayer requests from the watch page.",
    href: "/dashboard/attendance/follow-up",
    icon: HeartHandshake,
    routes: ["/dashboard/attendance/follow-up"],
  },
  {
    key: "people",
    label: "People",
    description: "Member directory and contact records.",
    href: "/dashboard/people",
    icon: Contact,
    routes: ["/dashboard/people"],
  },
  {
    key: "groups",
    label: "Groups",
    description:
      "Small groups, classes and teams: members, join requests, gatherings and attendance, group messaging, and moderation.",
    href: "/dashboard/groups",
    icon: UsersRound,
    routes: ["/dashboard/groups"],
    publicImpact:
      "Hides Groups and group messages in the member app. Nothing is deleted: groups, members and conversations come back when Groups is turned on again.",
  },
  {
    key: "checkin",
    label: "Kids Check-In",
    description:
      "Rooms, children's check-in and the checkout console, under Attendance. Everyone checked in counts toward attendance.",
    href: "/dashboard/checkin",
    icon: BabyIcon,
    routes: ["/dashboard/checkin"],
    publicImpact:
      "Parents lose pre-check-in and their pickup code in the member app. Anyone already checked in can still be checked out at the desk.",
  },
  {
    key: "announcements",
    label: "Events",
    description:
      "Calendar queue, Facebook publishing, and the weekly email draft.",
    href: "/dashboard/announcements",
    icon: Megaphone,
    routes: ["/dashboard/announcements"],
    emails: "The weekly announcement email",
  },
  {
    key: "service_plans",
    label: "Service Plans",
    description:
      "The order of service for each date: items with running times, who leads them, notes for each team, a song library, printing, and read-only links for teams.",
    href: "/dashboard/plans",
    icon: ListOrdered,
    routes: ["/dashboard/plans"],
    emails: "Service plan links shared with teams",
    // Ships off: on for the dev environment and one founding church first.
    defaultEnabled: false,
  },
  {
    key: "sermon_builder",
    label: "Sermon Builder",
    description:
      "AI sermon outlines, series planning, slides, and exports. Publishing notes or slides to the FaithForm app also requires Member App.",
    href: "/dashboard/sermon-builder",
    icon: BookOpen,
    routes: ["/dashboard/sermon-builder"],
  },
  {
    key: "live_stream",
    label: "Live Stream",
    description: "Broadcast production, relay destinations, and recordings.",
    href: "/dashboard/live-streaming",
    icon: RadioTower,
    routes: ["/dashboard/live-streaming"],
  },
  {
    key: "sermon_media",
    label: "Transcripts & Clips",
    description:
      "Sermon transcripts, short clips for Facebook and lessons made from a service or an uploaded video. Uses Live Stream recordings, so Live Stream must be on too.",
    href: "/dashboard/live-streaming/recordings/clips",
    icon: Captions,
    // Lives inside Live > Recordings: the Clips view is its own route (the
    // longest match wins over Live Stream). A recording's transcript page is
    // gated by its own layout and page checks. The old /dashboard/transcripts
    // and /dashboard/clips addresses only redirect, so they are kept here to be
    // turned away under the same switch.
    routes: ["/dashboard/live-streaming/recordings/clips", "/dashboard/transcripts", "/dashboard/clips"],
    defaultEnabled: false,
  },
  {
    key: "voice_assistant",
    label: "Voice Assistant",
    description:
      "AI phone answering. The church sees the call log and transcripts; the assistant's own settings are platform-admin only.",
    href: "/dashboard/call-log",
    icon: Phone,
    routes: ["/dashboard/call-log", "/dashboard/voice-assistant"],
  },
  {
    key: "giving",
    label: "Giving",
    description: "Online giving, donors, recurring gifts, and statements.",
    href: "/dashboard/giving",
    icon: Heart,
    routes: ["/dashboard/giving"],
    publicImpact:
      "Takes the public giving page offline and stops new gifts. Existing recurring gifts keep running: donors can still pause or cancel them, but not restart or raise one.",
    emails: "Donation receipts and failed-payment notices",
  },
  {
    key: "finance",
    label: "Finance",
    description:
      "The church's books: expenses, bills, budgets, fund balances, reports, and the monthly board packet. Donor names stay in Giving.",
    href: "/dashboard/finance",
    icon: Landmark,
    routes: ["/dashboard/finance"],
    emails: "Bill reminders and the monthly board packet",
    // Ships off: on for the dev environment and one pilot church first.
    defaultEnabled: false,
  },
  {
    key: "library",
    label: "Reports",
    description: "Monthly attendance reports to download.",
    href: "/dashboard/library",
    icon: FolderOpen,
    routes: ["/dashboard/library", "/dashboard/media"],
  },
  {
    key: "website",
    label: "Website",
    description:
      "Public church website: page content, design, sermon feed, and visitor messages.",
    href: "/dashboard/website",
    icon: Globe,
    routes: ["/dashboard/website"],
    publicImpact:
      "Takes the church's public site offline on every connected domain, and stops the Visit form accepting messages.",
    emails: "Contact form notices to your church",
  },
  {
    key: "member_app",
    label: "Member App",
    description:
      "Your church's presence in the FaithForm app for your people: invitation links, optional search listing, join requests, and publishing notes, slides, and media.",
    href: "/dashboard/app",
    icon: Smartphone,
    routes: ["/dashboard/app"],
    publicImpact:
      "Hides invitation links and search listing, and stops new people from joining or adding the church. People already connected keep the app and its content. Staff lose Publish to app controls until Member App is on again.",
  },
];

const FEATURES_BY_KEY = new Map<FeatureKey, FeatureDefinition>(
  FEATURES.map((feature) => [feature.key, feature]),
);

export function getFeature(key: FeatureKey): FeatureDefinition {
  const feature = FEATURES_BY_KEY.get(key);
  if (!feature) throw new Error(`Unknown feature key: ${key}`);
  return feature;
}

/** What a church with no saved switch gets for this feature. */
export function featureDefaultEnabled(key: FeatureKey): boolean {
  return FEATURES_BY_KEY.get(key)?.defaultEnabled ?? true;
}

export function isFeatureKey(value: unknown): value is FeatureKey {
  return (
    typeof value === "string" &&
    (FEATURE_KEYS as readonly string[]).includes(value)
  );
}

/** Keeps only recognised keys: stale grants in the DB are ignored, not trusted. */
export function parseFeatureKeys(values: unknown): FeatureKey[] {
  if (!Array.isArray(values)) return [];
  return values.filter(isFeatureKey);
}

/**
 * Which feature owns a dashboard path, if any. Routes not owned by a feature
 * (home, settings, church profile, support) are always reachable.
 *
 * The longest matching route wins, so a feature nested under another one keeps
 * its own permission: `/dashboard/attendance/follow-up` belongs to Follow-up
 * even though Attendance owns the `/dashboard/attendance` prefix.
 */
export function featureKeyForPath(pathname: string): FeatureKey | null {
  let match: { key: FeatureKey; length: number } | null = null;

  for (const feature of FEATURES) {
    for (const route of feature.routes) {
      if (pathname !== route && !pathname.startsWith(`${route}/`)) continue;
      if (!match || route.length > match.length) {
        match = { key: feature.key, length: route.length };
      }
    }
  }

  return match?.key ?? null;
}
