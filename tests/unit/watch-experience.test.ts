import assert from "node:assert/strict";
import test from "node:test";

import {
  appendDraft,
  docToMarkdown,
  docToPlainText,
  EMPTY_DOC,
  isUntouched,
  seedFromSermon,
} from "@/components/watch/notes/notes-doc";
import { buildServiceIcs, googleCalendarUrl } from "@/lib/watch/calendar";
import { resolveInitialTab } from "@/lib/watch/types";
import { safeWatchReturnPath, youtubeEmbedUrl } from "@/lib/watch/urls";

test("sign-in return paths stay on this site", () => {
  assert.equal(safeWatchReturnPath("/live/grace?tab=notes"), "/live/grace?tab=notes");
  assert.equal(safeWatchReturnPath("/live"), "/live");
  for (const hostile of ["https://evil.example/x", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null]) {
    assert.equal(safeWatchReturnPath(hostile), "/", String(hostile));
  }
});

test("only YouTube links become embeds", () => {
  assert.equal(
    youtubeEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&playsinline=1&rel=0",
  );
  assert.match(youtubeEmbedUrl("https://youtu.be/dQw4w9WgXcQ") ?? "", /embed\/dQw4w9WgXcQ/);
  assert.match(youtubeEmbedUrl("https://youtube.com/live/abcdEFGH123") ?? "", /embed\/abcdEFGH123/);
  assert.match(
    youtubeEmbedUrl("https://www.youtube.com/channel/UC1234567890abcdefghij") ?? "",
    /live_stream\?channel=UC1234567890abcdefghij/,
  );
  assert.equal(youtubeEmbedUrl("https://vimeo.com/123"), null);
  assert.equal(youtubeEmbedUrl("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(youtubeEmbedUrl("not a url"), null);
});

test("first tab: Notes when live, Schedule otherwise, unless asked", () => {
  assert.equal(resolveInitialTab(null, "auto", "live"), "notes");
  assert.equal(resolveInitialTab(null, "auto", "replay"), "schedule");
  assert.equal(resolveInitialTab("give", "auto", "live"), "give");
  assert.equal(resolveInitialTab("bible", "pray", "live"), "pray");
});

const service = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Sunday Worship, 10am",
  startsAt: "2026-12-13T15:00:00.000Z",
  speaker: null,
  description: "Advent; week 3",
};

test("calendar file is valid, escaped and in UTC", () => {
  const ics = buildServiceIcs({
    service,
    churchName: "Grace Church",
    watchUrl: "https://faithform.io/live/grace",
    now: new Date("2026-12-06T00:00:00Z"),
  });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART:20261213T150000Z"));
  assert.ok(ics.includes("DTEND:20261213T163000Z"));
  assert.ok(ics.includes("SUMMARY:Sunday Worship\\, 10am · Grace Church"));
  assert.ok(ics.includes(String.raw`Advent\; week 3`));
  for (const line of ics.split("\r\n")) assert.ok(line.length <= 75, line);

  const google = new URL(googleCalendarUrl({ service, churchName: "Grace Church", watchUrl: "https://faithform.io/live/grace" }));
  assert.equal(google.searchParams.get("dates"), "20261213T150000Z/20261213T163000Z");
});

test("notes seed from the outline and export cleanly", () => {
  const seed = seedFromSermon({
    title: "Hope",
    speaker: "Pastor Ann",
    date: null,
    passages: ["Romans 5:1-5"],
    sermonId: null,
    outline: {
      intro: "Hope does not disappoint.",
      points: [{ title: "Peace with God", summary: "", scripture: "Romans 5:1" }],
      application: null,
      closing: null,
    },
  });
  assert.ok(isUntouched(seed, seed));
  const text = docToPlainText(seed);
  assert.match(text, /PEACE WITH GOD/);
  assert.match(docToMarkdown(seed), /### 1\. Peace with God/);
  assert.deepEqual(seedFromSermon(null), EMPTY_DOC);

  const typed = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Grace *matters*", marks: [{ type: "bold" }] }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "point" }] }] }] },
    ],
  };
  assert.equal(docToMarkdown(typed), "**Grace \\*matters\\***\n\n- point");
  assert.equal(docToPlainText(typed), "Grace *matters*\n\n• point");

  const merged = appendDraft(typed, typed);
  assert.equal(merged.content?.length, 2 + 2 + 2);
  assert.equal(merged.content?.[2]?.type, "horizontalRule");
});
