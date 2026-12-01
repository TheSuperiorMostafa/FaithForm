/**
 * Church Setup guided tours: the step-by-step walk-throughs a church's first
 * admin starts with "Show me" on a checklist row. Each tour highlights the
 * real buttons on the real page, one at a time, and says what each one is and
 * what it does.
 *
 * This file is the catalog plus the pure rules (routes, progress, target
 * states, placement). The browser parts live in
 * `components/onboarding/coach-tour.tsx`; keeping the rules here is what lets
 * the tests walk every tour without a browser.
 *
 * Rules every tour follows:
 * - A tour starts only from a person's own click ("Show me", or a replay on
 *   the admin practice page). Nothing starts one by itself.
 * - One step on screen at a time, with Back, Next and Skip tour, and a
 *   "Step 2 of 6" label.
 * - Steps point at elements carrying `data-coach="<anchor>"`. The first
 *   *visible* match wins (pages render some buttons twice, for phone and
 *   desktop). A button that is hidden at this window size, not on the page,
 *   or on another page always gets a way forward: Retry, Skip step, or Go to
 *   the page. A missing button is never a dead end.
 * - Where a step asks the person to do something and FaithForm can see it
 *   happen (a window opening), the tour moves on by itself when it does;
 *   otherwise Next moves on.
 * - Progress is kept per person (keyed by their user id), so a refresh or a
 *   trip to another page resumes the same step.
 */

import type { FeatureKey } from "@/lib/features/catalog";
import type { SelfServeKey } from "@/lib/onboarding/church-setup-checklist";
import { LEARN_TOURS } from "@/lib/onboarding/learn-tours";
import type { HelpTopic } from "@/lib/support/help-topics";

export const COACH_PARAM = "coach";
export const COACH_ANCHOR_ATTRIBUTE = "data-coach";

export type CoachAdvance =
  /** The person reads it and chooses Next. */
  | { kind: "next" }
  /**
   * The step's button opens a window (a dialog). Choosing it moves the tour
   * on once that window closes, so the person can use it undisturbed.
   */
  | { kind: "dialog-opened" };

export type CoachStep = {
  id: string;
  /** Path plus any query the page needs, e.g. `/dashboard/settings?tab=church`. */
  route: string;
  /** `data-coach` anchor of the button or section this step explains. */
  target: string;
  title: string;
  body: string;
  /** The words on the real control; the admin practice page draws it with these. */
  sample: string;
  advance?: CoachAdvance;
  /** Said when the button is not on the page right now, with what to do instead. */
  missingHint?: string;
};

export type CoachTour = {
  id: string;
  /**
   * `setup`: a Church Setup row's "Show me", for a new church's first admin.
   * `learn`: "Take a tour" in Help and Settings, and the welcome walkthrough
   * for new teammates. Anyone can replay these at any time.
   */
  kind: "setup" | "learn";
  /** Setup tours: the Church Setup row whose "Show me" starts it. */
  item?: SelfServeKey;
  /**
   * Learn tours: offered only to people who can open at least one of these
   * features (as the sidebar decides). Leave out for a tour everyone can take.
   */
  features?: readonly FeatureKey[];
  /** Learn tours: the Help section that offers it. */
  helpTopic?: HelpTopic;
  /** Learn tours of admin-only pages (Settings): offered to church admins only. */
  adminOnly?: boolean;
  title: string;
  /** One line for the practice page: what the tour covers. */
  summary: string;
  steps: readonly CoachStep[];
};

const SETTINGS_CHURCH = "/dashboard/settings?tab=church";
const SETTINGS_ACCOUNTS = "/dashboard/settings?tab=accounts";

const ASK_US = "Choose “Do it for me” on your setup checklist and we'll take care of it.";

const SETUP_TOURS = [
  {
    id: "church-info",
    kind: "setup",
    item: "church_info",
    title: "Church information",
    summary: "The Church info tab: details, service times, address and saving.",
    steps: [
      {
        id: "church-info-tab",
        route: SETTINGS_CHURCH,
        target: "settings-tab-church",
        sample: "Church info",
        title: "This is your Church info",
        body: "Everything about your church lives on this tab: its name, how to reach you, when you meet and where.",
      },
      {
        id: "church-details",
        route: SETTINGS_CHURCH,
        target: "church-details",
        sample: "Church details",
        title: "Church details",
        body: "Your church's name, phone number and email. People see these on your website and in the FaithForm app, so use the ones you want them to call or write to.",
      },
      {
        id: "church-service-times",
        route: SETTINGS_CHURCH,
        target: "church-service-times",
        sample: "Service times",
        title: "Service times",
        body: "Each weekly service with its day and start time. Attendance, reminders and your website all use these.",
      },
      {
        id: "church-add-service",
        route: SETTINGS_CHURCH,
        target: "church-add-service",
        sample: "Add a service time",
        title: "Add a service time",
        body: "Adds a new service. Give it a name like “Sunday Worship”, then pick the day and the time it starts. Add one for each service you hold.",
      },
      {
        id: "church-address",
        route: SETTINGS_CHURCH,
        target: "church-address",
        sample: "Address",
        title: "Address",
        body: "Where your church meets. It shows on your website and map, and it sets the time zone for reminders.",
      },
      {
        id: "church-save",
        route: SETTINGS_CHURCH,
        target: "church-save",
        sample: "Save church details",
        title: "Save church details",
        body: "This button appears as soon as you change something. Choose it to save. “Undo my changes” next to it puts everything back the way it was.",
        missingHint: "It shows up once you change something on this page. Make a change above, then choose Save church details.",
      },
    ],
  },
  {
    id: "branding",
    kind: "setup",
    item: "branding",
    title: "Church branding",
    summary: "Adding your logo and a cover photo.",
    steps: [
      {
        id: "branding-card",
        route: SETTINGS_CHURCH,
        target: "church-logo",
        sample: "Logo and cover photo",
        title: "Logo and cover photo",
        body: "The pictures that make FaithForm look like your church: on your website, in the app and in emails.",
      },
      {
        id: "branding-logo",
        route: SETTINGS_CHURCH,
        target: "church-logo-upload",
        sample: "Add a logo",
        title: "Add your logo",
        body: "Choose a square image of your logo from your computer. You can drag and zoom to frame it, and it saves as soon as you confirm.",
        advance: { kind: "dialog-opened" },
      },
      {
        id: "branding-cover",
        route: SETTINGS_CHURCH,
        target: "church-cover-upload",
        sample: "Add a cover photo",
        title: "Add a cover photo",
        body: "A wide photo of your building or your people. It shows across the top of your website. Your church colors are chosen with your FaithForm specialist when we build the website.",
      },
    ],
  },
  {
    id: "people",
    kind: "setup",
    item: "people",
    title: "People and members",
    summary: "Importing your directory from a spreadsheet, and adding one person.",
    steps: [
      {
        id: "people-import",
        route: "/dashboard/people",
        target: "people-import",
        sample: "Import spreadsheet",
        title: "Import spreadsheet",
        body: "Bring your whole church directory in at once from Excel, Google Sheets or your old church software. You'll see a preview before anyone is added.",
        advance: { kind: "dialog-opened" },
        missingHint: "Only a church admin can import a spreadsheet. " + ASK_US,
      },
      {
        id: "people-add",
        route: "/dashboard/people",
        target: "people-add",
        sample: "Add person",
        title: "Add person",
        body: "Add one person at a time, like a visitor who filled in a card on Sunday. Only a first name is needed to start.",
      },
    ],
  },
  {
    id: "groups",
    kind: "setup",
    item: "groups",
    title: "Small groups",
    summary: "Adding a group, messaging groups, and the Groups sections.",
    steps: [
      {
        id: "groups-add",
        route: "/dashboard/groups",
        target: "groups-add",
        sample: "Add group",
        title: "Add group",
        body: "Create a small group or ministry: give it a name and choose who's in it. You can add people now or later.",
        advance: { kind: "dialog-opened" },
      },
      {
        id: "groups-message",
        route: "/dashboard/groups",
        target: "groups-message",
        sample: "Send a message",
        title: "Send a message",
        body: "Send one message to the members of one or more groups at once, like a change of meeting place.",
      },
      {
        id: "groups-sections",
        route: "/dashboard/groups",
        target: "groups-sections",
        sample: "Groups · Requests · Reports",
        title: "Your groups, requests and reports",
        body: "Switch between your list of groups, people asking to join one, and attendance reports for your groups.",
      },
    ],
  },
  {
    id: "calendar",
    kind: "setup",
    item: "calendar",
    title: "Calendar and events",
    summary: "Connecting the church's Google Calendar.",
    steps: [
      {
        id: "calendar-tab",
        route: SETTINGS_ACCOUNTS,
        target: "settings-tab-accounts",
        sample: "Connected accounts",
        title: "Connected accounts",
        body: "Where FaithForm signs in to the services your church already uses, like Google and Facebook. You stay in control and can disconnect any time.",
      },
      {
        id: "calendar-google",
        route: SETTINGS_ACCOUNTS,
        target: "connect-google",
        sample: "Connect Google",
        title: "Connect Google",
        body: "Sign in with the Google account that holds your church calendar. Your events then show up in FaithForm, and the weekly email can be drafted for you in Gmail.",
        missingHint: "Calendars connect here once Events is turned on for your church. " + ASK_US,
      },
    ],
  },
  {
    id: "communications",
    kind: "setup",
    item: "communications",
    title: "Church communications",
    summary: "Facebook, YouTube, and where email and texting are set up.",
    steps: [
      {
        id: "communications-facebook",
        route: SETTINGS_ACCOUNTS,
        target: "connect-facebook",
        sample: "Connect Facebook",
        title: "Connect Facebook",
        body: "Connect your church's Facebook Page so FaithForm can post your announcements there for you.",
        missingHint: "Facebook connects here once Events or Live is turned on for your church. " + ASK_US,
      },
      {
        id: "communications-youtube",
        route: SETTINGS_ACCOUNTS,
        target: "connect-youtube",
        sample: "Connect YouTube",
        title: "Connect YouTube",
        body: "Connect your YouTube channel to stream your services live.",
        missingHint: "YouTube connects here once Live is turned on for your church. " + ASK_US,
      },
      {
        id: "communications-messages",
        route: SETTINGS_ACCOUNTS,
        target: "settings-tab-messages",
        sample: "Messages & email",
        title: "Messages & email",
        body: "Open this tab to choose how FaithForm emails and texts your church, and who the messages come from.",
      },
    ],
  },
  {
    id: "attendance",
    kind: "setup",
    item: "attendance_volunteers",
    title: "Attendance and volunteers",
    summary: "The three attendance setup steps: services, check-in times, ways to check in.",
    steps: [
      {
        id: "attendance-services",
        route: "/dashboard/attendance/setup",
        target: "setup-services",
        sample: "1  Your service times",
        title: "Step 1: Your service times",
        body: "The services people are counted at. Choose Add services (or Change) to set them. They're the same service times as on your Church info.",
      },
      {
        id: "attendance-window",
        route: "/dashboard/attendance/setup",
        target: "setup-window",
        sample: "2  When check-in is open",
        title: "Step 2: When check-in is open",
        body: "How long before and after each service people can check in. The usual times are already filled in.",
      },
      {
        id: "attendance-ways",
        route: "/dashboard/attendance/setup",
        target: "setup-other",
        sample: "3  Ways to check in at church",
        title: "Step 3: Ways to check in",
        body: "Turn on a welcome desk tablet or a code people scan with their phone. Your staff can always mark people present from the Services page.",
      },
    ],
  },
] as const satisfies readonly CoachTour[];

/** Every tour: Church Setup's, then the "Take a tour" ones anyone can replay. */
export const COACH_TOURS = [...SETUP_TOURS, ...LEARN_TOURS] as const;

export type CoachTourId = (typeof COACH_TOURS)[number]["id"];

export const COACH_TOUR_IDS = COACH_TOURS.map((tour) => tour.id) as CoachTourId[];

export function isCoachTourId(value: unknown): value is CoachTourId {
  return typeof value === "string" && (COACH_TOUR_IDS as string[]).includes(value);
}

export function coachTour(id: CoachTourId): CoachTour {
  const tour = COACH_TOURS.find((entry) => entry.id === id);
  if (!tour) throw new Error(`Unknown tour: ${id}`);
  return tour;
}

export function coachTourForItem(item: SelfServeKey): CoachTour | null {
  return (COACH_TOURS as readonly CoachTour[]).find((tour) => tour.kind === "setup" && tour.item === item) ?? null;
}

/** Where "Show me" goes: the first step's page with `?coach=<id>`. */
export function coachStartHref(id: CoachTourId): string {
  return coachHref(coachTour(id).steps[0].route, id);
}

/** `path` with `?coach=<id>` added, keeping any query it already has. */
export function coachHref(path: string, id: CoachTourId): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set(COACH_PARAM, id);
  return `${base}?${params.toString()}`;
}

/** The same address without the coach param, so a finished tour never restarts on reload. */
export function withoutCoachParam(pathname: string, search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.delete(COACH_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

/** "Step 2 of 6"; a one-step tour has no label. */
export function coachStepLabel(index: number, total: number): string | null {
  return total > 1 ? `Step ${index + 1} of ${total}` : null;
}

/**
 * True when the browser is on the step's page: the same path and every query
 * value the step names (other params, like a search box's, are ignored).
 */
export function routeMatches(stepRoute: string, pathname: string, search: string): boolean {
  const [stepPath, stepQuery = ""] = stepRoute.split("?");
  if (trimSlash(stepPath) !== trimSlash(pathname)) return false;
  const current = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const [key, value] of new URLSearchParams(stepQuery)) {
    if (current.get(key) !== value) return false;
  }
  return true;
}

function trimSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

// ---------------------------------------------------------------------------
// Progress: which tour and step this person is on.
// ---------------------------------------------------------------------------

export type CoachProgress = {
  tourId: CoachTourId;
  stepIndex: number;
  updatedAt: number;
};

/** A tour left alone this long is not resumed. */
export const COACH_PROGRESS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Per person: two people sharing a computer never resume each other's tour. */
export function coachStorageKey(userId: string): string {
  return `ff.coach.v1.${userId}`;
}

export function startCoachTour(tourId: CoachTourId, now: number): CoachProgress {
  return { tourId, stepIndex: 0, updatedAt: now };
}

/** The next step, or null when the tour is finished. */
export function nextCoachStep(progress: CoachProgress, now: number): CoachProgress | null {
  const total = coachTour(progress.tourId).steps.length;
  return progress.stepIndex + 1 >= total ? null : { ...progress, stepIndex: progress.stepIndex + 1, updatedAt: now };
}

export function previousCoachStep(progress: CoachProgress, now: number): CoachProgress {
  return { ...progress, stepIndex: Math.max(0, progress.stepIndex - 1), updatedAt: now };
}

/** Reads stored progress back, refusing anything stale, unknown or out of range. */
export function parseCoachProgress(raw: unknown, now: number): CoachProgress | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const { tourId, stepIndex, updatedAt } = value as Record<string, unknown>;
  if (!isCoachTourId(tourId)) return null;
  if (typeof stepIndex !== "number" || !Number.isInteger(stepIndex)) return null;
  if (stepIndex < 0 || stepIndex >= coachTour(tourId).steps.length) return null;
  if (typeof updatedAt !== "number" || now - updatedAt > COACH_PROGRESS_MAX_AGE_MS || updatedAt > now + 60_000) {
    return null;
  }
  return { tourId, stepIndex, updatedAt };
}

// ---------------------------------------------------------------------------
// Targets: what to say when a step's button is not usable.
// ---------------------------------------------------------------------------

export type CoachTargetState =
  | "ready"
  /** In the page but has no size: hidden at this window width, or in a closed menu. */
  | "hidden"
  /** On the page but switched off, e.g. while saving. */
  | "disabled"
  /** Not on the page at all. */
  | "missing"
  /** The step belongs to another page. */
  | "elsewhere";

export type CoachRecovery = "retry" | "skip-step" | "go-to-page";

/**
 * Picks the element a step points at from every element with its anchor:
 * the first one that is shown and enabled, else the most useful problem to
 * explain (disabled beats hidden beats missing).
 */
export function pickCoachAnchor(candidates: readonly { rendered: boolean; disabled: boolean }[]): {
  index: number;
  state: Exclude<CoachTargetState, "elsewhere">;
} {
  let fallback: { index: number; state: "disabled" | "hidden" } | null = null;
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index];
    if (candidate.rendered && !candidate.disabled) return { index, state: "ready" };
    const state = candidate.rendered ? "disabled" : "hidden";
    if (!fallback || (state === "disabled" && fallback.state === "hidden")) fallback = { index, state };
  }
  return fallback ?? { index: -1, state: "missing" };
}

/** The sentence and the ways forward for a step whose button can't be pointed at. */
export function coachRecovery(
  state: Exclude<CoachTargetState, "ready">,
  step: Pick<CoachStep, "missingHint">,
): { message: string; actions: CoachRecovery[] } {
  switch (state) {
    case "elsewhere":
      return {
        message: "This step is on another page.",
        actions: ["go-to-page", "skip-step"],
      };
    case "hidden":
      return {
        message:
          "This button is hidden at this window size. Make the window wider, or open the menu, then choose Retry.",
        actions: ["retry", "skip-step"],
      };
    case "disabled":
      return {
        message: "This button is busy or switched off right now. Wait a moment, then choose Retry.",
        actions: ["retry", "skip-step"],
      };
    case "missing":
      return {
        message: step.missingHint ?? "We couldn't find this button on the page. Choose Retry once the page has loaded, or skip this step.",
        actions: ["retry", "skip-step", "go-to-page"],
      };
  }
}

// ---------------------------------------------------------------------------
// Placement: where the step card goes so it never covers its button.
// ---------------------------------------------------------------------------

export type CoachRect = { top: number; left: number; width: number; height: number };

export type CoachPlacement = {
  side: "below" | "above" | "docked";
  /** Distance from the window's top edge (below), or null. */
  top: number | null;
  /** Distance from the window's bottom edge (above and docked), or null. */
  bottom: number | null;
  left: number;
  width: number;
  /** Caps the card so it ends before the target; its text scrolls inside. */
  maxHeight: number;
};

/**
 * Below the target or above it, whichever has room, shrinking to fit (its
 * body scrolls). With no target, or no room on either side (a section taller
 * than the window at 200% zoom), it docks at the bottom of the window.
 */
export function placeCoachMark(
  target: CoachRect | null,
  viewport: { width: number; height: number },
  options: {
    gap?: number;
    margin?: number;
    maxWidth?: number;
    minHeight?: number;
    floorHeight?: number;
    bottomInset?: number;
  } = {},
): CoachPlacement {
  const gap = options.gap ?? 14;
  const margin = options.margin ?? 16;
  const bottomInset = options.bottomInset ?? 0;
  const minHeight = options.minHeight ?? 150;
  const width = Math.max(0, Math.min(options.maxWidth ?? 380, viewport.width - margin * 2));
  const usableBottom = viewport.height - margin - bottomInset;

  const docked = (): CoachPlacement => ({
    side: "docked",
    top: null,
    bottom: margin + bottomInset,
    left: Math.max(margin, viewport.width - width - margin),
    width,
    maxHeight: Math.max(minHeight, Math.round((viewport.height - bottomInset) * 0.6)),
  });

  if (!target) return docked();

  const left = Math.min(Math.max(margin, target.left), Math.max(margin, viewport.width - width - margin));
  const targetBottom = target.top + target.height;
  const spaceBelow = usableBottom - targetBottom - gap;
  const spaceAbove = target.top - gap - margin;

  const below = (): CoachPlacement => ({
    side: "below",
    top: targetBottom + gap,
    bottom: null,
    left,
    width,
    maxHeight: spaceBelow,
  });
  const above = (): CoachPlacement => ({
    side: "above",
    top: null,
    bottom: viewport.height - target.top + gap,
    left,
    width,
    maxHeight: spaceAbove,
  });

  if (spaceBelow >= minHeight && spaceBelow >= spaceAbove) return below();
  if (spaceAbove >= minHeight) return above();
  if (spaceBelow >= minHeight) return below();
  // A short window (200% zoom, a phone on its side): take the roomier side as
  // long as the buttons still fit; the text scrolls inside the card.
  const floor = options.floorHeight ?? 110;
  if (Math.max(spaceAbove, spaceBelow) >= floor) return spaceAbove > spaceBelow ? above() : below();
  return docked();
}

/**
 * The "Take a tour" tours this person can take: those for areas they can open
 * (any one of the tour's features), and admin-only pages only for admins.
 */
export function learnToursFor(
  allowed: ReadonlySet<string> | readonly string[],
  options: { isAdmin: boolean },
): CoachTour[] {
  const can = new Set(allowed);
  return (COACH_TOURS as readonly CoachTour[]).filter(
    (tour) =>
      tour.kind === "learn" &&
      (!tour.adminOnly || options.isAdmin) &&
      (!tour.features || tour.features.length === 0 || tour.features.some((feature) => can.has(feature))),
  );
}
