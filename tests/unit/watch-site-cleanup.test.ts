import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SermonFeedView } from "@/components/sites/sections/sermon-feed-view";
import { docHighlights, docToMarkdown, docToPlainText, HIGHLIGHT_MARK } from "@/components/watch/notes/notes-doc";
import { PastMessages } from "@/components/watch/past-messages";
import { SETUP_TABS } from "@/components/live-streaming/live-tabs";
import { getRecordingWatchUrl } from "@/lib/site-url";
import { SITE_RECENT_MESSAGES_LIMIT, siteMediaLinksBesideRecordings } from "@/lib/sites/sermon-media";
import type { SermonFeedContent } from "@/types/site";

// The components use the classic JSX runtime under tsx.
Object.assign(globalThis, { React });
const read = (path: string) => readFileSync(path, "utf8");
const mark = [{ type: HIGHLIGHT_MARK }];

test("notes: highlighted words are kept, joined per line, and marked in Markdown", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Grace is " },
          { type: "text", text: "enough", marks: mark },
          { type: "text", text: " for ", marks: mark },
          { type: "text", text: "today", marks: [...mark, { type: "bold" }] },
          { type: "text", text: " and always." },
        ],
      },
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Love one another", marks: mark }] }] }],
      },
    ],
  };
  assert.deepEqual(docHighlights(doc), ["enough for today", "Love one another"]);
  assert.match(docToMarkdown(doc), /==enough==/);
  assert.match(docToMarkdown(doc), /==\*\*today\*\*==/);
  // The plain copy reads as normal text.
  assert.doesNotMatch(docToPlainText(doc), /==/);
  assert.deepEqual(docHighlights({ type: "doc", content: [{ type: "paragraph" }] }), []);
});

test("notes: the editor has a labelled Highlight button and the email lists highlights from the saved note", () => {
  const tab = read("components/watch/notes/notes-tab.tsx");
  assert.match(tab, /NotesHighlight/);
  assert.match(tab, /label="Highlight"\s+showLabel/);
  const route = read("app/api/watch/notes/email/route.ts");
  assert.match(route, /highlights: isDoc\(note\.content\) \? docHighlights\(note\.content\)/);
  assert.match(read("lib/watch/email.ts"), /Your highlights/);
});

test("pray: the tab opens on a Submit prayer request button, and the form opens on the same tab", () => {
  const pray = read("components/watch/panel/pray-tab.tsx");
  assert.match(pray, /if \(!formOpen\)/);
  assert.match(pray, /"Submit prayer request"/);
  assert.match(pray, /Send another prayer request/);
  // Sending closes the form but keeps the thank-you on the prayer tab.
  assert.match(pray, /setSentTo\(visibility\);[\s\S]*setFormOpen\(false\)/);
});

test("setup: Live Feed Setup and Watch Page Setup are separate tabs, each with a loading state", () => {
  assert.deepEqual(SETUP_TABS.map((tab) => tab.label), ["Live Feed Setup", "Watch Page Setup"]);
  const liveFeed = read("app/dashboard/live-streaming/setup/page.tsx");
  assert.doesNotMatch(liveFeed, /WatchPageSettingsCard|WatchLinksCard/);
  const watchPage = read("app/dashboard/live-streaming/setup/watch-page/page.tsx");
  assert.match(watchPage, /WatchPageSettingsCard/);
  assert.match(watchPage, /WatchLinksCard/);
  assert.ok(existsSync("app/dashboard/live-streaming/setup/watch-page/loading.tsx"));
  assert.match(read("app/dashboard/live-streaming/setup/layout.tsx"), /SETUP_TABS/);
});

function sermon(index: number) {
  return {
    id: `item-${index}`,
    title: `Message ${index}`,
    series: null,
    speaker: null,
    date: null,
    videoUrl: null,
    thumbnail: null,
  };
}

function feed(count: number, allHref: string | null): string {
  const content: SermonFeedContent = {
    eyebrow: null,
    headline: { lead: "Latest messages" },
    link: null,
    items: Array.from({ length: count }, (_, index) => sermon(index + 1)),
    emptyMessage: "None yet",
    surface: "ink",
    align: "split",
    allHref,
  };
  return renderToStaticMarkup(
    createElement(SermonFeedView, { content, ctx: { anchor: "sermons" } } as unknown as Parameters<typeof SermonFeedView>[0]),
  );
}

test("websites: the sermon section shows the five newest, then Show all", () => {
  assert.equal(SITE_RECENT_MESSAGES_LIMIT, 5);
  const many = feed(9, "/live/messages?from=website");
  assert.equal(many.match(/class="site-sermon-row"/g)?.length, 5);
  assert.ok(many.includes("Message 5") && !many.includes("Message 6"));
  assert.match(many, /<a class="site-sermon-all" href="\/live\/messages\?from=website">Show all/);
  const few = feed(4, "/live/messages?from=website");
  assert.equal(few.match(/class="site-sermon-row"/g)?.length, 4);
  assert.doesNotMatch(few, /site-sermon-all/);
  assert.match(read("app/sites/[slug]/[[...path]]/page.tsx"), /section\.type === "sermon_feed"[\s\S]*allHref/);
});

test("websites: the full list adds the site's own video links without repeating recordings", () => {
  process.env.NEXT_PUBLIC_SITE_URL ??= "https://app.faithform.test";
  const row = (id: string, videoUrl: string | null, isPublished = true) => ({
    id, title: id, series: null, speaker: null, publishedAt: "2026-10-01", videoUrl, thumbnailUrl: null, isPublished, sortOrder: 0,
  });
  const links = siteMediaLinksBesideRecordings({
    slug: "grace",
    recordingIds: ["rec-1"],
    links: [row("youtube", "https://youtube.example/watch?v=1"), row("draft", "https://youtube.example/2", false), row("dupe", getRecordingWatchUrl("grace", "rec-1"))],
  });
  assert.deepEqual(links.map((link) => link.id), ["youtube"]);

  const html = renderToStaticMarkup(
    createElement(PastMessages, {
      churchName: "Grace",
      timeZone: "America/New_York",
      basePath: "/live",
      recordings: [{
        id: "rec-1", churchId: "c", title: "Sunday service", summary: null, recordedAt: "2026-11-08T15:00:00Z", durationSec: 3600,
        posterUrl: null, seriesName: null, speakers: [], tags: [], listed: true, sourceKind: "file",
      }],
      links: [{ id: "youtube", title: "Older YouTube message", series: null, speaker: null, publishedAt: "2026-10-01", videoUrl: "https://youtube.example/watch?v=1", thumbnailUrl: null }],
      back: { href: "/", label: "Back to the website" },
    }),
  );
  assert.ok(html.indexOf("Sunday service") < html.indexOf("Older YouTube message"));
  assert.match(html, /href="\/live\/watch\/rec-1"/);
  assert.match(html, /href="https:\/\/youtube\.example\/watch\?v=1" target="_blank"/);
  assert.match(html, /Back to the website/);
});
