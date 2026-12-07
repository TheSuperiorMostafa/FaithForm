import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  livestreamAlertPhones,
  reportLivestreamFailure,
  runLivestreamChecks,
  type LivestreamAlertDeps,
} from "@/lib/operations/livestream-alerts";
import type { RecordPlatformAlertInput } from "@/lib/operations/platform-alerts";
import type { ChurchSmsSender } from "@/lib/sms/church-sender";

type Row = Record<string, unknown>;

/** Applies `eq` filters to canned rows; other filters pass everything through. */
function fakeClient(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      const rows = () => (tables[table] ?? []).filter((row) => filters.every(([k, v]) => row[k] === v));
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "in", "gte", "lte", "limit", "order"]) builder[method] = () => builder;
      builder.eq = (column: string, value: unknown) => { filters.push([column, value]); return builder; };
      builder.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(resolve);
      return builder;
    },
  } as unknown as SupabaseClient;
}

const sender = { gateway: "quo", apiKey: "k", from: "+15550000000", fromNumber: "+15550000000", deviceSid: null, source: "server" } as ChurchSmsSender;

function harness(input: { tables?: Record<string, Row[]>; phones?: string; sender?: ChurchSmsSender | null } = {}) {
  const open = new Set<string>();
  const recorded: RecordPlatformAlertInput[] = [];
  const emails: Array<{ subject: string; idempotencyKey: string; technical?: boolean }> = [];
  const texts: Array<{ phone: string; body: string }> = [];
  const deps: Partial<LivestreamAlertDeps> = {
    client: fakeClient({
      churches: [{ id: "c1", name: "Grace Chapel", timezone: "America/New_York" }],
      ...input.tables,
    }),
    async record(alert) {
      recorded.push(alert);
      const opened = !open.has(alert.dedupeKey);
      open.add(alert.dedupeKey);
      return { id: "a1", opened };
    },
    async sendEmail(email) { emails.push(email); return true; },
    smsSender: () => (input.sender === undefined ? sender : input.sender),
    async sendSms(_sender, phone, body) { texts.push({ phone, body }); return { ok: true, messageId: null, from: null }; },
    alertPhones: () => input.phones,
  };
  return { deps, recorded, emails, texts };
}

const at = new Date("2026-12-06T15:42:00.000Z");

test("a new live-stream incident emails tech support and texts each on-call phone once", async () => {
  const h = harness({ phones: "+15025550101, +15025550102,+15025550101" });
  const first = await reportLivestreamFailure({ churchId: "c1", sessionId: "s1", reason: "video_lost", at }, h.deps);
  assert.deepEqual(first, { opened: true, emailed: true, texted: 2 });
  assert.equal(h.recorded[0].kind, "livestream_failed");
  assert.equal(h.recorded[0].dedupeKey, "c1:livestream:s1");
  assert.equal(h.recorded[0].href, "/admin/churches/c1?tab=alerts");
  assert.equal(h.emails[0].idempotencyKey, "livestream-failed/s1");
  assert.equal(h.emails[0].technical, true);
  assert.match(h.emails[0].subject, /Grace Chapel: live stream stopped unexpectedly at 10:42 AM EST/);
  assert.deepEqual(h.texts.map((t) => t.phone), ["+15025550101", "+15025550102"]);
  assert.match(h.texts[0].body, /^FaithForm: Grace Chapel's live stream stopped unexpectedly at 10:42 AM EST\. https?:\/\/\S+\/admin\/churches\/c1\?tab=alerts$/);

  // The next run sees the same incident still open: nothing is sent again.
  const again = await reportLivestreamFailure({ churchId: "c1", sessionId: "s1", reason: "video_lost", at }, h.deps);
  assert.deepEqual(again, { opened: false, emailed: false, texted: 0 });
  assert.equal(h.emails.length, 1);
  assert.equal(h.texts.length, 2);
});

test("no on-call number or no FaithForm sender skips the text quietly but still emails", async () => {
  for (const setup of [{ phones: undefined }, { phones: "  " }, { phones: "+15025550101", sender: null }]) {
    const h = harness(setup);
    const result = await reportLivestreamFailure({ churchId: "c1", sessionId: "s2", reason: "encoder_lost", at }, h.deps);
    assert.deepEqual(result, { opened: true, emailed: true, texted: 0 });
    assert.equal(h.texts.length, 0);
  }
  assert.deepEqual(livestreamAlertPhones(undefined), []);
});

test("an incident the team already resolved is never reopened or re-sent", async () => {
  const h = harness({
    phones: "+15025550101",
    tables: { platform_alerts: [{ kind: "livestream_failed", dedupe_key: "c1:livestream:s3", status: "resolved" }] },
  });
  const result = await reportLivestreamFailure({ churchId: "c1", sessionId: "s3", reason: "video_lost", at }, h.deps);
  assert.equal(result.skipped, "already_reported");
  assert.equal(h.recorded.length, 0);
  assert.equal(h.emails.length + h.texts.length, 0);
});

test("the sweep alerts on silent video and stalled starts, never on a reported stop", async () => {
  const now = new Date("2026-12-06T16:00:00.000Z");
  const session = (id: string, status: string, createdAt: string) => ({
    id, church_id: "c1", status, live_started_at: createdAt, ingest_started_at: createdAt, created_at: createdAt, updated_at: createdAt,
  });
  const h = harness({
    phones: "+15025550101",
    tables: {
      stream_sessions: [
        session("silent", "live", "2026-12-06T15:00:00.000Z"),
        session("stopped", "live", "2026-12-06T15:10:00.000Z"),
        session("prep", "preparing", "2026-12-06T15:50:00.000Z"),
      ],
    },
  });
  const summary = await runLivestreamChecks({
    now,
    deps: h.deps,
    decide: async ({ liveSince }) =>
      liveSince === "2026-12-06T15:00:00.000Z"
        ? { action: "end", reason: "silent", endsAt: "2026-12-06T15:59:00.000Z" }
        : { action: "end", reason: "stopped", endsAt: "2026-12-06T15:58:00.000Z" },
  });
  assert.equal(summary.ok, true);
  assert.equal(summary.incidents, 2);
  assert.equal(summary.opened, 2);
  assert.deepEqual(h.recorded.map((r) => r.dedupeKey), ["c1:livestream:silent", "c1:livestream:prep"]);
  assert.equal(h.recorded[1].title, "Live stream could not start");
  // Dropped two minutes before the service would have been ended for silence.
  assert.match(h.recorded[0].detail ?? "", /10:57 AM EST/);
});
