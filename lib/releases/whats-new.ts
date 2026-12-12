import type { FeatureKey } from "@/lib/features/catalog";

/**
 * The "What's new" pop-up's content, newest release first.
 *
 * Adding a release means adding one entry at the top of `RELEASES`. Nothing
 * else changes: the dashboard shows each staff member the newest recent release
 * that still has items they haven't seen, filtered to the features they can
 * open. How to write entries: `.agents/skills/faithform-whats-new/SKILL.md`.
 *
 * Ids are stored against each person once they dismiss the pop-up
 * (`whats_new_reads`), so never rename or reuse an item id after it ships.
 */

export type WhatsNewLink = {
  href: string;
  /** Verb first, names the result: "Build a lesson", not "Click here". */
  label: string;
  /** Only offer this link to people who can open this feature. */
  feature?: FeatureKey;
};

export type WhatsNewItem = {
  /** `<release id>/<short-slug>`. Permanent once shipped. */
  id: string;
  /** A few words, benefit first. */
  title: string;
  /** One or two plain sentences: what it does for the church. */
  body: string;
  /**
   * The feature switch this item depends on. With a list, the item shows when
   * any one of them is on. Leave it out for something every church has.
   */
  feature?: FeatureKey | readonly FeatureKey[];
  /** Where to try it. The first link the person can open is shown. */
  links?: readonly WhatsNewLink[];
};

export type WhatsNewRelease = {
  /** `update-<n>`. Permanent once shipped. */
  id: string;
  /** Shown as the headline. A trailing number is set large: "Update 14". */
  title: string;
  /** Release day, YYYY-MM-DD. Releases older than the recent window never show. */
  date: string;
  items: readonly WhatsNewItem[];
};

/** How long after its date a release can still pop up, e.g. for a feature turned on later. */
export const WHATS_NEW_RECENT_DAYS = 60;

export const RELEASES: readonly WhatsNewRelease[] = [
  {
    id: "update-17",
    title: "Update 17",
    date: "2026-12-06",
    items: [
      {
        id: "update-17/people-ask-a-question",
        title: "Search People the way you’d say it",
        body:
          "Type “birthdays in June”, “phone starts with 502” or “members who haven't come since September” in the People search and press Search. You see the list and exactly what was searched, and can change it.",
        feature: "people",
        links: [{ href: "/dashboard/people", label: "Search your people" }],
      },
      {
        id: "update-17/people-anniversaries",
        title: "Keep wedding anniversaries in People",
        body:
          "Add a wedding anniversary next to each person's birthday, or bring them in from your spreadsheet. Ask for “anniversaries in June” to see who to celebrate.",
        feature: "people",
        links: [{ href: "/dashboard/people", label: "Add an anniversary" }],
      },
      {
        id: "update-17/events-calendar-layers",
        title: "See your whole month on one calendar",
        body:
          "The Events calendar can now show group meetings, service times, birthdays and anniversaries beside your events, each in its own colour. Turn each one on or off; FaithForm remembers your choice.",
        feature: "announcements",
        links: [{ href: "/dashboard/announcements", label: "Open the calendar" }],
      },
      {
        id: "update-17/live-watch-page",
        title: "Pray, give and take notes during the service",
        body:
          "Your watch page now has Pray, Give, Schedule and Notes beside the video. People keep notes for each sermon in their account, and prayer requests come to your email and to People.",
        feature: "live_stream",
        links: [{ href: "/dashboard/live-streaming/setup/watch-page", label: "Set up your watch page" }],
      },
    ],
  },
  {
    id: "update-16",
    title: "Update 16",
    date: "2026-12-01",
    items: [
      {
        id: "update-16/import-people-spreadsheet",
        title: "Bring in your member spreadsheet",
        body:
          "Upload the Excel or CSV list you already keep. Names, emails, phones, addresses, birthdays, families and notes come across, and no one is added twice.",
        feature: "people",
        links: [{ href: "/dashboard/people?import=1", label: "Import your spreadsheet" }],
      },
      {
        id: "update-16/help-center",
        title: "Find answers faster in Help",
        body:
          "Search any question or open a topic like Live streaming or Online giving. Help links on each page now open the right answers, with text, call, email and message just below.",
        links: [{ href: "/dashboard/support", label: "Open Help" }],
      },
    ],
  },
  {
    id: "update-15",
    title: "Update 15",
    date: "2026-11-25",
    items: [
      {
        id: "update-15/fund-banks",
        title: "Send each fund to its own bank",
        body:
          "Missions, building or any fund can now pay into its own bank account, and you can see where each fund's money goes. Bank details are entered only with Stripe, never in FaithForm.",
        feature: "giving",
        links: [{ href: "/dashboard/giving/funds", label: "Choose a bank for each fund" }],
      },
      {
        id: "update-15/online-and-cash-giving",
        title: "See online and cash giving apart",
        body:
          "Filter gifts by online, cash, check or other. Each donor's page shows their online and cash-or-check totals, for all time and this year.",
        feature: "giving",
        links: [{ href: "/dashboard/giving/gifts", label: "Filter your gifts" }],
      },
      {
        id: "update-15/chords-above-words",
        title: "Chords right above the words",
        body:
          "Chord charts now line each chord up over its word in the editor, the printed PDF and shared plans. Anyone you share a plan with gets every song's chart, lyrics and files.",
        feature: "service_plans",
        links: [{ href: "/dashboard/plans/songs", label: "Open your songs" }],
      },
      {
        id: "update-15/song-catalog-and-availability",
        title: "Add songs and schedule teams faster",
        body:
          "Search a shared song list by title or CCLI number when you add a song, then bring in its chart. When you schedule your team, you can see who's available.",
        feature: "service_plans",
        links: [{ href: "/dashboard/plans/songs", label: "Add a song" }],
      },
      {
        id: "update-15/group-availability",
        title: "See who's available in each group",
        body: "Each group's member list shows who's available, so you know who to ask before you reach out.",
        feature: "groups",
        links: [{ href: "/dashboard/groups", label: "Open Groups" }],
      },
      {
        id: "update-15/lesson-questions-in-pdf",
        title: "Discussion questions in every printed lesson",
        body: "Printed lessons now end with the numbered discussion questions, ready to hand to your class or small group.",
        feature: "sermon_builder",
        links: [{ href: "/dashboard/lesson-builder", label: "Build a lesson" }],
      },
    ],
  },
  {
    id: "update-14",
    title: "Update 14",
    date: "2026-11-24",
    items: [
      {
        id: "update-14/lessons-from-sermons",
        title: "Lessons from your pastor's sermon",
        body:
          "Build a Sunday School or Bible Study lesson straight from the sermon, with a deep dive, discussion questions and the main points. It only uses what your pastor preached, so pastors, teachers and small groups can trust it.",
        feature: "sermon_builder",
        links: [{ href: "/dashboard/lesson-builder", label: "Build a lesson" }],
      },
      {
        id: "update-14/website-message-alerts",
        title: "Know the moment someone reaches out",
        body:
          "Get an email or a text when someone fills out a connection card on your church website. Choose how you hear about it in Notifications.",
        feature: "website",
        links: [{ href: "/dashboard/settings?tab=notifications", label: "Turn on alerts" }],
      },
      {
        id: "update-14/people-addresses-membership",
        title: "More about each person",
        body:
          "People now hold a home address and membership, so your member list keeps more of what you know about everyone.",
        feature: "people",
        links: [{ href: "/dashboard/people", label: "Open People" }],
      },
      {
        id: "update-14/google-maps-addresses",
        title: "Addresses that are easy to find",
        body:
          "Start typing an address for an event or a person and pick the right one from Google Maps.",
        feature: ["announcements", "people"],
        links: [
          { href: "/dashboard/announcements", label: "Add an event", feature: "announcements" },
          { href: "/dashboard/people", label: "Open People", feature: "people" },
        ],
      },
    ],
  },
];
