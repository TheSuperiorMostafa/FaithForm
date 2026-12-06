/**
 * The sections of Help. Each one has a stable id and its own page,
 * `/dashboard/support/<id>`, so a feature can send people straight to the
 * answers about it ("Get help" on Live opens the Live streaming page, not the
 * top of Help).
 *
 * Pure data, no icons or React: safe to import from server and client code.
 */

export const HELP_PAGE_PATH = "/dashboard/support";

export const HELP_TOPICS = [
  { id: "getting-started", label: "Getting started" },
  { id: "people", label: "People & members" },
  { id: "events", label: "Events & calendar" },
  { id: "communications", label: "Communications" },
  { id: "attendance", label: "Attendance & check-in" },
  { id: "volunteers-groups", label: "Volunteers & groups" },
  { id: "church-website", label: "Church website" },
  { id: "church-app", label: "Church app" },
  { id: "live-streaming", label: "Live streaming" },
  { id: "online-giving", label: "Online giving" },
  { id: "services-sermons", label: "Services & sermons" },
  { id: "phone-assistant", label: "Phone assistant" },
  { id: "account-settings", label: "Account & settings" },
] as const;

export type HelpTopic = (typeof HELP_TOPICS)[number]["id"];

const TOPIC_IDS = new Set<string>(HELP_TOPICS.map((topic) => topic.id));

export function isHelpTopic(value: unknown): value is HelpTopic {
  return typeof value === "string" && TOPIC_IDS.has(value);
}

export function helpTopicLabel(topic: HelpTopic): string {
  return HELP_TOPICS.find((entry) => entry.id === topic)?.label ?? "Help";
}

/**
 * The page for one Help section, e.g.
 * `helpHref("live-streaming")` → `/dashboard/support/live-streaming`.
 *
 * `from` is the dashboard page the person was on, passed along so a message
 * they send from Help says where they were (see `sanitizeFromPath`).
 */
export function helpHref(topic: HelpTopic, options: { from?: string } = {}): string {
  const path = `${HELP_PAGE_PATH}/${topic}`;
  return options.from ? `${path}?${new URLSearchParams({ from: options.from }).toString()}` : path;
}

/**
 * The message form on the main Help page, keeping where the person was so
 * their message says so.
 */
export function helpMessageHref(from?: string | null): string {
  return from
    ? `${HELP_PAGE_PATH}?${new URLSearchParams({ from }).toString()}#message`
    : `${HELP_PAGE_PATH}#message`;
}

/**
 * Which Help section belongs to a dashboard page, so the Help button in the
 * top bar opens the answers for the page the person is on: Help on Live
 * streaming goes to Live streaming. Longest prefix wins; Home and anything
 * unlisted fall back to the top of Help.
 */
const PATH_TOPICS: [prefix: string, topic: HelpTopic][] = [
  ["/dashboard/church-setup", "getting-started"],
  ["/dashboard/people", "people"],
  ["/dashboard/announcements", "events"],
  ["/dashboard/groups/messages", "communications"],
  ["/dashboard/website/inbox", "communications"],
  ["/dashboard/attendance", "attendance"],
  ["/dashboard/checkin", "attendance"],
  ["/dashboard/groups", "volunteers-groups"],
  ["/dashboard/website", "church-website"],
  ["/dashboard/app", "church-app"],
  ["/dashboard/live-streaming", "live-streaming"],
  ["/dashboard/clips", "live-streaming"],
  ["/dashboard/giving", "online-giving"],
  ["/dashboard/plans", "services-sermons"],
  ["/dashboard/sermon-builder", "services-sermons"],
  ["/dashboard/lesson-builder", "services-sermons"],
  ["/dashboard/transcripts", "services-sermons"],
  ["/dashboard/library", "services-sermons"],
  ["/dashboard/media", "services-sermons"],
  ["/dashboard/voice-assistant", "phone-assistant"],
  ["/dashboard/call-log", "phone-assistant"],
  ["/dashboard/settings", "account-settings"],
];

export function helpTopicForPath(pathname: string): HelpTopic | null {
  let best: [string, HelpTopic] | null = null;
  for (const entry of PATH_TOPICS) {
    const [prefix] = entry;
    if ((pathname === prefix || pathname.startsWith(`${prefix}/`)) && (!best || prefix.length > best[0].length)) {
      best = entry;
    }
  }
  return best ? best[1] : null;
}

/** The top bar's Help link for the page someone is on. */
export function helpHrefForPath(pathname: string): string {
  const topic = helpTopicForPath(pathname);
  return topic ? helpHref(topic, { from: pathname }) : HELP_PAGE_PATH;
}
