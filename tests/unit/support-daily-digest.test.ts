import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendDailySupportDigest } from "@/lib/support/daily-digest";

function client(rows: Record<string, unknown>[], fail = false) {
  const filters: unknown[] = [];
  const chain = {
    select: () => chain,
    in: (column: string, values: unknown) => { filters.push([column, values]); return chain; },
    order: () => chain,
    limit: async () => (fail
      ? { data: null, error: new Error("db"), count: null }
      : { data: rows, error: null, count: rows.length }),
  };
  return { db: { from: () => chain } as unknown as SupabaseClient, filters };
}

const now = new Date("2026-12-06T13:00:00.000Z");

test("sends nothing on a day with no open requests", async () => {
  let called = false;
  const result = await sendDailySupportDigest({ client: client([]).db, now, sender: async () => { called = true; return true; } });
  assert.deepEqual(result, { sent: false, reason: "none_open", openTickets: 0 });
  assert.equal(called, false);
});

test("emails open and in-progress requests once per day, urgent first", async () => {
  const f = client([
    { id: "t1", subject: "Can't log in", status: "open", priority: "normal", created_at: "2026-12-01T00:00:00.000Z", churches: { name: "Grace" } },
    { id: "t2", subject: "Giving broken", status: "in_progress", priority: "urgent", created_at: "2026-12-06T09:00:00.000Z", churches: [{ name: "Hope" }] },
  ]);
  let sent: { subject: string; idempotencyKey: string; blocks: { kind: string; items?: string[] }[] } | undefined;
  const result = await sendDailySupportDigest({ client: f.db, now, sender: async (input) => { sent = input as never; return true; } });
  assert.deepEqual(result, { sent: true, reason: "sent", openTickets: 2 });
  assert.deepEqual(f.filters, [["status", ["open", "in_progress"]]]);
  assert.equal(sent?.idempotencyKey, "support-daily-digest/2026-12-06");
  assert.match(sent!.subject, /2 support requests are still open/);
  const list = sent!.blocks.find((b) => b.kind === "list")!.items!;
  assert.match(list[0], /^Hope: Giving broken \[urgent\] \(in progress, opened today\)/);
  assert.match(list[1], /^Grace: Can't log in \(open, open 5 days\)/);
});

test("reports a failed send so the cron can retry with the same key", async () => {
  const f = client([{ id: "t1", subject: "x", status: "open", priority: "low", created_at: null, churches: null }]);
  const result = await sendDailySupportDigest({ client: f.db, now, sender: async () => false });
  assert.deepEqual(result, { sent: false, reason: "send_failed", openTickets: 1 });
});

test("a database error throws instead of reporting zero", async () => {
  await assert.rejects(sendDailySupportDigest({ client: client([], true).db, now, sender: async () => true }));
});
