import type { SupabaseClient } from "@supabase/supabase-js";

import { isPlatformAlertKind, type PlatformAlert, type PlatformAlertKind } from "@/lib/operations/platform-alert-kinds";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Proactive failure alerts for the FaithForm team (migration 0191).
 *
 * Detectors call `recordPlatformAlert` every time they see a problem. A
 * problem that is still open only bumps its "last seen" time, so the admin
 * church page and the Support queue show one row per problem, not one per
 * cron run. Rows hold short, plain descriptions — never message bodies,
 * tokens, or donor details.
 */

export * from "@/lib/operations/platform-alert-kinds";

export type RecordPlatformAlertInput = {
  churchId: string | null;
  kind: PlatformAlertKind;
  /** Stable per problem, e.g. `${churchId}:facebook`. One open row per key. */
  dedupeKey: string;
  title: string;
  detail?: string | null;
  /** App-relative link for the FaithForm team, e.g. `/admin/churches/<id>?tab=integrations`. */
  href?: string | null;
};

/** Opens a new alert or refreshes the open one. `opened` is true only the first time. */
export async function recordPlatformAlert(
  input: RecordPlatformAlertInput,
  client?: SupabaseClient,
): Promise<{ id: string; opened: boolean }> {
  const admin = client ?? createAdminClient();
  const href = input.href && input.href.startsWith("/") ? input.href.slice(0, 500) : null;
  const { data, error } = await admin.rpc("record_platform_alert", {
    p_church_id: input.churchId,
    p_kind: input.kind,
    p_dedupe_key: input.dedupeKey.slice(0, 200),
    p_title: input.title.slice(0, 200),
    p_detail: input.detail ? input.detail.slice(0, 1000) : null,
    p_href: href,
  });
  if (error) throw new Error("platform_alert_unavailable");
  const row = (Array.isArray(data) ? data[0] : data) as { alert_id?: string; opened?: boolean } | undefined;
  if (!row?.alert_id) throw new Error("platform_alert_unavailable");
  return { id: row.alert_id, opened: row.opened === true };
}

/** Alerts must never break the work that noticed the problem. */
export async function tryRecordPlatformAlert(
  input: RecordPlatformAlertInput,
  client?: SupabaseClient,
): Promise<{ id: string; opened: boolean } | null> {
  try {
    return await recordPlatformAlert(input, client);
  } catch {
    console.error("[platform alerts] Could not record alert:", input.kind);
    return null;
  }
}

/**
 * Closes open alerts of one kind whose problem a detector no longer sees.
 * Only for detector-driven kinds; one-off events (a failed post) stay open
 * until someone on the team resolves them.
 */
export async function resolveClearedPlatformAlerts(
  kind: PlatformAlertKind,
  stillFailingKeys: string[],
  client?: SupabaseClient,
): Promise<number> {
  const admin = client ?? createAdminClient();
  let query = admin
    .from("platform_alerts")
    .update({ status: "resolved", resolved_at: new Date().toISOString() })
    .eq("kind", kind)
    .eq("status", "open");
  if (stillFailingKeys.length) {
    query = query.not("dedupe_key", "in", `(${stillFailingKeys.map((k) => `"${k.replace(/"/g, "")}"`).join(",")})`);
  }
  const { data, error } = await query.select("id");
  if (error) throw new Error("platform_alert_unavailable");
  return data?.length ?? 0;
}

type AlertRow = {
  id: string;
  church_id: string | null;
  kind: string;
  title: string;
  detail: string | null;
  href: string | null;
  status: "open" | "resolved";
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  churches: { name: string | null } | { name: string | null }[] | null;
};

function toAlert(row: AlertRow): PlatformAlert {
  const church = Array.isArray(row.churches) ? row.churches[0] : row.churches;
  return {
    id: row.id,
    churchId: row.church_id,
    churchName: church?.name ?? null,
    kind: isPlatformAlertKind(row.kind) ? row.kind : "receptionist_error",
    title: row.title,
    detail: row.detail,
    href: row.href,
    status: row.status,
    occurrences: row.occurrences,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    resolvedAt: row.resolved_at,
  };
}

/** Server-only read for platform admins. Callers must already have checked admin access. */
export async function listPlatformAlerts(
  input: { churchId?: string; status?: "open" | "resolved" | "all"; limit?: number } = {},
  client?: SupabaseClient,
): Promise<PlatformAlert[]> {
  const admin = client ?? createAdminClient();
  let query = admin
    .from("platform_alerts")
    .select("id, church_id, kind, title, detail, href, status, occurrences, first_seen_at, last_seen_at, resolved_at, churches(name)")
    .order("last_seen_at", { ascending: false })
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));
  if (input.churchId) query = query.eq("church_id", input.churchId);
  const status = input.status ?? "open";
  if (status !== "all") query = query.eq("status", status);
  const { data, error } = await query;
  // A database without 0191 yet shows no alerts rather than breaking admin pages.
  if (error) return [];
  return ((data ?? []) as unknown as AlertRow[]).map(toAlert);
}

export async function resolvePlatformAlert(
  id: string,
  userId: string,
  client?: SupabaseClient,
): Promise<boolean> {
  const admin = client ?? createAdminClient();
  const { data, error } = await admin
    .from("platform_alerts")
    .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: userId })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  if (error) throw new Error("platform_alert_unavailable");
  return (data?.length ?? 0) > 0;
}
