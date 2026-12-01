import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  CHURCH_SETUP_ITEMS,
  SELF_SERVE_KEYS,
  brandingProgress,
  churchInfoProgress,
  churchSetupOpen,
  isFirstChurchAdmin,
  isSelfServeKey,
  planChurchSetup,
  setupHelpTicket,
  setupProgressLabel,
  withHelpRequested,
  withItemDone,
  type ChurchSetupKey,
} from "../../lib/onboarding/church-setup-checklist";
import {
  COACH_PROGRESS_MAX_AGE_MS,
  COACH_TOURS,
  coachHref,
  coachRecovery,
  coachStartHref,
  coachStepLabel,
  coachStorageKey,
  coachTour,
  nextCoachStep,
  parseCoachProgress,
  pickCoachAnchor,
  placeCoachMark,
  previousCoachStep,
  routeMatches,
  startCoachTour,
  withoutCoachParam,
  type CoachRect,
} from "../../lib/onboarding/coach-tours";

const read = (path: string) => readFileSync(path, "utf8");

function signals(done: Partial<Record<ChurchSetupKey, boolean | null>> = {}) {
  const all = Object.fromEntries(CHURCH_SETUP_ITEMS.map((item) => [item.key, false])) as Record<
    ChurchSetupKey,
    boolean | null
  >;
  return { done: { ...all, ...done } };
}

// ---------------------------------------------------------------------------
// Who sees Church Setup
// ---------------------------------------------------------------------------

test("only the admin who accepted the church's first invitation is its first admin", () => {
  const base = {
    isAdmin: true,
    impersonating: false,
    acceptedInviteEmails: ["Pastor@Grace.org"],
    churchCreatedAt: "2026-12-02T15:00:00Z",
    now: new Date("2026-12-10T12:00:00Z"),
  };
  assert.equal(isFirstChurchAdmin({ ...base, userEmail: "pastor@grace.org " }), true);
  // A teammate added later from Settings › Your Team holds no accepted invitation.
  assert.equal(isFirstChurchAdmin({ ...base, userEmail: "secretary@grace.org" }), false);
  // A viewer, a platform admin working inside the church, or no email: never.
  assert.equal(isFirstChurchAdmin({ ...base, isAdmin: false, userEmail: "pastor@grace.org" }), false);
  assert.equal(isFirstChurchAdmin({ ...base, impersonating: true, userEmail: "pastor@grace.org" }), false);
  assert.equal(isFirstChurchAdmin({ ...base, userEmail: null }), false);
  assert.equal(isFirstChurchAdmin({ ...base, acceptedInviteEmails: [], userEmail: "pastor@grace.org" }), false);
});

test("a pastor who set up their own church is its first admin; a later admin is not", () => {
  const base = {
    isAdmin: true,
    impersonating: false,
    acceptedInviteEmails: [],
    userEmail: "pastor@grace.org",
    earliestAdminUserId: "founder",
    churchCreatedAt: "2026-12-02T15:00:00Z",
    now: new Date("2026-12-10T12:00:00Z"),
  };
  assert.equal(isFirstChurchAdmin({ ...base, userId: "founder" }), true);
  assert.equal(isFirstChurchAdmin({ ...base, userId: "teammate" }), false);
  assert.equal(isFirstChurchAdmin({ ...base, userId: null, earliestAdminUserId: null }), false);
});

test("Church Setup is only for churches created since it launched, for their first 90 days", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  // Churches FaithForm onboarded by hand before the launch never see it.
  assert.equal(churchSetupOpen("2026-11-20T12:00:00Z", now), false);
  assert.equal(churchSetupOpen("2026-12-01T00:00:00Z", now), true);
  assert.equal(churchSetupOpen("2026-12-01T00:00:00Z", new Date("2027-03-02T00:00:00Z")), false);
  assert.equal(churchSetupOpen(null, now), false);
  assert.equal(
    isFirstChurchAdmin({
      isAdmin: true,
      impersonating: false,
      userEmail: "pastor@grace.org",
      acceptedInviteEmails: ["pastor@grace.org"],
      churchCreatedAt: "2026-09-01T00:00:00Z",
      now,
    }),
    false,
  );
});

// ---------------------------------------------------------------------------
// The checklist
// ---------------------------------------------------------------------------

test("ten items, seven the church can do and three for the setup call, in the mockup's order", () => {
  assert.deepEqual(
    CHURCH_SETUP_ITEMS.map((item) => item.title),
    [
      "Church information",
      "Church branding",
      "People and members",
      "Small groups",
      "Calendar and events",
      "Church communications",
      "Attendance and volunteers",
      "Church website",
      "Church app",
      "Online giving",
    ],
  );
  assert.deepEqual(
    CHURCH_SETUP_ITEMS.filter((item) => item.kind === "self_serve").map((item) => item.key),
    [...SELF_SERVE_KEYS],
  );
});

test("done comes from the church's data; unknown is never done; setup-call items wait for the call", () => {
  const plan = planChurchSetup({
    signals: signals({ church_info: true, branding: true, people: true, groups: null }),
    helpRequested: ["calendar"],
    allowedFeatures: null,
  });
  const state = Object.fromEntries(plan.rows.map((row) => [row.key, row.state]));
  assert.equal(state.church_info, "done");
  assert.equal(state.groups, "todo");
  assert.equal(state.calendar, "help_requested");
  assert.equal(state.website, "setup_call");
  assert.equal(plan.doneCount, 3);
  assert.equal(plan.totalCount, 10);
  assert.equal(setupProgressLabel(plan), "3 of 10 completed");
  assert.equal(plan.allHandled, false);
});

test("help requested on a done item is still done; everything done or handed off celebrates", () => {
  const done = Object.fromEntries(SELF_SERVE_KEYS.map((key) => [key, key !== "groups"]));
  const plan = planChurchSetup({ signals: signals(done), helpRequested: ["groups", "church_info"], allowedFeatures: null });
  assert.equal(plan.rows.find((row) => row.key === "church_info")?.state, "done");
  assert.equal(plan.rows.find((row) => row.key === "groups")?.state, "help_requested");
  assert.equal(plan.allHandled, true);
});

test("tools the church doesn't have are left out of the list and the count", () => {
  const plan = planChurchSetup({ signals: signals(), helpRequested: [], allowedFeatures: ["people", "attendance"] });
  const keys = plan.rows.map((row) => row.key);
  assert.ok(!keys.includes("groups") && !keys.includes("website") && !keys.includes("giving"));
  assert.ok(keys.includes("church_info") && keys.includes("people") && keys.includes("calendar"));
  assert.equal(plan.totalCount, keys.length);
});

test("details given at invite time move the bar before the first item is done", () => {
  const plan = planChurchSetup({
    signals: { ...signals(), progress: { church_info: 0.5, branding: 1 } },
    helpRequested: [],
    allowedFeatures: null,
  });
  assert.equal(plan.doneCount, 0);
  assert.ok(plan.progressRatio > 0);
  // Partial credit never reads as done.
  assert.ok(plan.rows.every((row) => row.state !== "done" && row.progress < 1));
});

test("church information and branding progress count their real parts", () => {
  assert.deepEqual(
    churchInfoProgress({ name: "Grace", address: null, phone: "", email: "hi@grace.org", serviceTimeCount: 0 }),
    { done: false, progress: 0.5 },
  );
  assert.equal(
    churchInfoProgress({ name: "Grace", address: "1 Main", phone: "502", email: null, serviceTimeCount: 2 }).done,
    true,
  );
  assert.equal(brandingProgress({ logoUrl: null, primaryColor: "#000", accentColor: null, coverImageUrl: null }).done, false);
  assert.equal(brandingProgress({ logoUrl: "https://x/logo.png", primaryColor: null, accentColor: null, coverImageUrl: null }).done, true);
});

test("optimistic and practice changes replan from the same rules", () => {
  const start = planChurchSetup({ signals: signals(), helpRequested: [], allowedFeatures: null });
  const asked = withHelpRequested(start, "people");
  assert.equal(asked.rows.find((row) => row.key === "people")?.state, "help_requested");
  const finished = withItemDone(asked, "groups");
  assert.equal(finished.rows.find((row) => row.key === "groups")?.state, "done");
  assert.equal(finished.rows.find((row) => row.key === "people")?.state, "help_requested");
  assert.equal(finished.doneCount, 1);
});

test("a help request names the item and the church for FaithForm's team", () => {
  const ticket = setupHelpTicket("groups", "Grace Chapel");
  assert.equal(ticket.subject, "Setup help: Small groups");
  assert.match(ticket.body, /Grace Chapel/);
  assert.equal(isSelfServeKey("website"), false);
  assert.equal(isSelfServeKey("groups"), true);
});

// ---------------------------------------------------------------------------
// Guided tours: definitions that cannot rot
// ---------------------------------------------------------------------------

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const shippedSource = [...sourceFiles("app"), ...sourceFiles("components")]
  // The practice page draws stand-ins for every anchor; it must not vouch for them.
  .filter((path) => !path.includes("onboarding-coach-practice"))
  .map(read)
  .join("\n");

function anchorExists(anchor: string): boolean {
  if (shippedSource.includes(`data-coach="${anchor}"`)) return true;
  // Anchors built from an id: data-coach={`connect-${account}`}.
  for (const match of shippedSource.matchAll(/data-coach=\{`([a-z-]*)\$\{/g)) {
    if (anchor.startsWith(match[1]) && anchor.length > match[1].length) return true;
  }
  // Anchors passed through as the element's own id (attendance setup steps).
  if (shippedSource.includes("data-coach={id}") && shippedSource.includes(`id="${anchor}"`)) return true;
  return false;
}

test("every Show me starts the tour for its own row, on that tour's first page", () => {
  for (const item of CHURCH_SETUP_ITEMS.filter((entry) => entry.kind === "self_serve")) {
    assert.ok(item.coach, `${item.key} has a tour`);
    const id = item.coach as Parameters<typeof coachTour>[0];
    assert.equal(coachTour(id).item, item.key);
    assert.equal(item.href, coachStartHref(id), item.key);
  }
});

test("every tour step points at a data-coach anchor that exists in the shipped pages", () => {
  for (const tour of COACH_TOURS) {
    for (const step of tour.steps) {
      assert.ok(anchorExists(step.target), `${tour.id}/${step.id}: no data-coach="${step.target}" in app/ or components/`);
    }
  }
});

/** A page file at `path`, directly or inside a route group like `(sections)` or `(record)`. */
function isPage(path: string): boolean {
  const dir = join("app", path);
  if (existsSync(join(dir, "page.tsx"))) return true;
  if (!existsSync(dir)) return false;
  return readdirSync(dir).some((name) => /^\(.+\)$/.test(name) && existsSync(join(dir, name, "page.tsx")));
}

test("every tour route is a real dashboard page, and step ids are unique", () => {
  const ids = new Set<string>();
  for (const tour of COACH_TOURS) {
    assert.ok(tour.steps.length >= 1);
    for (const step of tour.steps) {
      assert.ok(!ids.has(step.id), `duplicate step id ${step.id}`);
      ids.add(step.id);
      const path = step.route.split("?")[0];
      assert.ok(isPage(path), `${step.route} is a page`);
      assert.ok(step.title.trim() && step.body.trim() && step.sample.trim(), step.id);
    }
  }
});

test("routes match by path and the query a step names, ignoring other params", () => {
  assert.equal(routeMatches("/dashboard/settings?tab=church", "/dashboard/settings", "tab=church&q=x"), true);
  assert.equal(routeMatches("/dashboard/settings?tab=church", "/dashboard/settings", "tab=accounts"), false);
  assert.equal(routeMatches("/dashboard/people", "/dashboard/people/", ""), true);
  assert.equal(routeMatches("/dashboard/people", "/dashboard/groups", ""), false);
  assert.equal(coachHref("/dashboard/settings?tab=church", "branding"), "/dashboard/settings?tab=church&coach=branding");
  assert.equal(withoutCoachParam("/dashboard/settings", "?tab=church&coach=branding"), "/dashboard/settings?tab=church");
});

test("progress moves one step at a time, finishes, and resumes only when valid", () => {
  const now = 1_000_000;
  let progress = startCoachTour("church-info", now);
  assert.equal(coachStepLabel(progress.stepIndex, coachTour("church-info").steps.length), "Step 1 of 6");
  progress = nextCoachStep(progress, now)!;
  progress = nextCoachStep(progress, now)!;
  assert.equal(progress.stepIndex, 2);
  assert.equal(previousCoachStep(progress, now).stepIndex, 1);
  assert.equal(previousCoachStep(startCoachTour("people", now), now).stepIndex, 0);
  let last = startCoachTour("people", now);
  last = nextCoachStep(last, now)!;
  assert.equal(nextCoachStep(last, now), null);

  assert.deepEqual(parseCoachProgress(JSON.stringify(progress), now), progress);
  assert.equal(parseCoachProgress("{bad", now), null);
  assert.equal(parseCoachProgress({ ...progress, tourId: "nope" }, now), null);
  assert.equal(parseCoachProgress({ ...progress, stepIndex: 99 }, now), null);
  assert.equal(parseCoachProgress(progress, now + COACH_PROGRESS_MAX_AGE_MS + 1), null);
  assert.notEqual(coachStorageKey("user-a"), coachStorageKey("user-b"));
});

test("the first visible match wins over a hidden duplicate", () => {
  assert.deepEqual(pickCoachAnchor([{ rendered: false, disabled: false }, { rendered: true, disabled: false }]), {
    index: 1,
    state: "ready",
  });
  assert.equal(pickCoachAnchor([{ rendered: false, disabled: false }]).state, "hidden");
  assert.equal(pickCoachAnchor([{ rendered: false, disabled: false }, { rendered: true, disabled: true }]).state, "disabled");
  assert.equal(pickCoachAnchor([]).state, "missing");
});

test("a button that can't be pointed at is never a dead end", () => {
  for (const state of ["hidden", "disabled", "missing", "elsewhere"] as const) {
    const recovery = coachRecovery(state, {});
    assert.ok(recovery.actions.includes("skip-step"), state);
    assert.ok(recovery.message.length > 0);
  }
  assert.ok(coachRecovery("elsewhere", {}).actions.includes("go-to-page"));
  assert.match(coachRecovery("hidden", {}).message, /wider|menu/);
  assert.equal(coachRecovery("missing", { missingHint: "Make a change first." }).message, "Make a change first.");
});

function overlaps(rect: CoachRect, card: ReturnType<typeof placeCoachMark>, viewportHeight: number, cardHeight: number) {
  const top = card.top ?? viewportHeight - (card.bottom ?? 0) - cardHeight;
  const bottom = top + cardHeight;
  return !(bottom <= rect.top || top >= rect.top + rect.height);
}

test("the step card never covers its button: desktop, phone and 200% zoom", () => {
  const cases: { viewport: { width: number; height: number }; target: CoachRect }[] = [
    { viewport: { width: 1280, height: 800 }, target: { top: 380, left: 600, width: 160, height: 44 } },
    { viewport: { width: 1280, height: 800 }, target: { top: 700, left: 40, width: 160, height: 44 } },
    { viewport: { width: 375, height: 667 }, target: { top: 300, left: 16, width: 343, height: 44 } },
    { viewport: { width: 640, height: 360 }, target: { top: 150, left: 20, width: 200, height: 44 } },
  ];
  for (const { viewport, target } of cases) {
    const card = placeCoachMark(target, viewport, { bottomInset: viewport.width < 768 ? 80 : 0 });
    assert.notEqual(card.side, "docked", JSON.stringify(viewport));
    assert.ok(!overlaps(target, card, viewport.height, card.maxHeight), JSON.stringify({ viewport, card }));
    assert.ok(card.left >= 16 && card.left + card.width <= viewport.width - 16 + 0.001);
  }
  assert.equal(placeCoachMark(null, { width: 375, height: 667 }).side, "docked");
});

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

test("the help-request table is new, church-scoped and closed to browsers", () => {
  const sql = read("supabase/migrations/0185_church_setup_help_requests.sql");
  assert.match(sql, /create table if not exists public\.church_setup_help_requests/);
  assert.match(sql, /unique \(church_id, item_key\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.church_setup_help_requests from public, anon, authenticated/);
  assert.doesNotMatch(sql, /create policy/);
});

test("Do it for me checks the caller, saves once and files a real support ticket", () => {
  const actions = read("app/dashboard/church-setup/actions.ts");
  assert.ok(actions.indexOf("isFirstChurchAdminForAuth") < actions.indexOf('from("church_setup_help_requests")'));
  assert.match(actions, /ignoreDuplicates: true/);
  assert.match(actions, /submitSupportTicket\(/);
  // A failed ticket must not leave the row saying help is on its way.
  assert.match(actions, /\.delete\(\)/);
});

test("the dashboard mounts the launcher and tours once, and the page has a matching loading state", () => {
  assert.match(read("app/dashboard/layout.tsx"), /<ChurchSetupLauncherGate \/>/);
  assert.ok(existsSync("app/dashboard/church-setup/loading.tsx"));
  assert.ok(existsSync("app/admin/onboarding-coach/loading.tsx"));
  assert.match(read("components/admin/nav-items.ts"), /\/admin\/onboarding-coach/);
  const practice = read("components/onboarding/onboarding-coach-practice.tsx");
  assert.doesNotMatch(practice, /requestSetupHelp|from "@\/app\//);
});
