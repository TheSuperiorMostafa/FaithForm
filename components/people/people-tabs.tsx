import {
  SectionLinkTabs,
  type SectionLinkTab,
} from "@/components/dashboard/section-link-tabs";

/**
 * People and Families are two views of the same roster. The route keeps its
 * old `/households` address so saved links still work; the words on screen
 * say "Families", which is what a church calls them.
 */
export const PEOPLE_TABS: SectionLinkTab[] = [
  { label: "People", href: "/dashboard/people", match: "exact" },
  { label: "Families", href: "/dashboard/people/households" },
];

/** Prayer requests are pastoral: only for `canReadPrayerRequests` (lib/watch/prayer.ts). */
export const PRAYER_TAB: SectionLinkTab = { label: "Prayer", href: "/dashboard/people/prayer" };

/** Page descriptions, shared with the loading skeletons so they match exactly. */
export const PEOPLE_DESCRIPTION =
  "Everyone in your church. Tap a name to see their details or get in touch.";
export const FAMILIES_DESCRIPTION =
  "Put people who live together in a family, so children can be checked in and picked up safely.";
export const PRAYER_TITLE = "Prayer requests";
export const PRAYER_DESCRIPTION = "Sent from your watch page. Only pastors and admins can see these.";
/** The Open / All choice on Prayer, shared with its loading skeleton. */
export const PRAYER_FILTERS = [
  { value: "open", label: "Open" },
  { value: "all", label: "All" },
] as const;

export function PeopleTabs({ showPrayer = false }: { showPrayer?: boolean }) {
  return (
    <SectionLinkTabs
      tabs={showPrayer ? [...PEOPLE_TABS, PRAYER_TAB] : PEOPLE_TABS}
      label={showPrayer ? "People, families and prayer" : "People and families"}
      data-coach="people-tabs"
    />
  );
}
