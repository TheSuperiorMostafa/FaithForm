import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

import { helpHrefForPath, helpTopicForPath } from "@/lib/support/help-topics";

test("the top bar's Help opens the section for the page you are on", () => {
  assert.equal(
    helpHrefForPath("/dashboard/live-streaming/recordings"),
    "/dashboard/support?topic=live-streaming&from=%2Fdashboard%2Flive-streaming%2Frecordings#live-streaming",
  );
  assert.equal(helpTopicForPath("/dashboard/giving/funds"), "online-giving");
  assert.equal(helpTopicForPath("/dashboard/groups/messages"), "communications");
  assert.equal(helpTopicForPath("/dashboard/groups"), "volunteers-groups");
  assert.equal(helpTopicForPath("/dashboard/settings"), "account-settings");
  assert.equal(helpTopicForPath("/dashboard/people-other"), null);
  assert.equal(helpHrefForPath("/dashboard"), "/dashboard/support");
});

test("every mapped page exists", () => {
  for (const path of [
    "church-setup", "people", "announcements", "attendance", "checkin", "groups", "groups/(sections)/messages", "website/inbox",
    "website", "app", "live-streaming", "clips", "giving", "plans", "sermon-builder", "lesson-builder",
    "transcripts", "library", "media", "voice-assistant", "call-log", "settings",
  ]) {
    assert.ok(existsSync(`app/dashboard/${path}`), path);
  }
});
