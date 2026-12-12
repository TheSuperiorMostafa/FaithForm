import "../support/stub-server-only";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";

import { MemberFormPanel } from "@/components/people/member-form-panel";
import { MemberGroupList, groupTint } from "@/components/people/member-groups";
import {
  NAV_BADGE_SOURCES,
  formatNavBadge,
  getNavBadgeCounts,
  navBadgeLabel,
  navBadgeSourcesFor,
  type NavBadgeSource,
} from "@/lib/dashboard/nav-badges";
import type { FeatureAccess } from "@/lib/features/access";
import { FAMILY_FEATURES } from "@/lib/people/family-access";

Object.assign(globalThis, { React });

const read = (path: string) => readFileSync(path, "utf8");

// ---------------------------------------------------------------------------
// Families: adding one works with People alone
// ---------------------------------------------------------------------------

function actionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, name);
  const next = source.indexOf("\nexport async function ", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

test("family writes accept People or Check-In, matching the Families pages and read policies", () => {
  assert.deepEqual([...FAMILY_FEATURES], ["people", "checkin"]);

  const checkin = read("app/dashboard/checkin/actions.ts");
  for (const name of [
    "createHousehold",
    "updateHousehold",
    "addHouseholdMember",
    "updateHouseholdMember",
    "removeHouseholdMember",
    "addPickupAuthorization",
    "revokePickupAuthorization",
  ]) {
    assert.match(actionBody(checkin, name), /const context = await requireFamilyAdmin\(\);/, name);
  }
  // Still admins only, and the feature rule is the shared one.
  const guard = checkin.slice(checkin.indexOf("async function requireFamilyAdmin"));
  assert.match(guard.slice(0, 600), /await familyFeatureError\(\)/);
  assert.match(guard.slice(0, 600), /if \(!auth\.isAdmin\) return fail\("Only church admins can change this\."\)/);

  // The desk, rooms and pickup codes stay Check-In only.
  for (const name of ["createFamilyAndCheckIn", "rotateCredentials", "updateMemberCareDetails", "createLocation"]) {
    assert.match(actionBody(checkin, name), /const context = await requireAdmin\(\);/, name);
  }
  assert.match(actionBody(checkin, "getHouseholdCredentials"), /await requireStation\(\)/);

  // Families are read under People or Check-In (0110), so the pages and the
  // writes now agree.
  const policies = read("supabase/migrations/0110_feature_scoped_sensitive_reads.sql");
  assert.match(policies, /households_select/);
  assert.match(read("app/dashboard/people/households/page.tsx"), /pageFeatureBlocked\("people"\)/);
});

test("a family page in a church without Check-In does not offer a pickup code it can't show", () => {
  assert.match(read("app/dashboard/people/households/[id]/page.tsx"), /showPickupCode=\{canAccessFeature\(access, "checkin"\)\}/);
  assert.match(read("components/people/household-detail.tsx"), /\{showPickupCode \? \(/);
});

// ---------------------------------------------------------------------------
// Sidebar counts
// ---------------------------------------------------------------------------

function access(allowed: FeatureAccess["allowed"], isAdmin: boolean): FeatureAccess {
  return {
    auth: { churchId: "church-1", isAdmin } as FeatureAccess["auth"],
    flags: {} as FeatureAccess["flags"],
    notices: {} as FeatureAccess["notices"],
    allowed,
  };
}

const fakeAdmin = {} as SupabaseClient;

function source(href: string, count: number | Error, extra: Partial<NavBadgeSource> = {}): NavBadgeSource {
  return {
    href,
    description: href,
    feature: "groups",
    count: () =>
      count instanceof Error
        ? Promise.reject(count)
        : Promise.resolve({ count, error: null }),
    ...extra,
  };
}

test("pending group join requests count on the Groups row, from the same query Groups uses", () => {
  const groups = NAV_BADGE_SOURCES.find((entry) => entry.href === "/dashboard/groups");
  assert.ok(groups);
  assert.equal(groups.feature, "groups");
  assert.notEqual(groups.adminOnly, true);
  const libSource = read("lib/dashboard/nav-badges.ts");
  assert.match(libSource, /from\("group_join_requests"\)/);
  assert.match(libSource, /\.eq\("status", "pending"\)\s*\n\s*\.eq\("groups\.status", "active"\)/);
  assert.match(read("app/dashboard/groups/queries.ts"), /\.eq\("groups\.status", "active"\)/);
});

test("counts are only for members who can open the section and act on it", () => {
  const sources = [
    source("/dashboard/groups", 1),
    source("/dashboard/people", 1, { feature: "people", adminOnly: true }),
  ];
  assert.deepEqual(navBadgeSourcesFor(access(["groups"], false), sources).map((entry) => entry.href), ["/dashboard/groups"]);
  assert.deepEqual(navBadgeSourcesFor(access(["people"], false), sources), []);
  assert.deepEqual(navBadgeSourcesFor(access(["people", "groups"], true), sources).map((entry) => entry.href), [
    "/dashboard/groups",
    "/dashboard/people",
  ]);
});

test("counts add up per row, leave empty rows out, and a failed count is no badge", async () => {
  const counts = await getNavBadgeCounts(
    access(["groups", "people"], true),
    fakeAdmin,
    [
      source("/dashboard/groups", 3),
      source("/dashboard/people", 2, { feature: "people" }),
      source("/dashboard/people", 1, { feature: "people" }),
      source("/dashboard/website", 0, { feature: "people" }),
      source("/dashboard/plans", new Error("offline"), { feature: "people" }),
    ],
  );
  assert.deepEqual(counts, { "/dashboard/groups": 3, "/dashboard/people": 3 });
});

test("the badge reads as a number and is spoken with the row's name", () => {
  assert.equal(formatNavBadge(4), "4");
  assert.equal(formatNavBadge(120), "99+");
  assert.equal(navBadgeLabel("Groups", 2), "Groups, 2 waiting");
  assert.equal(navBadgeLabel("Groups", 0), "Groups");

  const sidebar = read("components/dashboard/sidebar.tsx");
  assert.match(sidebar, /<NavBadge count=\{badge\} corner \/>/);
  assert.match(sidebar, /badge=\{badges\[item\.href\] \?\? 0\}/);
  const shell = read("components/dashboard/dashboard-shell.tsx");
  assert.match(shell, /useNavBadges\(pathname\)/);
  assert.match(shell, /<BottomNav allowedFeatures=\{allowedFeatures\} badges=\{navBadges\} \/>/);
  // Counts only, behind the member's own church and features.
  const route = read("app/api/dashboard/nav-badges/route.ts");
  assert.match(route, /getFeatureAccess\(\)/);
  assert.match(route, /status: 401/);
});

// ---------------------------------------------------------------------------
// People page and person details
// ---------------------------------------------------------------------------

test("the People header has no sentences under it", () => {
  for (const path of ["components/people/people-manager.tsx", "app/dashboard/people/loading.tsx", "app/dashboard/people/page.tsx"]) {
    assert.doesNotMatch(read(path), /PEOPLE_DESCRIPTION/, path);
  }
  assert.doesNotMatch(read("components/people/people-tabs.tsx"), /Everyone in your church\. Tap a name/);
});

const avery = {
  id: "12345678-1234-1234-1234-123456789abc",
  first_name: "Avery",
  last_name: "Lee",
  phone: null,
  email: "avery@example.invalid",
  photo_url: null,
  is_active: true,
  attendance_count: 0,
};

test("on the app is one line at the very bottom of Details", () => {
  const onApp = renderToStaticMarkup(createElement(MemberFormPanel, {
    member: avery as never,
    isAdmin: true,
    showAppStatus: true,
    appConnection: { linkedAt: "2026-03-01T12:00:00Z" },
    onClose() {},
    onSaved() {},
  }));
  const line = onApp.indexOf(">On the app<");
  assert.ok(line > 0);
  assert.ok(line > onApp.indexOf("Save details"), "after the details form");
  assert.ok(line > onApp.indexOf("Deactivate Avery"), "after deactivate, at the very bottom");
  // Not repeated as a badge under the name at the top.
  assert.equal(onApp.split(">On the app<").length, 2);
  assert.doesNotMatch(onApp, /When Avery checks in with the app/);

  const notOnApp = renderToStaticMarkup(createElement(MemberFormPanel, {
    member: avery as never,
    isAdmin: true,
    showAppStatus: true,
    appConnection: null,
    onClose() {},
    onSaved() {},
  }));
  assert.ok(notOnApp.indexOf("Not on the app yet.") > notOnApp.indexOf("Save details"));
  assert.doesNotMatch(notOnApp, /they&#x27;re\s+connected here/);
  assert.match(notOnApp, /href="\/dashboard\/app#find-and-join"/);
});

test("Address and Anniversary have no helper sentences under them", () => {
  const html = renderToStaticMarkup(createElement(MemberFormPanel, {
    member: avery as never,
    isAdmin: true,
    onClose() {},
    onSaved() {},
  }));
  assert.doesNotMatch(html, /Choose the address from the list/);
  assert.doesNotMatch(html, /Search for a place, then choose its address below/);
  assert.doesNotMatch(html, /Wedding anniversary, if they have one/);
  assert.match(html, /id="member-address"/);
  assert.match(html, /id="member-anniversary"/);
});

test("each group is its own box, told apart by its tint", () => {
  const groups = [
    { id: "22222222-2222-4222-8222-222222222222", name: "Prayer", archived: false },
    { id: "33333333-3333-4333-8333-333333333333", name: "Youth", archived: false },
  ];
  const html = renderToStaticMarkup(createElement(MemberGroupList, { groups }));
  assert.equal(html.split("<li>").length - 1, 2);
  assert.match(html, /rounded-xl border-\[1\.5px\]/);
  assert.equal(groupTint(groups[0].id), groupTint(groups[0].id));
  assert.ok(html.includes(groupTint(groups[0].id)) && html.includes(groupTint(groups[1].id)));

  const source = read("components/people/member-groups.tsx");
  const list = source.indexOf("<MemberGroupList groups={result.groups} />");
  const add = source.indexOf("Add to a group");
  assert.ok(list > 0 && add > list, "Add to a group comes after the groups");
  assert.match(source.slice(list, add), /flex justify-end/);
});
