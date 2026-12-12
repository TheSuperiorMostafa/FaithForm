import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  normalizeServiceTitle,
  pickServiceForSermon,
  serviceLocalDate,
  type ServiceCandidate,
} from "@/lib/sermon-builder/service-match";

const TZ = "America/Chicago";
// 10:30am Central on Sunday 14 December 2025.
const sunday: ServiceCandidate = { id: "sun", title: "Sunday Service", starts_at: "2025-12-14T16:30:00Z" };
const wednesday: ServiceCandidate = { id: "wed", title: "Midweek", starts_at: "2025-12-17T00:30:00Z" };

test("a service's day is read in the church's time zone", () => {
  // 6:30pm Central on Tuesday is already Wednesday in UTC.
  assert.equal(serviceLocalDate("2025-12-17T00:30:00Z", TZ), "2025-12-16");
  assert.equal(serviceLocalDate("not a date", TZ), null);
});

test("titles match regardless of case, spacing and punctuation", () => {
  assert.equal(normalizeServiceTitle("  Faith, Over FEAR! "), "faith over fear");
  assert.equal(normalizeServiceTitle("Café"), "cafe");
  assert.equal(normalizeServiceTitle(null), "");
});

test("links the one service on the sermon's date", () => {
  const match = pickServiceForSermon({
    sermonTitle: "Faith over fear",
    sermonDate: "2025-12-14",
    events: [sunday, wednesday],
    timeZone: TZ,
  });
  assert.equal(match?.event.id, "sun");
  assert.equal(match?.reason, "date");
});

test("links by title when the date doesn't pick a service", () => {
  const named: ServiceCandidate = { id: "carols", title: "Carols by Candlelight", starts_at: "2025-12-21T23:00:00Z" };
  const match = pickServiceForSermon({
    sermonTitle: "carols by candlelight",
    sermonDate: null,
    events: [sunday, named],
    timeZone: TZ,
  });
  assert.equal(match?.event.id, "carols");
  assert.equal(match?.reason, "title");
});

test("never guesses between two services on the same day", () => {
  const early: ServiceCandidate = { id: "early", title: "Early service", starts_at: "2025-12-14T15:00:00Z" };
  const match = pickServiceForSermon({
    sermonTitle: "Faith over fear",
    sermonDate: "2025-12-14",
    events: [early, sunday],
    timeZone: TZ,
  });
  assert.equal(match, null);
});

test("a service matching both date and title settles a busy day", () => {
  const early: ServiceCandidate = { id: "early", title: "Early service", starts_at: "2025-12-14T15:00:00Z" };
  const titled: ServiceCandidate = { id: "titled", title: "Faith Over Fear", starts_at: "2025-12-14T17:00:00Z" };
  const match = pickServiceForSermon({
    sermonTitle: "Faith over fear",
    sermonDate: "2025-12-14",
    events: [early, titled],
    timeZone: TZ,
  });
  assert.equal(match?.event.id, "titled");
  assert.equal(match?.reason, "date_and_title");
});

test("a date pointing one way and a title the other links nothing", () => {
  const titled: ServiceCandidate = { id: "titled", title: "Faith Over Fear", starts_at: "2025-12-21T16:30:00Z" };
  const match = pickServiceForSermon({
    sermonTitle: "Faith over fear",
    sermonDate: "2025-12-14",
    events: [sunday, titled],
    timeZone: TZ,
  });
  assert.equal(match, null);
});

test("no date and no matching title links nothing", () => {
  assert.equal(
    pickServiceForSermon({ sermonTitle: "Hope", sermonDate: null, events: [sunday], timeZone: TZ }),
    null,
  );
  assert.equal(
    pickServiceForSermon({ sermonTitle: "", sermonDate: "2025-12-15", events: [sunday], timeZone: TZ }),
    null,
  );
});

test("auto linking runs after slides are shared, and never replaces a link", () => {
  const actions = readFileSync("app/dashboard/sermon-builder/actions.ts", "utf8");
  const share = actions.slice(
    actions.indexOf("export async function sharePresentationInAppAction"),
    actions.indexOf("export async function unsharePresentationInAppAction"),
  );
  assert.match(share, /featureActionError\("live_stream"\)/);
  assert.match(share, /linkSermonSlidesToService\(/);

  const link = readFileSync("lib/sermon-builder/service-auto-link.ts", "utf8");
  // Inserts only: a service that already has slides refuses the row.
  assert.match(link, /\.from\("stream_event_presentations"\)\.insert\(/);
  assert.doesNotMatch(link, /\.upsert\(/);
  assert.doesNotMatch(link, /\.update\(/);
});
