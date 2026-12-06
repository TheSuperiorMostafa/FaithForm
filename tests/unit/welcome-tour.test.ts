import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { COACH_TOURS, learnToursFor, type CoachTour } from "@/lib/onboarding/coach-tours";
import { WELCOME_TOUR_ID } from "@/lib/onboarding/learn-tours";
import { shouldOfferWelcomeTour, WELCOME_TOUR_SEEN_KEY } from "@/lib/onboarding/welcome-tour";

const now = new Date("2026-12-10T12:00:00Z");
const base = { joinedAt: "2026-12-08T09:00:00Z", userMetadata: {}, impersonating: false, isFirstAdmin: false, now };

test("a new teammate is offered the welcome walkthrough once, in their first month", () => {
  assert.equal(shouldOfferWelcomeTour(base), true);
  assert.equal(shouldOfferWelcomeTour({ ...base, userMetadata: { [WELCOME_TOUR_SEEN_KEY]: "2026-12-09T00:00:00Z" } }), false);
  // On the team before tours existed, or more than 30 days ago.
  assert.equal(shouldOfferWelcomeTour({ ...base, joinedAt: "2026-10-01T00:00:00Z" }), false);
  assert.equal(shouldOfferWelcomeTour({ ...base, now: new Date("2027-01-20T00:00:00Z") }), false);
  // A new church's first admin has Church Setup; a platform admin stepping in gets nothing.
  assert.equal(shouldOfferWelcomeTour({ ...base, isFirstAdmin: true }), false);
  assert.equal(shouldOfferWelcomeTour({ ...base, impersonating: true }), false);
  assert.equal(shouldOfferWelcomeTour({ ...base, joinedAt: null }), false);
});

test("tours are offered only for areas someone can open, admin pages only to admins", () => {
  const learn = (COACH_TOURS as readonly CoachTour[]).filter((tour) => tour.kind === "learn");
  const forNobody = learnToursFor([], { isAdmin: false });
  assert.ok(forNobody.some((tour) => tour.id === WELCOME_TOUR_ID), "everyone gets the welcome tour");
  for (const tour of forNobody) {
    assert.ok(!tour.features?.length && !tour.adminOnly, `${tour.id} needs no feature`);
  }
  const allFeatures = [...new Set(learn.flatMap((tour) => tour.features ?? []))];
  assert.equal(learnToursFor(allFeatures, { isAdmin: true }).length, learn.length);
  for (const tour of learnToursFor(allFeatures, { isAdmin: false })) assert.ok(!tour.adminOnly);
  assert.ok(learnToursFor(["people"], { isAdmin: false }).every((tour) => !tour.features?.length || tour.features.includes("people")));
});

test("Help lists the tours, open topics offer theirs, and Settings links to them", () => {
  const page = readFileSync("app/dashboard/support/page.tsx", "utf8");
  assert.match(page, /learnToursFor\(access\?\.allowed \?\? \[\], \{ isAdmin: auth\.isAdmin \}\)/);
  assert.match(readFileSync("app/dashboard/support/[topic]/page.tsx", "utf8"), /Show me around: \{tour\.title\}/);
  assert.match(readFileSync("components/support/help-tours.tsx", "utf8"), /id="tours"/);
  assert.match(readFileSync("components/settings/settings-skeletons.tsx", "utf8"), /href="\/dashboard\/support#tours"/);
});
