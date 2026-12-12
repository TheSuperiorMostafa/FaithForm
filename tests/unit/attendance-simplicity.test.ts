import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

import {
  draftHasWork,
  draftKey,
  parseDraft,
} from "@/components/attendance/attendance-draft";
import { serviceStatus } from "@/components/attendance/service-status";
import {
  describeFollowUpFailure,
  followUpFailureReason,
} from "@/lib/attendance/follow-up-errors";
import {
  defaultPastorMessage,
  defaultWelcomeMessage,
  personalizeWelcomeMessage,
  validatePastorMessage,
  validateWelcomeMessage,
} from "@/lib/attendance/first-time-guests";
import {
  describeTemplateAudience,
  groupFollowUpMessages,
  personalizeFollowUpMessage,
  validateFollowUpOverride,
} from "@/lib/attendance/follow-up-message";
import { describeNameCount, parseHeadcount } from "@/lib/attendance/headcount";
import { MAX_SUNDAYS, parseWeeksParam, recentSundays } from "@/lib/attendance/sundays";
import { isMainBoardOccurrence, type ServiceOccurrence } from "@/lib/attendance/v2/occurrences";
import { TEXTING_NOT_CONNECTED } from "@/lib/attendance/send-follow-up-texts";
import { getFamilyMinorIds } from "@/lib/queries/attendance";
import { DEFAULT_FOLLOW_UP_TEMPLATES } from "@/lib/sms/follow-up-messages";

const read = (path: string) => readFileSync(path, "utf8");

// ---------------------------------------------------------------------------
// "Just a number"
// ---------------------------------------------------------------------------

test("a headcount is a whole number between 1 and 100,000", () => {
  assert.deepEqual(parseHeadcount("142"), { ok: true, count: 142 });
  assert.deepEqual(parseHeadcount(" 1,204 "), { ok: true, count: 1204 });
  assert.deepEqual(parseHeadcount(87), { ok: true, count: 87 });
  for (const bad of ["", "0", "-3", "12.5", "about 40", "100001"]) {
    assert.equal(parseHeadcount(bad).ok, false, bad);
  }
  assert.equal(describeNameCount(142, 38), "142 here, 38 not here");
});

test("a headcount is saved with no names and never overwrites a Sunday saved by name", () => {
  const actions = read("app/dashboard/attendance/(record)/[date]/actions.ts");
  const headcount = actions.slice(actions.indexOf("async function saveHeadcount"), actions.indexOf("function tally"));
  // Scoped to this church, like every other write here.
  assert.match(headcount, /\.eq\("church_id", churchId\)/);
  assert.match(headcount, /total_present: count/);
  assert.match(headcount, /This Sunday was counted by name/);
  assert.doesNotMatch(headcount, /attendance_entries"\)\.(insert|upsert|delete)/);
  // The same feature guard as saving names.
  const submit = actions.slice(actions.indexOf("export async function submitAttendance"));
  assert.ok(submit.indexOf("resolveChurchContext()") < submit.indexOf("saveHeadcount("));
  assert.match(submit, /Save either a number or names, not both/);
});

test("every reader treats a Sunday's total as a floor, so a headcount shows everywhere", () => {
  const migration = read("supabase/migrations/0083_app_members_in_people_and_one_attendance.sql");
  assert.match(migration, /greatest\(coalesce\(d\.present, 0\), coalesce\(s\.total_present, 0\)\)/);
  assert.match(read("lib/queries/dashboard.ts"), /getPresenceByDate\(/);
  assert.match(read("app/api/reports/attendance/[month]/route.ts"), /getPresenceByDate\(/);
  // Follow-up says there are no names rather than "everyone was here".
  assert.match(read("app/dashboard/attendance/follow-up/[date]/follow-up-board.tsx"), /counted as one number/);
});

// ---------------------------------------------------------------------------
// Counting by name
// ---------------------------------------------------------------------------

test("saving by name is never blocked by people left unmarked, and is confirmed first", () => {
  const wizard = read("app/dashboard/attendance/(record)/[date]/attendance-wizard.tsx");
  assert.doesNotMatch(wizard, /disabled=\{counts\.unmarked > 0/);
  assert.match(wizard, /Anyone not marked counts as not here/);
  assert.match(wizard, /status: \(m\.status === "present" \? "present" : "absent"\)/);
  assert.match(wizard, /confirmAction\(\{[\s\S]*?confirmLabel: "Save attendance"/);
  assert.match(wizard, /describeNameCount\(present, absent\)/);
  // Nothing raw reaches the page from a failed save.
  assert.doesNotMatch(wizard, /\.message\)/);
});

test("the draft survives leaving the page and is cleared once saved", () => {
  const wizard = read("app/dashboard/attendance/(record)/[date]/attendance-wizard.tsx");
  assert.match(wizard, /readDraft\(storageKey\)/);
  assert.match(wizard, /writeDraft\(storageKey, draft\)/);
  assert.match(
    wizard,
    /pendingAdd = \{\s*firstName: newFirstName,\s*lastName: newLastName,\s*phone: newPhone,\s*isFirstTimeGuest: newIsFirstTimeGuest,\s*\}/,
  );
  assert.match(wizard, /setNewFirstName\(draft\.pendingAdd\.firstName\)/);
  assert.match(wizard, /setNewIsFirstTimeGuest\(draft\.pendingAdd\.isFirstTimeGuest === true\)/);
  assert.match(
    wizard,
    /newFirstName,\s*newLastName,\s*newPhone,\s*newIsFirstTimeGuest,\s*saved,\s*storageKey/,
  );
  assert.equal((wizard.match(/clearDraft\(storageKey\);\n\s+setSaved/g) ?? []).length, 2);

  assert.equal(draftKey("2026-09-20"), "faithform:attendance-draft:2026-09-20");
  assert.notEqual(draftKey("2026-09-20", true), draftKey("2026-09-20"));

  const now = Date.now();
  const good = JSON.stringify({
    version: 1,
    mode: "names",
    statuses: { a: "present", b: "absent", c: "maybe" },
    headcount: "",
    notes: "",
    savedAt: now,
  });
  assert.deepEqual(parseDraft(good, now)?.statuses, { a: "present", b: "absent" });
  // Older drafts without pendingAdd still parse.
  assert.equal(parseDraft(good, now)?.pendingAdd, undefined);
  assert.equal(parseDraft("not json", now), null);
  assert.equal(parseDraft(JSON.stringify({ version: 2 }), now), null);
  // A three-week-old draft is stale.
  assert.equal(parseDraft(good, now + 1000 * 60 * 60 * 24 * 30), null);

  const withAdd = JSON.stringify({
    version: 1,
    mode: "names",
    statuses: {},
    headcount: "",
    notes: "",
    pendingAdd: { firstName: "Ann", lastName: "Lee", phone: "+15551212" },
    savedAt: now,
  });
  assert.deepEqual(parseDraft(withAdd, now)?.pendingAdd, {
    firstName: "Ann",
    lastName: "Lee",
    phone: "+15551212",
  });

  const withGuest = JSON.stringify({
    version: 1,
    mode: "names",
    statuses: {},
    headcount: "",
    notes: "",
    pendingAdd: {
      firstName: "Ann",
      lastName: "Lee",
      phone: "+15551212",
      isFirstTimeGuest: true,
    },
    savedAt: now,
  });
  assert.deepEqual(parseDraft(withGuest, now)?.pendingAdd, {
    firstName: "Ann",
    lastName: "Lee",
    phone: "+15551212",
    isFirstTimeGuest: true,
  });
  // Malformed pendingAdd is dropped; the rest of the draft still loads.
  const badPending = JSON.stringify({
    version: 1,
    mode: "number",
    statuses: {},
    headcount: "40",
    notes: "",
    pendingAdd: { firstName: "Ann" },
    savedAt: now,
  });
  const parsedBad = parseDraft(badPending, now);
  assert.equal(parsedBad?.headcount, "40");
  assert.equal(parsedBad?.pendingAdd, undefined);

  assert.equal(draftHasWork({ statuses: {}, headcount: " ", notes: "" }), false);
  assert.equal(draftHasWork({ statuses: {}, headcount: "40", notes: "" }), true);
  assert.equal(
    draftHasWork({
      statuses: {},
      headcount: "",
      notes: "",
      pendingAdd: { firstName: "Ann", lastName: "", phone: "" },
    }),
    true,
  );
  assert.equal(
    draftHasWork({
      statuses: {},
      headcount: "",
      notes: "",
      pendingAdd: { firstName: " ", lastName: "", phone: "" },
    }),
    false,
  );
  assert.equal(
    draftHasWork({
      statuses: {},
      headcount: "",
      notes: "",
      pendingAdd: { firstName: "", lastName: "", phone: "", isFirstTimeGuest: true },
    }),
    true,
  );
});

test("the draft module is safe without storage and imports nothing", () => {
  const source = read("components/attendance/attendance-draft.ts");
  assert.doesNotMatch(source, /^import /m);
  for (const call of ["getItem", "setItem", "removeItem"]) {
    const index = source.indexOf(`.${call}(`);
    assert.ok(index > 0, call);
    assert.ok(source.lastIndexOf("try {", index) > source.lastIndexOf("}\n\nexport", index), `${call} is not wrapped`);
  }
});

// ---------------------------------------------------------------------------
// More Sundays, plain tabs
// ---------------------------------------------------------------------------

test("earlier Sundays come eight at a time, up to a year", () => {
  assert.equal(parseWeeksParam(undefined), 8);
  assert.equal(parseWeeksParam("nonsense"), 8);
  assert.equal(parseWeeksParam("16"), 16);
  assert.equal(parseWeeksParam("17"), 24);
  assert.equal(parseWeeksParam("999"), MAX_SUNDAYS);

  const sundays = recentSundays(new Date("2026-09-23T15:00:00Z"), "America/New_York", 16);
  assert.equal(sundays.length, 16);
  assert.equal(sundays[0], "2026-09-20");
  assert.equal(sundays[1], "2026-09-13");
  for (const date of sundays) {
    assert.equal(new Date(`${date}T12:00:00Z`).getUTCDay(), 0, date);
  }
});

test("the Sunday count page offers earlier Sundays, any date, and monthly reports", () => {
  const page = read("app/dashboard/attendance/(record)/page.tsx");
  assert.match(page, /Show earlier Sundays/);
  assert.match(page, /<SundayDatePicker/);
  // Picking a Sunday opens it; there is no separate Open button.
  const picker = read("components/attendance/sunday-date-picker.tsx");
  assert.doesNotMatch(picker, />\s*Open\s*</);
  assert.doesNotMatch(picker, /type="submit"/);
  assert.match(picker, /onChange=\{pick\}/);
  assert.match(picker, /router\.push\(`\/dashboard\/attendance\/\$\{value\}`\)/);
  assert.match(page, /access\?\.allowed\.includes\("library"\)/);
  assert.match(page, /href="\/dashboard\/library"/);
  assert.doesNotMatch(page, /max-w-(3xl|4xl|5xl|6xl)/);
});

// ---------------------------------------------------------------------------
// Follow-up
// ---------------------------------------------------------------------------

test("follow-up eligibility loads dependent roles only for this church and these people", async () => {
  const requests: URL[] = [];
  const admin = createClient("https://test.invalid", "test-service-key", {
    global: {
      fetch: async (input) => {
        requests.push(new URL(String(input)));
        return Response.json([{ member_id: "child" }]);
      },
    },
  });

  assert.deepEqual(await getFamilyMinorIds(admin, "church", []), new Set());
  assert.equal(requests.length, 0);
  assert.deepEqual(
    await getFamilyMinorIds(admin, "church", ["child", "guardian", "child"]),
    new Set(["child"]),
  );
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.pathname, "/rest/v1/household_members");
  assert.equal(request.searchParams.get("select"), "member_id");
  assert.equal(request.searchParams.get("church_id"), "eq.church");
  assert.equal(request.searchParams.get("relationship"), "eq.dependent");
  assert.equal(request.searchParams.get("member_id"), "in.(child,guardian)");
});

test("follow-up eligibility stops when family records cannot be checked", async () => {
  const admin = createClient("https://test.invalid", "test-service-key", {
    global: {
      fetch: async () => Response.json({ message: "Family records unavailable" }, { status: 500 }),
    },
  });

  await assert.rejects(getFamilyMinorIds(admin, "church", ["child"]), {
    message: "Family records unavailable",
  });
});

test("the pastor sees the exact text, and may reword it for one send", () => {
  assert.deepEqual(validateFollowUpOverride("  Hi [Name], we missed you!  "), {
    ok: true,
    message: "Hi [Name], we missed you!",
  });
  const missingName = validateFollowUpOverride("We missed you!");
  assert.deepEqual(missingName, { ok: true, message: "We missed you!" });
  assert.equal(personalizeFollowUpMessage("We missed you!", "Maria"), "We missed you!");
  assert.equal(validateFollowUpOverride("").ok, false);
  assert.equal(validateFollowUpOverride(`[Name] ${"x".repeat(500)}`).ok, false);

  assert.equal(personalizeFollowUpMessage("Hi [Name]! See you [Name].", "Maria"), "Hi Maria! See you Maria.");

  const groups = groupFollowUpMessages(
    [
      { firstName: "Maria", consecutiveAbsent: 1 },
      { firstName: "Tom", consecutiveAbsent: 1 },
      { firstName: "Ruth", consecutiveAbsent: 9 },
    ],
    [...DEFAULT_FOLLOW_UP_TEMPLATES],
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].preview, DEFAULT_FOLLOW_UP_TEMPLATES[0].replaceAll("[Name]", "Maria"));
  assert.equal(groups[1].index, 4);
  assert.equal(describeTemplateAudience(0), "missed one Sunday");
  assert.equal(describeTemplateAudience(4), "missed 5 or more Sundays in a row");
});

test("the reworded message is validated on the server and sent as written", () => {
  const actions = read("app/dashboard/attendance/follow-up/actions.ts");
  assert.match(actions, /validateFollowUpOverride\(String\(input\.message\)\)/);
  assert.match(actions, /\{ messageTemplate \}/);
  // Guards unchanged, raw database text gone.
  assert.match(actions, /featureActionError\("attendance_follow_up"\)/);
  assert.doesNotMatch(actions, /error: entriesError\.message|error: markError\.message/);

  const sender = read("lib/attendance/send-follow-up-texts.ts");
  assert.match(sender, /options\.messageTemplate\s*\?\s*personalizeFollowUpMessage\(options\.messageTemplate, member\.firstName\)/);
});

test("texts without a name placeholder skip the extra send confirmation", () => {
  const board = read("app/dashboard/attendance/follow-up/[date]/follow-up-board.tsx");
  assert.match(board, /customCheck\.message\.includes\(NAME_PLACEHOLDER\)/);
  assert.match(board, /groups\.some\(\(group\) => group\.template\.includes\(NAME_PLACEHOLDER\)\)/);
  assert.match(board, /if \(includesNames\) \{\s+const ok = await confirmAction/);
  assert.match(board, /title: `Text \$\{people\(count\)\} now\?`/);
  assert.match(board, /confirmLabel: `Send \$\{texts\(count\)\}`/);
  assert.match(board, /destructive: true/);

  const welcome = read("app/dashboard/attendance/follow-up/[date]/first-time-guest-panel.tsx");
  assert.match(welcome, /if \(welcomeCheck\.message\.includes\("\[Name\]"\)\) \{\s+const ok = await confirmAction/);
});

test("the phone check shows only the title and hold button with accessible hold guidance", () => {
  const content = read("app/dashboard/attendance/follow-up/[date]/check-texts/text-app-check-content.tsx");
  assert.match(content, /Open your SMS Mobile API app to make sure all texts send through properly/);
  assert.doesNotMatch(content, /<p\b/);
  const check = read("app/dashboard/attendance/follow-up/[date]/check-texts/text-app-check.tsx");
  assert.match(check, /id="text-app-check-help" className="sr-only"/);
  assert.match(check, /elapsed < 3_000/);
  assert.match(check, /onKeyDown/);
});

test("queued delivery status refreshes while visible through the authenticated church action", () => {
  const page = read("app/dashboard/attendance/follow-up/[date]/page.tsx");
  assert.match(page, /textLogs\?\.some\(\(row\) => row\.status === "queued"\)/);
  assert.match(page, /<FollowUpDeliveryRefresh serviceDate=\{selectedDate\}/);
  const refresh = read("app/dashboard/attendance/follow-up/[date]/follow-up-delivery-refresh.tsx");
  assert.match(refresh, /document\.visibilityState !== "visible"/);
  assert.match(refresh, /!navigator\.onLine/);
  assert.match(refresh, /if \(active && result\.ok\) router\.refresh\(\)/);
  assert.match(refresh, /clearInterval/);
  const actions = read("app/dashboard/attendance/follow-up/[date]/check-texts/actions.ts");
  const action = actions.slice(actions.indexOf("export async function refreshFollowUpDelivery"), actions.indexOf("export async function confirmTextAppCheck"));
  assert.match(action, /featureActionError\("attendance_follow_up", supabase\)/);
  assert.match(action, /getChurchAuth\(supabase\)/);
  assert.match(action, /!auth \|\| !isValidDateParam\(serviceDate\)/);
  assert.match(action, /reconcileAttendanceTexts\(createAdminClient\(\), auth\.churchId, serviceDate\)/);
  assert.doesNotMatch(action, /sendAttendanceFollowUpTexts|sendWelcomeTexts|input\.churchId/);
});

// ---------------------------------------------------------------------------
// First-time guests
// ---------------------------------------------------------------------------

test("adding someone can mark them as a first-time guest for this Sunday", () => {
  const migration = read("supabase/migrations/0111_attendance_first_time_guest.sql");
  assert.match(migration, /is_first_time_guest boolean not null default false/);

  const wizard = read("app/dashboard/attendance/(record)/[date]/attendance-wizard.tsx");
  assert.match(wizard, /First time guest/);
  assert.match(wizard, /isFirstTimeGuest: firstTimeGuestIds\.has\(m\.id\)/);
  assert.doesNotMatch(wizard, /<FirstTimeGuestPanel/);
  assert.match(wizard, /Open Follow-up/);

  const actions = read("app/dashboard/attendance/(record)/[date]/actions.ts");
  assert.match(actions, /is_first_time_guest: entry\.isFirstTimeGuest === true/);
  const guestActions = read("app/dashboard/attendance/follow-up/guest-actions.ts");
  assert.match(guestActions, /export async function notifyPastorOfFirstTimeGuests/);
  assert.match(guestActions, /export async function sendWelcomeTextsToGuests/);
  // Absentee follow-up stays on its own path.
  assert.doesNotMatch(actions, /sendAttendanceFollowUpTexts/);
});

test("pastor and welcome messages are validated in plain church language", () => {
  assert.equal(validatePastorMessage("").ok, false);
  assert.equal(validatePastorMessage("  Guests today  ").ok, true);
  assert.deepEqual(validateWelcomeMessage("Welcome!"), { ok: true, message: "Welcome!" });
  assert.deepEqual(validateWelcomeMessage("Hi [Name], welcome!"), {
    ok: true,
    message: "Hi [Name], welcome!",
  });
  assert.equal(
    personalizeWelcomeMessage("Hi [Name] from [Church]", "Ann", "Grace Church"),
    "Hi Ann from Grace Church",
  );
  assert.match(defaultWelcomeMessage("Grace Church"), /\[Name\]/);
  assert.match(
    defaultPastorMessage("Sept 20", [
      { memberId: "1", firstName: "Ann", lastName: "Lee", phone: "+1555" },
    ]),
    /Ann Lee/,
  );

  const panel = read("app/dashboard/attendance/follow-up/[date]/first-time-guest-panel.tsx");
  assert.doesNotMatch(panel, /Tell pastor|Tell the pastor|notifyPastorOfFirstTimeGuests/);
  assert.doesNotMatch(read("app/dashboard/attendance/follow-up/[date]/loading.tsx"), /Tell pastor|Tell the pastor/);
  assert.match(panel, /Send welcome/);
});

test("a texting failure is shown as a plain reason, never the raw response", () => {
  assert.equal(followUpFailureReason(null), null);
  assert.equal(followUpFailureReason(TEXTING_NOT_CONNECTED), "not_connected");
  assert.equal(followUpFailureReason("No phone number on file"), "no_phone");
  assert.equal(
    followUpFailureReason('{"code":21610,"message":"Attempt to send to unsubscribed recipient"}'),
    "opted_out",
  );
  assert.equal(followUpFailureReason('{"code":21211,"message":"Invalid \'To\' Phone Number"}'), "bad_number");
  assert.equal(followUpFailureReason("Invalid phone number on file"), "bad_number");
  assert.equal(followUpFailureReason('{"code":21614,"message":"not a mobile number"}'), "cannot_receive");
  assert.equal(followUpFailureReason("<html>502 Bad Gateway</html>"), "unknown");
  assert.doesNotMatch(describeFollowUpFailure("<html>502</html>") ?? "", /html|502/);

  for (const path of [
    "app/dashboard/attendance/follow-up/[date]/follow-up-board.tsx",
    "app/dashboard/attendance/follow-up/log/follow-up-log.tsx",
    "app/dashboard/attendance/(record)/[date]/attendance-summary.tsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /\{(candidate|entry)\.error\}/, path);
    assert.doesNotMatch(source, /label: entry\.follow_up_error/, path);
    assert.match(source, /describeFollowUpFailure\(/, path);
  }
});

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------

test("a service's status is one of four plain words", () => {
  const base = {
    checkinOpensAtUtc: "2026-09-20T13:30:00Z",
    checkinClosesAtUtc: "2026-09-20T16:00:00Z",
  };
  const at = (iso: string) => Date.parse(iso);
  assert.deepEqual(serviceStatus({ ...base, status: "scheduled" }, at("2026-09-20T10:00:00Z")).label, "Upcoming");
  assert.deepEqual(serviceStatus({ ...base, status: "active" }, at("2026-09-20T14:00:00Z")).label, "Check-in open");
  assert.deepEqual(serviceStatus({ ...base, status: "scheduled" }, at("2026-09-20T18:00:00Z")).label, "Done");
  assert.deepEqual(serviceStatus({ ...base, status: "completed" }, at("2026-09-20T14:00:00Z")).label, "Done");
  assert.deepEqual(serviceStatus({ ...base, status: "cancelled" }, at("2026-09-20T14:00:00Z")).label, "Cancelled");
});

test("weekday services from the schedule are on Services, beneath Sunday worship", () => {
  const occurrence = (overrides: Partial<ServiceOccurrence>): ServiceOccurrence => ({
    id: "o",
    churchId: "c",
    campusId: null,
    campusName: null,
    label: "Sunday Worship",
    localServiceDate: "2026-09-20",
    timezone: "America/New_York",
    startsAtUtc: "2026-09-20T14:00:00Z",
    endsAtUtc: "2026-09-20T15:30:00Z",
    checkinOpensAtUtc: "2026-09-20T13:30:00Z",
    checkinClosesAtUtc: "2026-09-20T16:00:00Z",
    status: "scheduled",
    generationSource: "schedule",
    policyVersion: 1,
    calendarEventId: null,
    ...overrides,
  });
  assert.equal(isMainBoardOccurrence(occurrence({})), true);
  assert.equal(isMainBoardOccurrence(occurrence({ calendarEventId: "e" , label: "Youth night" })), true);
  assert.equal(isMainBoardOccurrence(occurrence({ label: "Bible Study", localServiceDate: "2026-09-23" })), false);

  const board = read("components/attendance/service-occurrences-board.tsx");
  assert.match(board, /Other services on your schedule/);
  assert.match(read("app/dashboard/attendance/services/page.tsx"), /other=\{board\.other\}/);
});

test("Services Recent shows weekly sheet present and absent, not only check-in counts", () => {
  const actions = read("app/dashboard/attendance/services/actions.ts");
  const boardFn = actions.slice(
    actions.indexOf("export async function getServicesBoard"),
    actions.indexOf("export async function getOccurrenceRoster"),
  );
  assert.match(boardFn, /getRecentSundayRecords\(/);
  assert.match(boardFn, /weeklySheets/);
  assert.match(boardFn, /localServiceDate/);

  const page = read("app/dashboard/attendance/services/page.tsx");
  assert.match(page, /weeklySheets=\{board\.weeklySheets\}/);

  const board = read("components/attendance/service-occurrences-board.tsx");
  assert.match(board, /weeklySheetLine/);
  assert.match(board, /Sunday count not started/);
  assert.match(board, /describeNameCount/);
  assert.match(board, /Open Sunday count/);
  assert.match(board, /Count who came/);
  assert.match(board, /href=\{`\/dashboard\/attendance\/\$\{selected\.localServiceDate\}`\}/);
});

test("a board that fails to load says so, instead of looking empty", () => {
  const actions = read("app/dashboard/attendance/services/actions.ts");
  const board = actions.slice(actions.indexOf("export async function getServicesBoard"), actions.indexOf("export async function getOccurrenceRoster"));
  assert.match(board, /return \{ \.\.\.empty, failed: true \}/);
  const page = read("app/dashboard/attendance/services/page.tsx");
  assert.match(page, /board\.failed \?/);
  assert.match(page, /<RetryErrorState/);
  assert.doesNotMatch(read("components/attendance/service-occurrences-board.tsx"), /No attendance events yet/);
});

test("marking everyone and cancelling a service are confirmed with their consequences", () => {
  const board = read("components/attendance/service-occurrences-board.tsx");
  assert.match(board, /confirmLabel: `Mark \$\{people\(unmarked\.length\)\} here`/);
  assert.match(board, /confirmLabel: "Cancel service"/);
  assert.match(board, /can't be un-cancelled/);
  assert.doesNotMatch(board, /Refresh from schedule/);
  assert.doesNotMatch(board, /window\.confirm/);
  // The roster is brought into view when opened on a narrow screen.
  assert.match(board, /panelRef\.current\?\.scrollIntoView/);
  // No tiny text for anything a person reads to decide.
  assert.doesNotMatch(board, /text-\[1[01]px\]|text-xs/);
});

test("services actions never show a bare error code", () => {
  const actions = read("app/dashboard/attendance/services/actions.ts");
  assert.doesNotMatch(actions, /return toVisitorResult\(error\)/);
  assert.match(actions, /Only a church admin can do that\./);
});

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

test("setup starts with service times, and the map only appears with phone check-in on", () => {
  const setup = read("components/attendance/checkin-setup.tsx");
  const services = setup.indexOf('id="setup-services"');
  const phone = setup.indexOf('id="setup-phone"');
  const location = setup.indexOf('id="setup-location"');
  assert.ok(services > 0 && services < phone && phone < location, "order");
  assert.match(setup, /Let people check in on their phone when they arrive/);
  assert.match(setup.slice(phone), /\{phoneOn \? \(/);

  const editor = read("components/attendance/campus-location-editor.tsx");
  const advanced = editor.indexOf("<AdvancedSection");
  assert.ok(advanced > 0 && advanced < editor.indexOf('type="range"'), "radius is not under Advanced");
  assert.ok(advanced < editor.indexOf("campus-lat-"), "coordinates are not under Advanced");
});

test("setup targets are at least 44px and labels are readable", () => {
  const schedule = read("components/attendance/service-schedule-editor.tsx");
  // Each service is one compact line: the day is a full-height dropdown, not
  // seven separate day buttons.
  assert.match(schedule, /aria-label=\{`Day of \$\{name\}`\}/);
  assert.match(schedule, /lg:grid-cols-\[minmax\(0,1fr\)_9\.5rem_8\.5rem_8\.5rem_auto\]/);
  assert.doesNotMatch(schedule, /min-h-(?:[0-9]|10)\b|\bh-(?:[0-9]|10)\b/);
  assert.doesNotMatch(schedule, /text-xs/);
  const step = read("components/attendance/setup-step.tsx");
  assert.match(step, /flex min-h-11 flex-col items-center justify-center rounded-lg/);
  assert.doesNotMatch(step, /text-\[10px\]|text-xs/);
});

// ---------------------------------------------------------------------------
// Every route has a matching skeleton, with no page-level max width
// ---------------------------------------------------------------------------

test("every attendance route has a loading skeleton at the shell's width", () => {
  for (const path of [
    "app/dashboard/attendance/loading.tsx",
    "app/dashboard/attendance/(record)/[date]/loading.tsx",
    "app/dashboard/attendance/follow-up/loading.tsx",
    "app/dashboard/attendance/follow-up/[date]/loading.tsx",
    "app/dashboard/attendance/follow-up/log/loading.tsx",
    "app/dashboard/attendance/services/loading.tsx",
    "app/dashboard/attendance/setup/loading.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /<SkeletonContainer className="flex w-full flex-col gap-8"/, path);
    assert.doesNotMatch(source, /max-w-(3xl|4xl|5xl|6xl)/, path);
  }
  assert.doesNotMatch(read("app/dashboard/attendance/layout.tsx"), /max-w-3xl/);
});


test("refresh preserves guest flags and isolates drafts by church and account", () => {
  const now = Date.now();
  const draft = parseDraft(JSON.stringify({ version: 1, mode: "names", statuses: { guest: "present" },
    headcount: "", notes: "", savedAt: now, firstTimeGuestIds: ["guest", 42] }), now);
  assert.deepEqual(draft?.firstTimeGuestIds, ["guest"]);
  assert.notEqual(draftKey("2026-09-20", false, "church-a:user"), draftKey("2026-09-20", false, "church-b:user"));
  assert.notEqual(draftKey("2026-09-20", false, "church:user-a"), draftKey("2026-09-20", false, "church:user-b"));
  const wizard = readFileSync("app/dashboard/attendance/(record)/[date]/attendance-wizard.tsx", "utf8");
  assert.match(wizard, /if \(!draftReady \|\| saved\) return/);
});


test("guest messaging belongs to Follow-up, including Sundays with no absentees", () => {
  const summary = read("app/dashboard/attendance/(record)/[date]/attendance-summary.tsx");
  const wizard = read("app/dashboard/attendance/(record)/[date]/attendance-wizard.tsx");
  const followUp = read("app/dashboard/attendance/follow-up/[date]/page.tsx");
  assert.doesNotMatch(summary, /FirstTimeGuestPanel/);
  assert.doesNotMatch(wizard, /FirstTimeGuestPanel/);
  assert.match(summary, /stillToText > 0 \|\| hasGuests/);
  assert.match(wizard, /saved.absent > 0 \|\| hasGuests/);
  assert.match(followUp, /<FirstTimeGuestPanel/);
  assert.match(followUp, /entry.is_first_time_guest && entry.member/);
});

test("guest sends require Follow-up access and only load this church's saved guests", () => {
  const actions = read("app/dashboard/attendance/follow-up/guest-actions.ts");
  assert.match(actions, /featureActionError\("attendance_follow_up", supabase\)/);
  assert.match(actions, /getChurchAuth\(supabase\)/);
  assert.match(actions, /churchId: auth.churchId/);
  for (const name of ["notifyPastorOfFirstTimeGuests", "sendWelcomeTextsToGuests"]) {
    const start = actions.indexOf(`export async function ${name}`);
    const end = actions.indexOf("\nexport async function", start + 1);
    const body = actions.slice(start, end === -1 ? undefined : end);
    assert.match(body, /const context = await resolveGuestContext\(\)/);
    assert.match(body, /if \(!context.ok\) return/);
    assert.match(body, /loadFirstTimeGuests\(\s*context.supabase,\s*context.churchId,/);
  }
  const loader = actions.slice(actions.indexOf("async function loadFirstTimeGuests"));
  assert.equal((loader.match(/\.eq\("church_id", churchId\)/g) ?? []).length, 2);
  assert.match(loader, /\.eq\("record_id", record.id\)/);
  assert.match(loader, /\.in\("member_id", memberIds\)/);
  assert.match(loader, /if \(!row.is_first_time_guest \|\| !row.member_id\) continue/);
});
