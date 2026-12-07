import type { SupabaseClient } from "@supabase/supabase-js";

import type { EmailBlock } from "@/lib/email/layout";
import { tryRecordPlatformAlert, type RecordPlatformAlertInput } from "@/lib/operations/platform-alerts";
import { sendInternalSupportEmail } from "@/lib/operations/support-email";
import { getFaithFormSmsSender, type ChurchSmsSender } from "@/lib/sms/church-sender";
import { sendSms, type SendSmsResult } from "@/lib/sms/send-sms";
import { absoluteAppPath } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import type { VideoStopDecision } from "@/lib/stream/video-stop";

/**
 * Urgent alerts when a church's live stream fails without anyone stopping it.
 *
 * A deliberate stop (End service, OBS "Stop Streaming", the paired encoder's
 * stop) is never an incident. What is:
 *  - `video_lost`: the service is live but video stopped arriving and the
 *    relay never reported a stop (the relay, its link or the church's
 *    internet failed);
 *  - `encoder_lost`: the paired encoder's heartbeats stopped without it
 *    reporting a stop;
 *  - `preparation_stalled`: Go live never finished setting up;
 *  - `ended_with_error`: the session itself recorded an error.
 *
 * One incident per broadcast session. The first time it opens, FaithForm's
 * technical support gets an email and the on-call phone(s) in
 * LIVESTREAM_ALERT_PHONE get a text from FaithForm's own number. A session's
 * incident that the team already resolved is never reopened.
 */

export type LivestreamFailureReason = "video_lost" | "encoder_lost" | "preparation_stalled" | "ended_with_error";

/** A broadcast this old is history, not an incident to text anyone about. */
const LOOKBACK_MS = 6 * 60 * 60 * 1000;
/** Go live normally finishes in seconds; this long means it is stuck. */
export const PREPARATION_STALL_MS = 5 * 60 * 1000;
const DEFAULT_TIMEZONE = "America/New_York";

export type LivestreamAlertDeps = {
  client: SupabaseClient;
  record: (input: RecordPlatformAlertInput, client: SupabaseClient) => Promise<{ id: string; opened: boolean } | null>;
  sendEmail: (input: { subject: string; blocks: EmailBlock[]; idempotencyKey: string; technical?: boolean }) => Promise<boolean>;
  smsSender: () => ChurchSmsSender | null;
  sendSms: (sender: ChurchSmsSender, phone: string, body: string) => Promise<SendSmsResult>;
  /** Comma-separated on-call numbers; defaults to LIVESTREAM_ALERT_PHONE. */
  alertPhones: () => string | undefined;
};

function resolveDeps(deps: Partial<LivestreamAlertDeps> = {}): LivestreamAlertDeps {
  return {
    client: deps.client ?? createAdminClient(),
    record: deps.record ?? ((input, client) => tryRecordPlatformAlert(input, client)),
    sendEmail: deps.sendEmail ?? sendInternalSupportEmail,
    smsSender: deps.smsSender ?? getFaithFormSmsSender,
    sendSms: deps.sendSms ?? sendSms,
    alertPhones: deps.alertPhones ?? (() => process.env.LIVESTREAM_ALERT_PHONE),
  };
}

export function livestreamDedupeKey(churchId: string, sessionId: string): string {
  return `${churchId}:livestream:${sessionId}`;
}

export function livestreamAlertPhones(raw: string | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map((value) => value.trim()).filter(Boolean))];
}

function formatWhen(at: Date, timezone: string | null): string {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short" }).format(at);
  try {
    return format(timezone || DEFAULT_TIMEZONE);
  } catch {
    return format(DEFAULT_TIMEZONE);
  }
}

function describe(reason: LivestreamFailureReason, when: string) {
  switch (reason) {
    case "video_lost":
      return {
        title: "Live stream stopped unexpectedly",
        headline: `stopped unexpectedly at ${when}`,
        detail: `Video stopped reaching FaithForm at ${when} and the streaming software never reported a stop. Viewers may have lost the service.`,
      };
    case "encoder_lost":
      return {
        title: "Live stream stopped unexpectedly",
        headline: `stopped unexpectedly at ${when}`,
        detail: `The church's streaming computer lost its connection to FaithForm at ${when} without stopping the stream. Viewers may have lost the service.`,
      };
    case "preparation_stalled":
      return {
        title: "Live stream could not start",
        headline: `got stuck starting at ${when}`,
        detail: `Go live was pressed at ${when} but setting up the broadcast never finished. The church may not be on air.`,
      };
    case "ended_with_error":
      return {
        title: "Live stream ended with an error",
        headline: `ended with an error at ${when}`,
        detail: `The broadcast ended with an error at ${when}.`,
      };
  }
}

export type LivestreamReportResult = {
  opened: boolean;
  emailed: boolean;
  texted: number;
  skipped?: "already_reported" | "not_recorded";
};

/**
 * Records a live-stream incident for one session and, the first time only,
 * emails technical support and texts the on-call phone(s). Never throws.
 */
export async function reportLivestreamFailure(
  input: { churchId: string; sessionId: string; reason: LivestreamFailureReason; at?: Date },
  overrides: Partial<LivestreamAlertDeps> = {},
): Promise<LivestreamReportResult> {
  const none: LivestreamReportResult = { opened: false, emailed: false, texted: 0 };
  try {
    const deps = resolveDeps(overrides);
    const dedupeKey = livestreamDedupeKey(input.churchId, input.sessionId);

    // A resolved incident stays resolved: the cron keeps seeing a session that
    // is still broken, and reopening would text the on-call phone again.
    const existing = await deps.client
      .from("platform_alerts")
      .select("status")
      .eq("kind", "livestream_failed")
      .eq("dedupe_key", dedupeKey)
      .limit(1);
    if (!existing.error && (existing.data ?? []).some((row: { status?: string }) => row.status === "resolved")) {
      return { ...none, skipped: "already_reported" };
    }

    const church = await deps.client
      .from("churches")
      .select("name, timezone")
      .eq("id", input.churchId)
      .maybeSingle();
    const churchName = (church.data?.name as string | undefined)?.trim() || "A church";
    const at = input.at ?? new Date();
    const when = formatWhen(at, (church.data?.timezone as string | undefined) ?? null);
    const text = describe(input.reason, when);
    const href = `/admin/churches/${input.churchId}?tab=alerts`;

    const recorded = await deps.record(
      { churchId: input.churchId, kind: "livestream_failed", dedupeKey, title: text.title, detail: text.detail, href },
      deps.client,
    );
    if (!recorded) return { ...none, skipped: "not_recorded" };
    if (!recorded.opened) return none;

    const link = absoluteAppPath(href);
    const [emailed, texted] = await Promise.all([
      deps.sendEmail({
        subject: `${churchName}: live stream ${text.headline}`,
        technical: true,
        idempotencyKey: `livestream-failed/${input.sessionId}`,
        blocks: [
          { kind: "paragraph", text: text.detail },
          { kind: "detail", label: "Church", value: churchName },
          { kind: "detail", label: "When", value: `${when}, ${at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` },
          { kind: "detail", label: "Broadcast", value: input.sessionId },
          { kind: "button", label: "Open church in admin", url: link },
        ],
      }).catch(() => false),
      textOnCall(deps, `FaithForm: ${churchName}'s live stream ${text.headline}. ${link}`),
    ]);
    return { opened: true, emailed, texted };
  } catch {
    console.error("[livestream alerts] could not report a live stream failure");
    return none;
  }
}

async function textOnCall(deps: LivestreamAlertDeps, body: string): Promise<number> {
  const phones = livestreamAlertPhones(deps.alertPhones());
  if (phones.length === 0) {
    console.warn("[livestream alerts] LIVESTREAM_ALERT_PHONE is not set; no text sent");
    return 0;
  }
  const sender = deps.smsSender();
  if (!sender) {
    console.warn("[livestream alerts] FaithForm's texting number is not configured; no text sent");
    return 0;
  }
  let sent = 0;
  for (const phone of phones) {
    try {
      const result = await deps.sendSms(sender, phone, body);
      if (result.ok) sent += 1;
      else console.error("[livestream alerts] on-call text failed");
    } catch {
      console.error("[livestream alerts] on-call text failed");
    }
  }
  return sent;
}

type SessionRow = {
  id: string;
  church_id: string;
  status: string;
  live_started_at: string | null;
  ingest_started_at: string | null;
  created_at: string;
  updated_at: string;
};

export type LiveSessionDecider = (session: {
  churchId: string;
  status: "live";
  liveSince: string | null;
}, client: SupabaseClient, now: number) => Promise<VideoStopDecision>;

/** The same evidence and rule the stream code uses to end a service whose video stopped. */
const decideLiveSession: LiveSessionDecider = async (session, client, now) => {
  const [{ getPreviewIngestEvidence }, { productionLifecycleDeps }, { decideVideoStop, videoEvidence }, { RELAY_HEARTBEAT_TTL_MS }] =
    await Promise.all([
      import("@/lib/stream/preview-ingest"),
      import("@/lib/stream/recording-runtime"),
      import("@/lib/stream/video-stop"),
      import("@/lib/stream/recording-model"),
    ]);
  const [preview, ingest] = await Promise.all([
    getPreviewIngestEvidence(session.churchId, client, now),
    productionLifecycleDeps(client).repo.getIngestStatus(session.churchId),
  ]);
  const evidence = videoEvidence({ preview, ingest, ingestTtlMs: RELAY_HEARTBEAT_TTL_MS, now });
  return decideVideoStop({ sessionStatus: session.status, liveSince: session.liveSince, ...evidence, now });
};

export type LivestreamCheckSummary = {
  ok: boolean;
  checked: number;
  incidents: number;
  opened: number;
};

/**
 * The every-minute sweep. Catches a live service whose video went silent
 * (before or even if the reconciler ends it), Go live stuck in preparing, and
 * sessions that ended in an error. Recent sessions only.
 */
export async function runLivestreamChecks(input: {
  now?: Date;
  deps?: Partial<LivestreamAlertDeps>;
  decide?: LiveSessionDecider;
} = {}): Promise<LivestreamCheckSummary> {
  const deps = resolveDeps(input.deps);
  const client = deps.client;
  const now = input.now ?? new Date();
  const decide = input.decide ?? decideLiveSession;
  const since = new Date(now.getTime() - LOOKBACK_MS).toISOString();
  const summary: LivestreamCheckSummary = { ok: true, checked: 0, incidents: 0, opened: 0 };
  const columns = "id, church_id, status, live_started_at, ingest_started_at, created_at, updated_at";

  const report = async (row: SessionRow, reason: LivestreamFailureReason, at: Date) => {
    summary.incidents += 1;
    const result = await reportLivestreamFailure({ churchId: row.church_id, sessionId: row.id, reason, at }, deps);
    if (result.opened) summary.opened += 1;
  };

  try {
    const { data, error } = await client
      .from("stream_sessions")
      .select(columns)
      .eq("status", "live")
      .gte("created_at", since)
      .limit(100);
    if (error) throw error;
    for (const row of (data ?? []) as SessionRow[]) {
      summary.checked += 1;
      try {
        const decision = await decide(
          { churchId: row.church_id, status: "live", liveSince: row.live_started_at ?? row.ingest_started_at },
          client,
          now.getTime(),
        );
        // "stopped" is the streaming software saying it stopped: deliberate.
        if (decision.action === "end" && decision.reason === "silent") {
          const { VIDEO_SILENCE_GRACE_MS } = await import("@/lib/stream/video-stop");
          await report(row, "video_lost", new Date(Date.parse(decision.endsAt) - VIDEO_SILENCE_GRACE_MS));
        }
      } catch {
        summary.ok = false;
      }
    }
  } catch {
    console.error("[livestream alerts] live session check failed");
    summary.ok = false;
  }

  try {
    const stalledBefore = new Date(now.getTime() - PREPARATION_STALL_MS).toISOString();
    const { data, error } = await client
      .from("stream_sessions")
      .select(columns)
      .eq("status", "preparing")
      .gte("created_at", since)
      .lte("created_at", stalledBefore)
      .limit(100);
    if (error) throw error;
    for (const row of (data ?? []) as SessionRow[]) {
      summary.checked += 1;
      await report(row, "preparation_stalled", new Date(row.created_at));
    }
  } catch {
    console.error("[livestream alerts] preparation check failed");
    summary.ok = false;
  }

  try {
    const { data, error } = await client
      .from("stream_sessions")
      .select(columns)
      .eq("status", "error")
      .gte("updated_at", since)
      .limit(100);
    if (error) throw error;
    for (const row of (data ?? []) as SessionRow[]) {
      summary.checked += 1;
      await report(row, "ended_with_error", new Date(row.updated_at));
    }
  } catch {
    console.error("[livestream alerts] errored session check failed");
    summary.ok = false;
  }

  return summary;
}
