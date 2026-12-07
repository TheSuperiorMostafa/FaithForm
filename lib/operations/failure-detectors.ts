import type { SupabaseClient } from "@supabase/supabase-js";

import {
  resolveClearedPlatformAlerts,
  tryRecordPlatformAlert,
  type PlatformAlertKind,
  type RecordPlatformAlertInput,
} from "@/lib/operations/platform-alerts";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Proactive failure detectors for the FaithForm team (cron, every 15 minutes).
 *
 * Each detector reads state the app already stores and returns the problems
 * it still sees. The runner records each one (an open alert only bumps its
 * "last seen") and then closes alerts of that kind whose problem is gone.
 * A detector whose query fails records nothing and resolves nothing, so a
 * database hiccup never closes real problems.
 *
 * Alerts carry plain descriptions only: never tokens, message bodies, phone
 * numbers, amounts or donor details.
 *
 * Event-driven kinds are recorded where the failure happens instead:
 * failed Facebook posts and Reels and live-stream platform pushes
 * (`social_post_failed`), receptionist call errors (`receptionist_error`) and
 * live-stream drops (`livestream_failed`, see livestream-alerts.ts).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Warn this far ahead of a connection lapsing. */
export const TOKEN_EXPIRY_WARNING_MS = 7 * DAY_MS;
/** A connection broken longer than this is abandoned, not a fresh problem. */
export const STALE_CONNECTION_MS = 30 * DAY_MS;
/** Texts that failed within this window count toward an alert. */
export const SMS_FAILURE_WINDOW_MS = DAY_MS;
/** One or two failures are usually a bad number; this many is a sending problem. */
export const SMS_FAILURE_THRESHOLD = 3;
/** Failed payouts this recent stay alerted until a later payout succeeds. */
export const PAYOUT_FAILURE_WINDOW_MS = 7 * DAY_MS;

export type DetectedAlert = {
  churchId: string;
  dedupeKey: string;
  title: string;
  detail: string;
  href: string;
};

export type DetectorName = "social_tokens" | "calendar_sync" | "stripe_payouts" | "sms_undelivered";

type Detector = {
  name: DetectorName;
  kind: PlatformAlertKind;
  detect: (client: SupabaseClient, now: Date) => Promise<DetectedAlert[]>;
};

export type DetectorSummary = {
  ok: boolean;
  /** Problems seen on this run. */
  failing: number;
  /** Alerts this run opened for the first time. */
  opened: number;
  /** Alerts closed because their problem went away. */
  resolved: number;
};

export type FailureDetectorsSummary = {
  ok: boolean;
  checkedAt: string;
  detectors: Record<DetectorName, DetectorSummary>;
};

export type FailureDetectorDeps = {
  record: (
    input: RecordPlatformAlertInput,
    client: SupabaseClient,
  ) => Promise<{ id: string; opened: boolean } | null>;
  resolve: (kind: PlatformAlertKind, stillFailingKeys: string[], client: SupabaseClient) => Promise<number>;
};

const defaultDeps: FailureDetectorDeps = {
  record: (input, client) => tryRecordPlatformAlert(input, client),
  resolve: (kind, keys, client) => resolveClearedPlatformAlerts(kind, keys, client),
};

export function adminChurchHref(churchId: string, tab: string): string {
  return `/admin/churches/${churchId}?tab=${tab}`;
}

function time(value: unknown): number | null {
  if (typeof value !== "string" || !value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function metadataOf(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A connection flagged broken recently enough to still be worth chasing. */
function brokenRecently(metadata: Record<string, unknown>, now: number): boolean {
  if (metadata.needs_reconnect !== true) return false;
  const since = time(metadata.disconnected_at);
  return since === null || now - since <= STALE_CONNECTION_MS;
}

function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

type IntegrationRow = {
  church_id: string;
  provider: string;
  token_expires_at: string | null;
  metadata: unknown;
};

async function readIntegrations(client: SupabaseClient, providers: string[]): Promise<IntegrationRow[]> {
  // Tokens are never selected: only the expiry and the health metadata.
  const { data, error } = await client
    .from("church_integrations")
    .select("church_id, provider, token_expires_at, metadata")
    .in("provider", providers)
    .limit(5000);
  if (error) throw new Error("integrations_unavailable");
  return (data ?? []) as IntegrationRow[];
}

/** Facebook or YouTube access that has lapsed, or that Facebook will end within a week. */
export async function detectSocialTokens(client: SupabaseClient, now: Date): Promise<DetectedAlert[]> {
  const rows = await readIntegrations(client, ["facebook", "youtube"]);
  const at = now.getTime();
  const alerts: DetectedAlert[] = [];

  for (const row of rows) {
    const metadata = metadataOf(row.metadata);
    const href = adminChurchHref(row.church_id, "integrations");

    if (row.provider === "youtube") {
      if (brokenRecently(metadata, at)) {
        alerts.push({
          churchId: row.church_id,
          dedupeKey: `${row.church_id}:youtube`,
          title: "YouTube needs to be reconnected",
          detail: "FaithForm can no longer stream to the church's YouTube channel. Someone at the church needs to reconnect YouTube in Settings.",
          href,
        });
      }
      continue;
    }

    if (row.provider !== "facebook") continue;
    if (brokenRecently(metadata, at)) {
      alerts.push({
        churchId: row.church_id,
        dedupeKey: `${row.church_id}:facebook`,
        title: "Facebook needs to be reconnected",
        detail: "FaithForm can no longer post or stream to the church's Facebook Page. Someone at the church needs to reconnect Facebook in Settings.",
        href,
      });
      continue;
    }
    if (metadata.needs_reconnect === true) continue;

    const expires = time(row.token_expires_at);
    if (expires === null) continue;
    const left = expires - at;
    if (left > TOKEN_EXPIRY_WARNING_MS || -left > STALE_CONNECTION_MS) continue;
    const days = Math.max(1, Math.ceil(left / DAY_MS));
    alerts.push({
      churchId: row.church_id,
      dedupeKey: `${row.church_id}:facebook`,
      title: left <= 0
        ? "Facebook connection has expired"
        : `Facebook connection expires in ${days} ${days === 1 ? "day" : "days"}`,
      detail: left <= 0
        ? "FaithForm could not renew the Facebook connection, so posts and live streams to Facebook will fail. Someone at the church needs to reconnect Facebook in Settings."
        : `FaithForm could not renew the Facebook connection on its own. Reconnecting Facebook in Settings before ${formatDay(expires)} keeps posts and live streams working.`,
      href,
    });
  }
  return alerts;
}

/**
 * Calendars FaithForm can no longer read. Calendars are read on demand, so
 * no "last synced" time exists; a connection the app flagged as needing a
 * reconnect is the signal that syncing has stopped.
 */
export async function detectCalendarSync(client: SupabaseClient, now: Date): Promise<DetectedAlert[]> {
  const rows = await readIntegrations(client, ["google", "apple"]);
  const at = now.getTime();
  const alerts: DetectedAlert[] = [];
  for (const row of rows) {
    if (!brokenRecently(metadataOf(row.metadata), at)) continue;
    const google = row.provider === "google";
    alerts.push({
      churchId: row.church_id,
      dedupeKey: `${row.church_id}:${google ? "google-calendar" : "icloud-calendar"}`,
      title: google ? "Google Calendar stopped syncing" : "iCloud Calendar stopped syncing",
      detail: `FaithForm can't read the church's ${google ? "Google" : "iCloud"} Calendar, so new events won't show up in announcements. Someone at the church needs to reconnect it in Settings.`,
      href: adminChurchHref(row.church_id, "integrations"),
    });
  }
  return alerts;
}

type StripeAccountRow = {
  id: string;
  church_id: string;
  label: string | null;
  status: string;
  charges_enabled: boolean | null;
  payouts_enabled: boolean | null;
  requirements_due: unknown;
};

type PayoutRow = {
  church_id: string;
  stripe_account_id: string;
  status: string;
  updated_at: string;
};

/**
 * Connected accounts Stripe stopped paying out, and payouts that failed
 * without a later one succeeding. An account still in Stripe's first review
 * (details sent, nothing due, nothing enabled yet) is not a problem.
 */
export async function detectStripePayouts(client: SupabaseClient, now: Date): Promise<DetectedAlert[]> {
  const alerts: DetectedAlert[] = [];

  const accounts = await client
    .from("giving_stripe_accounts")
    .select("id, church_id, label, status, charges_enabled, payouts_enabled, requirements_due")
    .eq("details_submitted", true)
    .eq("payouts_enabled", false)
    .neq("status", "deauthorized")
    .limit(5000);
  if (accounts.error) throw new Error("stripe_accounts_unavailable");
  for (const row of (accounts.data ?? []) as StripeAccountRow[]) {
    if (row.payouts_enabled) continue;
    if (row.status !== "restricted" && !row.charges_enabled) continue;
    const due = Array.isArray(row.requirements_due) ? row.requirements_due.length : 0;
    const label = row.label?.trim() ? `"${row.label.trim().slice(0, 60)}"` : "the church's Stripe account";
    alerts.push({
      churchId: row.church_id,
      dedupeKey: `${row.church_id}:stripe-payouts:${row.id}`,
      title: "Stripe has paused payouts",
      detail: due > 0
        ? `Gifts can't reach the bank for ${label} until the church gives Stripe ${due === 1 ? "one more item" : `${due} more items`} it asked for.`
        : `Stripe turned payouts off for ${label}. The church should check its Stripe dashboard.`,
      href: adminChurchHref(row.church_id, "giving"),
    });
  }

  const since = new Date(now.getTime() - PAYOUT_FAILURE_WINDOW_MS).toISOString();
  const payouts = await client
    .from("giving_payouts")
    .select("church_id, stripe_account_id, status, updated_at")
    .in("status", ["failed", "paid"])
    .gte("updated_at", since)
    .limit(5000);
  if (payouts.error) throw new Error("payouts_unavailable");
  const latest = new Map<string, { failedAt: number | null; paidAt: number | null; churchId: string; account: string }>();
  for (const row of (payouts.data ?? []) as PayoutRow[]) {
    const key = `${row.church_id}:${row.stripe_account_id}`;
    const entry = latest.get(key) ?? { failedAt: null, paidAt: null, churchId: row.church_id, account: row.stripe_account_id };
    const at = time(row.updated_at) ?? 0;
    if (row.status === "failed") entry.failedAt = Math.max(entry.failedAt ?? 0, at);
    else entry.paidAt = Math.max(entry.paidAt ?? 0, at);
    latest.set(key, entry);
  }
  for (const entry of latest.values()) {
    if (entry.failedAt === null || (entry.paidAt !== null && entry.paidAt > entry.failedAt)) continue;
    alerts.push({
      churchId: entry.churchId,
      dedupeKey: `${entry.churchId}:payout-failed:${entry.account}`,
      title: "A payout to the church's bank failed",
      detail: "Stripe could not send a payout to the bank account on file in the last 7 days. The church may need to update its bank details in Stripe.",
      href: adminChurchHref(entry.churchId, "giving"),
    });
  }
  return alerts;
}

/**
 * Texts that failed to send in the last day, counted per church across
 * attendance follow-ups and welcome texts, staff notices, and "we emailed
 * you" follow-up texts. A number the church typed wrong is not a sending
 * problem and is not counted.
 */
export async function detectUndeliveredTexts(client: SupabaseClient, now: Date): Promise<DetectedAlert[]> {
  const since = new Date(now.getTime() - SMS_FAILURE_WINDOW_MS).toISOString();
  const counts = new Map<string, number>();
  const add = (churchId: string) => counts.set(churchId, (counts.get(churchId) ?? 0) + 1);

  // Only church ids and the provider error, which is checked here and never stored.
  const followUps = await client
    .from("attendance_follow_up_log")
    .select("church_id, error")
    .eq("status", "failed")
    .gte("created_at", since)
    .limit(5000);
  if (followUps.error) throw new Error("follow_up_log_unavailable");
  for (const row of (followUps.data ?? []) as Array<{ church_id: string; error: string | null }>) {
    if (row.error && /invalid phone|no phone/i.test(row.error)) continue;
    add(row.church_id);
  }

  const staff = await client
    .from("staff_notification_jobs")
    .select("church_id")
    .eq("channel", "phone")
    .eq("status", "failed")
    .gte("updated_at", since)
    .limit(5000);
  if (staff.error) throw new Error("staff_notifications_unavailable");
  for (const row of (staff.data ?? []) as Array<{ church_id: string }>) add(row.church_id);

  // Added with the alerts migration; tolerated while a database predates it.
  const emailTexts = await client
    .from("email_text_followups")
    .select("church_id")
    .eq("status", "failed")
    .gte("created_at", since)
    .limit(5000);
  if (!emailTexts.error) {
    for (const row of (emailTexts.data ?? []) as Array<{ church_id: string }>) add(row.church_id);
  }

  const alerts: DetectedAlert[] = [];
  for (const [churchId, count] of counts) {
    if (count < SMS_FAILURE_THRESHOLD) continue;
    alerts.push({
      churchId,
      dedupeKey: `${churchId}:sms`,
      title: "Texts are not going through",
      detail: `${count} texts failed in the last 24 hours. The church's texting phone or FaithForm's texting service may need attention.`,
      href: adminChurchHref(churchId, "integrations"),
    });
  }
  return alerts;
}

export const FAILURE_DETECTORS: readonly Detector[] = [
  { name: "social_tokens", kind: "social_token_expiring", detect: detectSocialTokens },
  { name: "calendar_sync", kind: "calendar_sync_stopped", detect: detectCalendarSync },
  { name: "stripe_payouts", kind: "stripe_payout_problem", detect: detectStripePayouts },
  { name: "sms_undelivered", kind: "sms_undelivered", detect: detectUndeliveredTexts },
];

async function runDetector(
  detector: Detector,
  client: SupabaseClient,
  now: Date,
  deps: FailureDetectorDeps,
): Promise<DetectorSummary> {
  const summary: DetectorSummary = { ok: true, failing: 0, opened: 0, resolved: 0 };
  let alerts: DetectedAlert[];
  try {
    alerts = await detector.detect(client, now);
  } catch {
    console.error("[failure detectors] detector failed:", detector.name);
    return { ...summary, ok: false };
  }

  // One alert per key, even if two rows describe the same problem.
  const unique = [...new Map(alerts.map((alert) => [alert.dedupeKey, alert])).values()];
  summary.failing = unique.length;
  let recorded = true;
  for (const alert of unique) {
    const result = await deps.record({ kind: detector.kind, ...alert }, client);
    if (!result) recorded = false;
    else if (result.opened) summary.opened += 1;
  }

  try {
    summary.resolved = await deps.resolve(detector.kind, unique.map((alert) => alert.dedupeKey), client);
  } catch {
    console.error("[failure detectors] could not resolve cleared alerts:", detector.name);
    recorded = false;
  }
  summary.ok = recorded;
  return summary;
}

/** Runs every detector, each isolated from the others' failures. */
export async function runFailureDetectors(input: {
  client?: SupabaseClient;
  now?: Date;
  deps?: Partial<FailureDetectorDeps>;
  detectors?: readonly Detector[];
} = {}): Promise<FailureDetectorsSummary> {
  const client = input.client ?? createAdminClient({ signal: AbortSignal.timeout(45_000) });
  const now = input.now ?? new Date();
  const deps = { ...defaultDeps, ...input.deps };
  const detectors = input.detectors ?? FAILURE_DETECTORS;

  const results = await Promise.all(
    detectors.map(async (detector) => [detector.name, await runDetector(detector, client, now, deps)] as const),
  );
  const summary = Object.fromEntries(results) as Record<DetectorName, DetectorSummary>;
  return {
    ok: results.every(([, result]) => result.ok),
    checkedAt: now.toISOString(),
    detectors: summary,
  };
}
