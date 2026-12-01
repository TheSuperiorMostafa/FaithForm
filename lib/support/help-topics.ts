/**
 * The sections of the Help page. Each one has a stable id so a feature can
 * send people straight to the answers about it ("Get help" on Live goes to
 * the Live streaming section, not the top of Help).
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
 * A link to one section of the Help page, e.g.
 * `helpHref("live-streaming")` → `/dashboard/support?topic=live-streaming#live-streaming`.
 *
 * `from` is the dashboard page the person was on, passed along so a message
 * they send from Help says where they were (see `sanitizeFromPath`).
 */
export function helpHref(topic: HelpTopic, options: { from?: string } = {}): string {
  const params = new URLSearchParams({ topic });
  if (options.from) params.set("from", options.from);
  return `${HELP_PAGE_PATH}?${params.toString()}#${topic}`;
}
