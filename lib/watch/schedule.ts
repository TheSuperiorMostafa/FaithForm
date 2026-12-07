import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import type { WatchServiceItem } from "@/lib/watch/types";

/**
 * Upcoming services for the watch page's Schedule tab and countdown.
 *
 * Read straight from the church's scheduled services (`stream_events`), the
 * same rows the dashboard's Upcoming tab, Go live and the apps use, so there
 * is one schedule. Weekly services are already stored ten weeks ahead, so no
 * recurrence expansion happens here. Only services the church made public.
 */
export async function listUpcomingWatchServices(
  churchId: string,
  limit = 4,
  client?: SupabaseClient,
): Promise<WatchServiceItem[]> {
  const admin = client ?? createAdminClient();
  const { data, error } = await admin
    .from("stream_events")
    .select("id, title, starts_at, speaker_tags, description")
    .eq("church_id", churchId)
    .eq("status", "scheduled")
    .eq("public_access", true)
    .gte("starts_at", new Date(Date.now() - 5 * 60_000).toISOString())
    .order("starts_at", { ascending: true })
    .limit(limit);
  if (error) return [];
  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: (row.title as string) || "Service",
    startsAt: new Date(row.starts_at as string).toISOString(),
    speaker: ((row.speaker_tags as string[] | null) ?? []).filter(Boolean).join(", ") || null,
    description: (row.description as string | null) ?? null,
  }));
}

export async function getWatchService(
  churchId: string,
  eventId: string,
  client?: SupabaseClient,
): Promise<WatchServiceItem | null> {
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return null;
  const admin = client ?? createAdminClient();
  const { data } = await admin
    .from("stream_events")
    .select("id, title, starts_at, speaker_tags, description, public_access, status")
    .eq("church_id", churchId)
    .eq("id", eventId)
    .maybeSingle();
  if (!data || data.public_access !== true || data.status === "cancelled") return null;
  return {
    id: data.id as string,
    title: (data.title as string) || "Service",
    startsAt: new Date(data.starts_at as string).toISOString(),
    speaker: ((data.speaker_tags as string[] | null) ?? []).filter(Boolean).join(", ") || null,
    description: (data.description as string | null) ?? null,
  };
}

export { buildServiceIcs, DEFAULT_SERVICE_MINUTES, googleCalendarUrl } from "@/lib/watch/calendar";
