import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  detectSocialTokens,
  detectStripePayouts,
  detectUndeliveredTexts,
  runFailureDetectors,
  SMS_FAILURE_THRESHOLD,
  type FailureDetectorDeps,
} from "@/lib/operations/failure-detectors";
import type { RecordPlatformAlertInput } from "@/lib/operations/platform-alerts";

const now = new Date("2026-12-06T15:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetMs: number) => new Date(now.getTime() + offsetMs).toISOString();

/** Every chained filter is accepted; each table answers with its canned rows. */
function fakeClient(tables: Record<string, unknown[] | Error>) {
  const reads: string[] = [];
  const client = {
    from(table: string) {
      reads.push(table);
      const answer = tables[table];
      const result = answer instanceof Error
        ? { data: null, error: { message: answer.message } }
        : { data: answer ?? [], error: null };
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "in", "gte", "lte", "not", "or", "limit", "order"]) {
        builder[method] = () => builder;
      }
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
      return builder;
    },
  } as unknown as SupabaseClient;
  return { client, reads };
}

function recorder(open: Set<string> = new Set()) {
  const recorded: RecordPlatformAlertInput[] = [];
  const resolved: Array<{ kind: string; keys: string[] }> = [];
  const deps: FailureDetectorDeps = {
    async record(input) {
      recorded.push(input);
      const opened = !open.has(`${input.kind}/${input.dedupeKey}`);
      open.add(`${input.kind}/${input.dedupeKey}`);
      return { id: `alert-${recorded.length}`, opened };
    },
    async resolve(kind, keys) {
      resolved.push({ kind, keys: [...keys].sort() });
      return 1;
    },
  };
  return { deps, recorded, resolved };
}

test("social detector keys each broken or expiring connection per church and never reads tokens", async () => {
  const { client } = fakeClient({
    church_integrations: [
      { church_id: "c1", provider: "facebook", token_expires_at: iso(3 * DAY), metadata: { page_name: "First" } },
      { church_id: "c2", provider: "facebook", token_expires_at: iso(40 * DAY), metadata: {} },
      { church_id: "c3", provider: "facebook", token_expires_at: null, metadata: { needs_reconnect: true, disconnected_at: iso(-DAY) } },
      { church_id: "c4", provider: "youtube", token_expires_at: null, metadata: { needs_reconnect: true } },
      // Broken so long ago it is abandoned, not news.
      { church_id: "c5", provider: "facebook", token_expires_at: null, metadata: { needs_reconnect: true, disconnected_at: iso(-90 * DAY) } },
    ],
  });
  const alerts = await detectSocialTokens(client, now);
  assert.deepEqual(alerts.map((a) => a.dedupeKey), ["c1:facebook", "c3:facebook", "c4:youtube"]);
  assert.match(alerts[0].title, /expires in 3 days/);
  assert.equal(alerts[0].href, "/admin/churches/c1?tab=integrations");
  assert.equal(alerts[1].title, "Facebook needs to be reconnected");
});

test("payout detector skips accounts still in review and failures a later payout fixed", async () => {
  const { client } = fakeClient({
    giving_stripe_accounts: [
      { id: "a1", church_id: "c1", label: "Main account", status: "restricted", charges_enabled: true, payouts_enabled: false, requirements_due: ["x", "y"] },
      { id: "a2", church_id: "c2", label: "Building", status: "pending", charges_enabled: false, payouts_enabled: false, requirements_due: [] },
    ],
    giving_payouts: [
      { church_id: "c3", stripe_account_id: "acct_1", status: "failed", updated_at: iso(-2 * DAY) },
      { church_id: "c4", stripe_account_id: "acct_2", status: "failed", updated_at: iso(-3 * DAY) },
      { church_id: "c4", stripe_account_id: "acct_2", status: "paid", updated_at: iso(-DAY) },
    ],
  });
  const alerts = await detectStripePayouts(client, now);
  assert.deepEqual(alerts.map((a) => a.dedupeKey), ["c1:stripe-payouts:a1", "c3:payout-failed:acct_1"]);
  assert.match(alerts[0].detail, /2 more items/);
  assert.equal(alerts[0].href, "/admin/churches/c1?tab=giving");
});

test("text detector groups failures per church, ignores bad numbers, and needs a threshold", async () => {
  const failed = (churchId: string, error: string | null = "Provider refused") => ({ church_id: churchId, error });
  const { client } = fakeClient({
    attendance_follow_up_log: [
      failed("c1"), failed("c1"), failed("c1"), failed("c1", "Invalid phone number on file"),
      failed("c2"), failed("c2", "Invalid phone number on file"),
    ],
    staff_notification_jobs: [{ church_id: "c1" }, { church_id: "c2" }],
    email_text_followups: new Error("relation does not exist"),
  });
  const alerts = await detectUndeliveredTexts(client, now);
  assert.equal(SMS_FAILURE_THRESHOLD, 3);
  assert.deepEqual(alerts.map((a) => a.dedupeKey), ["c1:sms"]);
  assert.equal(alerts[0].detail.startsWith("4 texts failed in the last 24 hours"), true);
  assert.doesNotMatch(JSON.stringify(alerts), /\+1|Provider refused/);
});

test("runner records still-failing keys, resolves the rest, and opens each problem only once", async () => {
  const open = new Set<string>();
  const tables = {
    church_integrations: [
      { church_id: "c1", provider: "facebook", token_expires_at: iso(2 * DAY), metadata: {} },
      { church_id: "c2", provider: "google", token_expires_at: null, metadata: { needs_reconnect: true } },
    ],
    giving_stripe_accounts: [],
    giving_payouts: [],
    attendance_follow_up_log: [],
    staff_notification_jobs: [],
    email_text_followups: [],
  };

  const first = recorder(open);
  const summary = await runFailureDetectors({ client: fakeClient(tables).client, now, deps: first.deps });
  assert.equal(summary.ok, true);
  assert.deepEqual(summary.detectors.social_tokens, { ok: true, failing: 1, opened: 1, resolved: 1 });
  assert.deepEqual(summary.detectors.calendar_sync, { ok: true, failing: 1, opened: 1, resolved: 1 });
  assert.deepEqual(
    first.resolved.find((r) => r.kind === "social_token_expiring")?.keys,
    ["c1:facebook"],
  );
  assert.deepEqual(first.resolved.find((r) => r.kind === "calendar_sync_stopped")?.keys, ["c2:google-calendar"]);
  // Nothing failing: resolve runs with no keys, closing every open alert of that kind.
  assert.deepEqual(first.resolved.find((r) => r.kind === "stripe_payout_problem")?.keys, []);

  const second = recorder(open);
  const again = await runFailureDetectors({ client: fakeClient(tables).client, now, deps: second.deps });
  assert.equal(again.detectors.social_tokens.opened, 0, "a still-open problem is not opened twice");
  assert.equal(second.recorded.length, 2);
});

test("a failing query isolates its detector and never resolves that kind", async () => {
  const run = recorder();
  const summary = await runFailureDetectors({
    client: fakeClient({
      church_integrations: new Error("timeout"),
      giving_stripe_accounts: [],
      giving_payouts: [],
      attendance_follow_up_log: [],
      staff_notification_jobs: [],
      email_text_followups: [],
    }).client,
    now,
    deps: run.deps,
  });
  assert.equal(summary.ok, false);
  assert.equal(summary.detectors.social_tokens.ok, false);
  assert.equal(summary.detectors.calendar_sync.ok, false);
  assert.equal(summary.detectors.stripe_payouts.ok, true);
  assert.equal(summary.detectors.sms_undelivered.ok, true);
  const kinds = run.resolved.map((r) => r.kind);
  assert.ok(!kinds.includes("social_token_expiring"));
  assert.ok(!kinds.includes("calendar_sync_stopped"));
  assert.ok(kinds.includes("stripe_payout_problem"));
});
