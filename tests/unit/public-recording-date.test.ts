import assert from "node:assert/strict";
import test from "node:test";
import { formatShortDate } from "@/components/watch/format";
import { formatLongDate } from "@/lib/sites/format";

// The watch page's replay subtitle is formatShortDate(recording.recordedAt,
// church.timeZone) (see lib/watch/page-data.ts and components/watch/watch-shell.tsx).
// It must give the same church-local day as the website sermon feed, never the
// server's or the viewer's clock.
test("the public player uses the same church-local date as its website sermon feed", () => {
  const recordedAt = "2026-11-13T03:11:00Z";
  for (const [zone, expected, unexpected] of [
    ["America/New_York", "Nov 12, 2026", "Nov 13, 2026"],
    ["Asia/Tokyo", "Nov 13, 2026", "Nov 12, 2026"],
  ]) {
    const shown = formatShortDate(recordedAt, zone);
    assert.equal(shown, expected, zone);
    assert.notEqual(shown, unexpected, zone);
    assert.equal(shown, formatLongDate(recordedAt, zone), `${zone}: matches the website feed`);
  }
});
