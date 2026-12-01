import type { FeatureKey } from "@/lib/features/catalog";
import { coachHref, type CoachTourId } from "@/lib/onboarding/coach-tours";
import type { HelpTopic } from "@/lib/support/help-topics";

/**
 * The Church Setup checklist a church's first admin works through.
 *
 * Pure: what the items are, what state each is in, and whether someone is
 * the church's first admin. The dashboard page, the launcher, the admin
 * practice page and the tests all decide from here.
 *
 * Seven items the church can do itself (or hand to FaithForm with "Do it for
 * me"), and three a FaithForm specialist finishes with them on the setup call.
 * Every "Done" comes from the church's real data; nothing is ticked by hand.
 */

export const SELF_SERVE_KEYS = [
  "church_info",
  "branding",
  "people",
  "groups",
  "calendar",
  "communications",
  "attendance_volunteers",
] as const;

export const SETUP_CALL_KEYS = ["website", "app", "giving"] as const;

export type SelfServeKey = (typeof SELF_SERVE_KEYS)[number];
export type SetupCallKey = (typeof SETUP_CALL_KEYS)[number];
export type ChurchSetupKey = SelfServeKey | SetupCallKey;

export type ChurchSetupItem = {
  key: ChurchSetupKey;
  kind: "self_serve" | "setup_call";
  title: string;
  description: string;
  /** Where "Show me" goes, coach param included. Null for setup-call items. */
  href: string | null;
  coach: CoachTourId | null;
  /** Hidden when the church's plan does not include this tool. */
  feature: FeatureKey | null;
  helpTopic: HelpTopic;
};

const SPECIALIST = "Complete with your FaithForm specialist";

export const CHURCH_SETUP_ITEMS: readonly ChurchSetupItem[] = [
  {
    key: "church_info",
    kind: "self_serve",
    title: "Church information",
    description: "Name, address, service times and contact details",
    href: coachHref("/dashboard/settings?tab=church", "church-info"),
    coach: "church-info",
    feature: null,
    helpTopic: "account-settings",
  },
  {
    key: "branding",
    kind: "self_serve",
    title: "Church branding",
    description: "Logo, colors and images",
    href: coachHref("/dashboard/settings?tab=church", "branding"),
    coach: "branding",
    feature: null,
    helpTopic: "getting-started",
  },
  {
    key: "people",
    kind: "self_serve",
    title: "People and members",
    description: "Import your existing church directory",
    // The tour starts on the People page and points at Import spreadsheet.
    href: coachHref("/dashboard/people", "people"),
    coach: "people",
    feature: "people",
    helpTopic: "people",
  },
  {
    key: "groups",
    kind: "self_serve",
    title: "Small groups",
    description: "Set up your groups and ministries",
    href: coachHref("/dashboard/groups", "groups"),
    coach: "groups",
    feature: "groups",
    helpTopic: "volunteers-groups",
  },
  {
    key: "calendar",
    kind: "self_serve",
    title: "Calendar and events",
    description: "Connect your Google Calendar",
    href: coachHref("/dashboard/settings?tab=accounts", "calendar"),
    coach: "calendar",
    feature: null,
    helpTopic: "events",
  },
  {
    key: "communications",
    kind: "self_serve",
    title: "Church communications",
    description: "Email, texting and social accounts",
    href: coachHref("/dashboard/settings?tab=accounts", "communications"),
    coach: "communications",
    feature: null,
    helpTopic: "communications",
  },
  {
    key: "attendance_volunteers",
    kind: "self_serve",
    title: "Attendance and volunteers",
    description: "Configure your ministry workflows",
    href: coachHref("/dashboard/attendance/setup", "attendance"),
    coach: "attendance",
    feature: "attendance",
    helpTopic: "attendance",
  },
  {
    key: "website",
    kind: "setup_call",
    title: "Church website",
    description: SPECIALIST,
    href: null,
    coach: null,
    feature: "website",
    helpTopic: "church-website",
  },
  {
    key: "app",
    kind: "setup_call",
    title: "Church app",
    description: SPECIALIST,
    href: null,
    coach: null,
    feature: "member_app",
    helpTopic: "church-app",
  },
  {
    key: "giving",
    kind: "setup_call",
    title: "Online giving",
    description: SPECIALIST,
    href: null,
    coach: null,
    feature: "giving",
    helpTopic: "online-giving",
  },
];

export function isSelfServeKey(value: unknown): value is SelfServeKey {
  return typeof value === "string" && (SELF_SERVE_KEYS as readonly string[]).includes(value);
}

export function churchSetupItem(key: ChurchSetupKey): ChurchSetupItem {
  const item = CHURCH_SETUP_ITEMS.find((entry) => entry.key === key);
  if (!item) throw new Error(`Unknown setup item: ${key}`);
  return item;
}

/**
 * What the church's data says about each item: `true` done, `false` not yet,
 * `null` could not be checked (shown as not done, never as done).
 * `progress` is optional partial credit (0..1) for the bar, so the details a
 * church already gave at invite time move it before the first item is done.
 */
export type ChurchSetupSignals = {
  done: Record<ChurchSetupKey, boolean | null>;
  progress?: Partial<Record<ChurchSetupKey, number>>;
};

export type ChurchSetupRowState = "done" | "help_requested" | "todo" | "setup_call";

export type ChurchSetupRow = ChurchSetupItem & {
  state: ChurchSetupRowState;
  /** 0..1; 1 when done. */
  progress: number;
};

export type ChurchSetupPlan = {
  rows: ChurchSetupRow[];
  doneCount: number;
  totalCount: number;
  /** Done plus partial credit, 0..1, for the progress bar. */
  progressRatio: number;
  helpRequestedCount: number;
  /** Every self-serve item is done or handed to FaithForm. */
  allHandled: boolean;
};

function clamp01(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function planChurchSetup(input: {
  signals: ChurchSetupSignals;
  helpRequested: Iterable<string>;
  /** Null when the church's tools could not be read: show every item. */
  allowedFeatures: readonly FeatureKey[] | null;
}): ChurchSetupPlan {
  const requested = new Set(input.helpRequested);
  const rows: ChurchSetupRow[] = CHURCH_SETUP_ITEMS.filter(
    (item) => !item.feature || !input.allowedFeatures || input.allowedFeatures.includes(item.feature),
  ).map((item) => {
    const done = input.signals.done[item.key] === true;
    const state: ChurchSetupRowState = done
      ? "done"
      : item.kind === "setup_call"
        ? "setup_call"
        : requested.has(item.key)
          ? "help_requested"
          : "todo";
    // Partial credit is never shown as more than "nearly done".
    const progress = done ? 1 : Math.min(0.75, clamp01(input.signals.progress?.[item.key]));
    return { ...item, state, progress };
  });

  const doneCount = rows.filter((row) => row.state === "done").length;
  const totalCount = rows.length;
  const selfServe = rows.filter((row) => row.kind === "self_serve");

  return {
    rows,
    doneCount,
    totalCount,
    progressRatio: totalCount === 0 ? 0 : rows.reduce((sum, row) => sum + row.progress, 0) / totalCount,
    helpRequestedCount: rows.filter((row) => row.state === "help_requested").length,
    allHandled: selfServe.length > 0 && selfServe.every((row) => row.state === "done" || row.state === "help_requested"),
  };
}

/** The same plan with one more item handed to FaithForm (optimistic UI, practice mode). */
export function withHelpRequested(plan: ChurchSetupPlan, key: SelfServeKey): ChurchSetupPlan {
  const helpRequested = plan.rows.filter((row) => row.state === "help_requested").map((row) => row.key);
  return replan(plan, { helpRequested: [...helpRequested, key] });
}

/** The same plan with one more item done (practice mode only). */
export function withItemDone(plan: ChurchSetupPlan, key: ChurchSetupKey): ChurchSetupPlan {
  return replan(plan, { doneKey: key });
}

function replan(plan: ChurchSetupPlan, change: { helpRequested?: string[]; doneKey?: ChurchSetupKey }): ChurchSetupPlan {
  const done = Object.fromEntries(
    CHURCH_SETUP_ITEMS.map((item) => {
      const row = plan.rows.find((entry) => entry.key === item.key);
      return [item.key, item.key === change.doneKey || row?.state === "done"];
    }),
  ) as Record<ChurchSetupKey, boolean>;
  const progress = Object.fromEntries(plan.rows.map((row) => [row.key, row.progress])) as Partial<
    Record<ChurchSetupKey, number>
  >;
  return planChurchSetup({
    signals: { done, progress },
    helpRequested:
      change.helpRequested ?? plan.rows.filter((row) => row.state === "help_requested").map((row) => row.key),
    allowedFeatures: plan.rows.map((row) => row.feature).filter((f): f is FeatureKey => f !== null),
  });
}

/** "3 of 10 completed". */
export function setupProgressLabel(plan: Pick<ChurchSetupPlan, "doneCount" | "totalCount">): string {
  return `${plan.doneCount} of ${plan.totalCount} completed`;
}

/**
 * Church Setup is for churches that are starting out. It launched on this
 * day: churches set up before it were onboarded by hand and never see it.
 */
export const CHURCH_SETUP_LAUNCH = "2026-12-01T00:00:00.000Z";
/** How long after a church is created its first admin is offered the guide. */
export const CHURCH_SETUP_WINDOW_DAYS = 90;

/** Whether a church is new enough for Church Setup. */
export function churchSetupOpen(churchCreatedAt: string | null | undefined, now = new Date()): boolean {
  if (!churchCreatedAt) return false;
  const created = Date.parse(churchCreatedAt);
  if (!Number.isFinite(created) || created < Date.parse(CHURCH_SETUP_LAUNCH)) return false;
  return now.getTime() - created <= CHURCH_SETUP_WINDOW_DAYS * 86_400_000;
}

/**
 * The church's first person, in either way a church begins:
 * - FaithForm created it and invited them: they accepted that invitation.
 * - A pastor created it themselves at /setup: they are its earliest admin.
 * Later teammates are added from Settings › Your Team, hold no accepted church
 * invitation and are never the earliest admin, so they never see the guided
 * setup. A platform admin working inside the church is not its first admin.
 * Only for a church new enough for Church Setup (`churchSetupOpen`).
 */
export function isFirstChurchAdmin(input: {
  isAdmin: boolean;
  impersonating: boolean;
  userId?: string | null;
  userEmail: string | null | undefined;
  acceptedInviteEmails: readonly (string | null | undefined)[];
  /** The user id of the church's earliest admin membership. */
  earliestAdminUserId?: string | null;
  churchCreatedAt?: string | null;
  now?: Date;
}): boolean {
  if (!input.isAdmin || input.impersonating) return false;
  if (!churchSetupOpen(input.churchCreatedAt, input.now)) return false;
  const email = input.userEmail?.trim().toLowerCase();
  const invited = Boolean(email) && input.acceptedInviteEmails.some((entry) => entry?.trim().toLowerCase() === email);
  const founder = Boolean(input.userId) && input.userId === input.earliestAdminUserId;
  return invited || founder;
}

/** The support ticket a "Do it for me" choice sends to FaithForm. */
export function setupHelpTicket(key: SelfServeKey, churchName: string | null): { subject: string; body: string } {
  const item = churchSetupItem(key);
  const church = churchName?.trim() || "Our church";
  return {
    subject: `Setup help: ${item.title}`,
    body: `${church} asked FaithForm to handle "${item.title}" (${item.description.toLowerCase()}) from the Church Setup checklist. Please reach out to plan it, or bring it to the setup meeting.`,
  };
}

/** Church information parts: name, address, contact, service times. */
export function churchInfoProgress(profile: {
  name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  serviceTimeCount: number;
}): { done: boolean; progress: number } {
  const parts = [
    Boolean(profile.name?.trim()),
    Boolean(profile.address?.trim()),
    Boolean(profile.phone?.trim() || profile.email?.trim()),
    profile.serviceTimeCount > 0,
  ];
  const filled = parts.filter(Boolean).length;
  return { done: filled === parts.length, progress: filled / parts.length };
}

/** Branding parts: logo, colors, cover image. The logo is what makes it done. */
export function brandingProgress(profile: {
  logoUrl: string | null;
  primaryColor: string | null;
  accentColor: string | null;
  coverImageUrl: string | null;
}): { done: boolean; progress: number } {
  const parts = [
    Boolean(profile.logoUrl),
    Boolean(profile.primaryColor || profile.accentColor),
    Boolean(profile.coverImageUrl),
  ];
  return { done: Boolean(profile.logoUrl), progress: parts.filter(Boolean).length / parts.length };
}
