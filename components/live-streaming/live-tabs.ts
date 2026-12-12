import type { SectionLinkTab } from "@/components/dashboard/section-link-tabs";

export const LIVE_PAGE_TITLE = "Live";
/** How many past services the Upcoming tab's Recent list shows before "View all". */
export const RECENT_SERVICES_LIMIT = 5;

export const LIVE_PAGE_DESCRIPTION =
  "Stream your service, then share the recording in the FaithForm app.";

/**
 * Four tabs, in the order a church meets them. The old "Library" tab is part
 * of Recordings now (its series shelves are the "Series" filter), and the
 * schedule has its own "Upcoming" tab instead of sitting under Go live.
 */
export const LIVE_TABS: SectionLinkTab[] = [
  { label: "Go live", href: "/dashboard/live-streaming", match: "exact" },
  { label: "Recordings", href: "/dashboard/live-streaming/recordings", match: "prefix" },
  { label: "Upcoming", href: "/dashboard/live-streaming/upcoming", match: "prefix" },
  { label: "Setup", href: "/dashboard/live-streaming/setup", match: "prefix" },
];

/**
 * Setup has two halves: getting the video to FaithForm (Live Feed Setup) and
 * what people see when they watch (Watch Page Setup). The layout under
 * /setup draws these, so both loading skeletons sit under real tab labels.
 */
export const SETUP_WATCH_PAGE_HREF = "/dashboard/live-streaming/setup/watch-page";

export const SETUP_TABS: SectionLinkTab[] = [
  { label: "Live Feed Setup", href: "/dashboard/live-streaming/setup", match: "exact" },
  { label: "Watch Page Setup", href: SETUP_WATCH_PAGE_HREF, match: "prefix" },
];

/** Static words, shared with the Live Feed Setup page and its loading skeleton. */
export const LIVE_FEED_ADVANCED_DESCRIPTION =
  "Optional remote OBS control, encoder settings, and how your last service reached YouTube and Facebook";

/**
 * Watch Page Setup words, kept here rather than in the client cards so the
 * server page and its loading skeleton can read them as plain strings.
 */
export const WATCH_LINKS_TITLE = "Watch page and embed code";
export const WATCH_LINKS_DESCRIPTION = "Share your watch page, or put the player on your church website.";
export const WATCH_SETUP_ADMIN_ONLY_NOTE =
  "Only church admins can change the watch page. You can still share its links below.";
