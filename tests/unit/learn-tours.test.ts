import assert from "node:assert/strict";
import test from "node:test";

import { FEATURE_KEYS } from "../../lib/features/catalog";
import { COACH_TOURS, type CoachTour } from "../../lib/onboarding/coach-tours";
import { LEARN_TOURS, WELCOME_TOUR_ID } from "../../lib/onboarding/learn-tours";
import { isHelpTopic } from "../../lib/support/help-topics";

const learn = LEARN_TOURS as readonly CoachTour[];

test("tour ids are unique across every tour, setup and learn", () => {
  const ids = COACH_TOURS.map((tour) => tour.id);
  assert.equal(new Set(ids).size, ids.length, `duplicate tour id in ${ids.join(", ")}`);
  for (const tour of learn) assert.match(tour.id, /^[a-z]+(-[a-z]+)*$/, `${tour.id} is kebab-case`);
});

test("every learn tour is a learn tour with a Help section and real features", () => {
  for (const tour of learn) {
    assert.equal(tour.kind, "learn", tour.id);
    assert.equal(tour.item, undefined, `${tour.id} belongs to no Church Setup row`);
    assert.ok(tour.helpTopic && isHelpTopic(tour.helpTopic), `${tour.id} names a Help section`);
    for (const feature of tour.features ?? []) {
      assert.ok((FEATURE_KEYS as readonly string[]).includes(feature), `${tour.id}: unknown feature ${feature}`);
    }
    assert.ok(tour.title.trim() && tour.summary.trim(), tour.id);
  }
});

test("the welcome tour is for everyone and short; area tours are 3-6 steps", () => {
  const welcome = learn.find((tour) => tour.id === WELCOME_TOUR_ID);
  assert.ok(welcome, "welcome tour exists");
  assert.equal(welcome.features, undefined);
  assert.ok(!welcome.adminOnly);
  assert.ok(welcome.steps.length >= 3 && welcome.steps.length <= 5);
  for (const tour of learn.filter((entry) => entry.id !== WELCOME_TOUR_ID)) {
    assert.ok(tour.steps.length >= 3 && tour.steps.length <= 6, `${tour.id} has ${tour.steps.length} steps`);
  }
});

test("every step's anchor is unique within its tour", () => {
  for (const tour of learn) {
    const targets = tour.steps.map((step) => step.target);
    assert.equal(new Set(targets).size, targets.length, `${tour.id} points at the same button twice`);
  }
});
