import type { FeatureKey } from "@/lib/features/catalog";
import { HELP_TOPICS, type HelpTopic } from "@/lib/support/help-topics";

/**
 * The questions churches ask most, grouped by Help section and answered in a
 * sentence or two, usually with a link to the page that does it. An answer
 * tied to a feature only shows when this person can open that feature, so
 * nobody is sent somewhere they can't go.
 */
export type HelpArticle = {
  id: string;
  topic: HelpTopic;
  question: string;
  answer: string;
  /** The page that does it. Absent when the answer is "message us". */
  href?: string;
  linkLabel?: string;
  /** Shown only to people who can open this feature. Absent: everyone. */
  feature?: FeatureKey;
};

export const HELP_ARTICLES: readonly HelpArticle[] = [
  // Getting started
  {
    id: "where-to-start",
    topic: "getting-started",
    question: "Where do I start?",
    answer:
      "Home shows a short setup list: add your service times, add your logo, invite your team and more. Each step takes you to the right page.",
    href: "/dashboard",
    linkLabel: "Go to Home",
  },
  {
    id: "invite-team",
    topic: "getting-started",
    question: "How do I invite my team?",
    answer:
      "Open Settings, then Your Team. Add each person's email and choose what they can open. They get an email with a link to sign in.",
    href: "/dashboard/settings?tab=team",
    linkLabel: "Go to Your Team",
  },
  {
    id: "church-details",
    topic: "getting-started",
    question: "How do I update our church details and service times?",
    answer:
      "Open Settings, then Church info. Service times you add there also show on your website and in your church app.",
    href: "/dashboard/settings?tab=church",
    linkLabel: "Go to Church info",
  },

  // People & members
  {
    id: "add-person",
    topic: "people",
    question: "How do I add a person?",
    answer:
      "Open People and choose Add person. Fill in what you know; you can add more details later.",
    href: "/dashboard/people",
    linkLabel: "Go to People",
    feature: "people",
  },
  {
    id: "households",
    topic: "people",
    question: "How do I keep a family together?",
    answer:
      "Open People, then Families, and put the people who live together in one family. Children can then be checked in and picked up safely.",
    href: "/dashboard/people/households",
    linkLabel: "Go to Families",
    feature: "people",
  },

  // Events & calendar
  {
    id: "announcement",
    topic: "events",
    question: "How do I post an announcement?",
    answer:
      "Open Events, write what's happening, and choose when it should appear in the app.",
    href: "/dashboard/announcements",
    linkLabel: "Go to Events",
    feature: "announcements",
  },
  {
    id: "connect-calendar",
    topic: "events",
    question: "Can I bring in our Google or iCloud calendar?",
    answer:
      "Yes. A church admin can open Settings, then Connected accounts, and connect your calendar so its events come into FaithForm.",
    href: "/dashboard/settings?tab=accounts",
    linkLabel: "Go to Connected accounts",
    feature: "announcements",
  },

  // Communications
  {
    id: "website-inbox",
    topic: "communications",
    question: "Where do messages from our website go?",
    answer:
      "When someone fills in the contact form on your website, it lands in your website Inbox. Open Website, then Inbox, to read it.",
    href: "/dashboard/website/inbox",
    linkLabel: "Go to Inbox",
    feature: "website",
  },
  {
    id: "group-messages",
    topic: "communications",
    question: "How do I message a group?",
    answer: "Open Groups, then Messages, to talk with the people in your groups.",
    href: "/dashboard/groups/messages",
    linkLabel: "Go to group messages",
    feature: "groups",
  },
  {
    id: "follow-up-texts",
    topic: "communications",
    question: "How do I change the texts and emails FaithForm sends?",
    answer:
      "A church admin can open Settings, then Messages & email, to change the welcome and follow-up messages people get.",
    href: "/dashboard/settings?tab=messages",
    linkLabel: "Go to Messages & email",
    feature: "attendance",
  },

  // Attendance & check-in
  {
    id: "count-sunday",
    topic: "attendance",
    question: "How do I count a Sunday?",
    answer:
      "Open Attendance and choose the Sunday. Count people by name, or just enter a number if that's all you have.",
    href: "/dashboard/attendance",
    linkLabel: "Go to Attendance",
    feature: "attendance",
  },
  {
    id: "follow-up",
    topic: "attendance",
    question: "How do I follow up with guests and people who missed?",
    answer:
      "Open Follow-up after a Sunday counted by name. Welcome first-time guests or text the people who missed. Nothing is sent until you choose.",
    href: "/dashboard/attendance/follow-up",
    linkLabel: "Go to Follow-up",
    feature: "attendance_follow_up",
  },
  {
    id: "check-in",
    topic: "attendance",
    question: "How do I check kids in?",
    answer: "Open Kids Check-in, find the child by name, and check them in.",
    href: "/dashboard/checkin",
    linkLabel: "Go to Kids Check-in",
    feature: "checkin",
  },

  // Volunteers & groups
  {
    id: "create-group",
    topic: "volunteers-groups",
    question: "How do I start a group?",
    answer: "Open Groups and add a group, then add the people who belong to it.",
    href: "/dashboard/groups",
    linkLabel: "Go to Groups",
    feature: "groups",
  },
  {
    id: "volunteer-sign-in",
    topic: "volunteers-groups",
    question: "How do I give a volunteer their own sign-in?",
    answer:
      "Open Settings, then Your Team, and invite them as a Volunteer. They only see what volunteers need, like attendance and check-in.",
    href: "/dashboard/settings?tab=team",
    linkLabel: "Go to Your Team",
  },

  // Church website
  {
    id: "edit-website",
    topic: "church-website",
    question: "How do I change what's on our website?",
    answer:
      "Open Website to change your banner photo, service times, pages and sermons.",
    href: "/dashboard/website",
    linkLabel: "Go to Website",
    feature: "website",
  },
  {
    id: "own-domain",
    topic: "church-website",
    question: "How do I use our own web address?",
    answer:
      "Open Website and follow the steps to connect your web address. If you'd rather not, choose Let FaithForm do it for me and our team will finish it.",
    href: "/dashboard/website/domain",
    linkLabel: "Connect your web address",
    feature: "website",
  },

  // Church app
  {
    id: "find-in-app",
    topic: "church-app",
    question: "How do people find our church in the app?",
    answer:
      "Open Church App to see your church's page in the FaithForm app, and how people find and add your church.",
    href: "/dashboard/app",
    linkLabel: "Go to Church App",
    feature: "member_app",
  },
  {
    id: "edit-app-page",
    topic: "church-app",
    question: "How do I change what our app page shows?",
    answer:
      "Open Church App to update your about section, service times, location, links and social accounts.",
    href: "/dashboard/app",
    linkLabel: "Go to Church App",
    feature: "member_app",
  },

  // Live streaming
  {
    id: "go-live",
    topic: "live-streaming",
    question: "How do I go live on Sunday?",
    answer:
      "Open Live and follow the steps on the page to start your broadcast. The page tells you when you're live.",
    href: "/dashboard/live-streaming",
    linkLabel: "Go to Live",
    feature: "live_stream",
  },
  {
    id: "recordings",
    topic: "live-streaming",
    question: "Where do our past services go?",
    answer:
      "Every broadcast is saved under Recordings, where you can review it before it's shared.",
    href: "/dashboard/live-streaming/recordings",
    linkLabel: "Go to Recordings",
    feature: "live_stream",
  },
  {
    id: "stream-trouble",
    topic: "live-streaming",
    question: "What if the stream or a recording needs attention?",
    answer:
      "Choose Try again first. If it still doesn't work, message us below with the service date and we'll look at it with you.",
    feature: "live_stream",
  },

  // Online giving
  {
    id: "giving",
    topic: "online-giving",
    question: "How do I set up online giving?",
    answer:
      "Open Giving and follow the setup steps to connect your church's bank account. Gifts go straight to your church.",
    href: "/dashboard/giving",
    linkLabel: "Go to Giving",
    feature: "giving",
  },
  {
    id: "funds",
    topic: "online-giving",
    question: "How do I add funds like Missions or Building?",
    answer:
      "A church admin can open Giving, then Funds & banks, to add funds and choose which bank each fund's gifts go to.",
    href: "/dashboard/giving/funds",
    linkLabel: "Go to Funds & banks",
    feature: "giving",
  },
  {
    id: "statements",
    topic: "online-giving",
    question: "How do I get giving statements for our donors?",
    answer:
      "Open Giving, then Year-end statements. Pick the year, then email or print each donor's yearly record.",
    href: "/dashboard/giving/statements",
    linkLabel: "Go to Year-end statements",
    feature: "giving",
  },

  // Services & sermons
  {
    id: "plan-service",
    topic: "services-sermons",
    question: "How do I plan a Sunday service?",
    answer:
      "Open Plans and choose your service, like Sunday Morning. Add the order of service, songs and who's serving.",
    href: "/dashboard/plans",
    linkLabel: "Go to Plans",
    feature: "service_plans",
  },
  {
    id: "write-sermon",
    topic: "services-sermons",
    question: "How do I write a sermon or lesson?",
    answer: "Open Sermons to start a new sermon, or Lessons for a class or small-group lesson.",
    href: "/dashboard/sermon-builder",
    linkLabel: "Go to Sermons",
    feature: "sermon_builder",
  },

  // Phone assistant
  {
    id: "phone-calls",
    topic: "phone-assistant",
    question: "What does the phone assistant do?",
    answer:
      "It answers your church's phone, and every call shows up in Phone Calls with a short summary of what the caller wanted.",
    href: "/dashboard/call-log",
    linkLabel: "Go to Phone Calls",
    feature: "voice_assistant",
  },
  {
    id: "change-assistant",
    topic: "phone-assistant",
    question: "How do I change what the phone assistant says?",
    answer:
      "FaithForm keeps its greeting, service times, staff and answers up to date for you. Message us below with what you'd like changed.",
    feature: "voice_assistant",
  },

  // Account & settings
  {
    id: "billing",
    topic: "account-settings",
    question: "Where do I find our plan and invoices?",
    answer: "Church admins can open Settings, then Billing, to see your plan and invoices.",
    href: "/dashboard/settings?tab=billing",
    linkLabel: "Go to Billing",
  },
  {
    id: "time-zone",
    topic: "account-settings",
    question: "How do I change our time zone?",
    answer:
      "Service times and reminders use your church's time zone. Message us below with the right one and we'll change it for you.",
  },
];

/** The answers this person can use: their features, or no feature needed. */
export function helpArticlesFor(allowed: readonly FeatureKey[]): HelpArticle[] {
  const set = new Set(allowed);
  return HELP_ARTICLES.filter((article) => !article.feature || set.has(article.feature));
}

export type HelpSection = {
  id: HelpTopic;
  label: string;
  articles: HelpArticle[];
};

/** Help sections in page order, leaving out any with nothing to show. */
export function helpSectionsFor(articles: readonly HelpArticle[]): HelpSection[] {
  return HELP_TOPICS.map((topic) => ({
    id: topic.id,
    label: topic.label,
    articles: articles.filter((article) => article.topic === topic.id),
  })).filter((section) => section.articles.length > 0);
}

/**
 * Client-side search across every section: each word must appear somewhere
 * in the question, the answer, or the section's name.
 */
export function searchHelpArticles(
  sections: readonly HelpSection[],
  query: string,
): { article: HelpArticle; sectionLabel: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return sections.flatMap((section) =>
    section.articles
      .filter((article) => {
        const haystack = `${article.question} ${article.answer} ${section.label}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
      .map((article) => ({ article, sectionLabel: section.label })),
  );
}
