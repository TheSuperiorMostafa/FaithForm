import type { SupabaseClient } from "@supabase/supabase-js";

import { pickServiceForSermon, type ServiceCandidate } from "@/lib/sermon-builder/service-match";
import { createAdminClient } from "@/lib/supabase/admin";

/** How far either side of the sermon's date (or today) a matching service may be. */
const WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ServiceAutoLinkResult =
  | { status: "linked"; eventId: string; title: string; startsAt: string }
  | { status: "skipped" };

/**
 * After a sermon's slides go into the app, links them to their service when
 * that is obvious: if no service has any version of these slides yet, and
 * exactly one scheduled service shares the sermon's date or title (see
 * `pickServiceForSermon`), the slides are linked to it. A sermon someone
 * already linked is left alone, a service that already has other slides is
 * never changed, and an ambiguous match links nothing.
 *
 * Service links are staff data only the service role may write (migration
 * 0097), and the caller has already checked the person is a church admin with
 * Sermons, the app and Live Stream turned on. Never throws: the slides are
 * already shared, so a failed link is logged and skipped.
 */
export async function linkSermonSlidesToService(
  input: { churchId: string; sermonId: string; presentationId: string },
  supabase?: SupabaseClient,
): Promise<ServiceAutoLinkResult> {
  try {
    const db = supabase ?? createAdminClient();

    const { data: versions, error: versionsError } = await db
      .from("sermon_presentation_versions")
      .select("id")
      .eq("church_id", input.churchId)
      .eq("sermon_id", input.sermonId);
    if (versionsError) throw versionsError;
    const versionIds = [
      input.presentationId,
      ...(versions ?? []).map((row) => row.id as string),
    ];
    const { data: existing, error: existingError } = await db
      .from("stream_event_presentations")
      .select("event_id")
      .eq("church_id", input.churchId)
      .in("presentation_id", versionIds)
      .limit(1);
    if (existingError) throw existingError;
    // Someone already chose a service for this sermon: never second-guess it.
    if ((existing ?? []).length > 0) return { status: "skipped" };

    const [{ data: sermon, error: sermonError }, { data: church, error: churchError }] = await Promise.all([
      db
        .from("sermons")
        .select("title, sermon_date")
        .eq("id", input.sermonId)
        .eq("church_id", input.churchId)
        .maybeSingle(),
      db.from("churches").select("timezone").eq("id", input.churchId).maybeSingle(),
    ]);
    if (sermonError) throw sermonError;
    if (churchError) throw churchError;
    if (!sermon) return { status: "skipped" };

    const sermonDate = (sermon.sermon_date as string | null) ?? null;
    const anchor = sermonDate ? Date.parse(`${sermonDate}T12:00:00Z`) : Date.now();
    if (!Number.isFinite(anchor)) return { status: "skipped" };

    const { data: events, error: eventsError } = await db
      .from("stream_events")
      .select("id, title, starts_at")
      .eq("church_id", input.churchId)
      .neq("status", "cancelled")
      .gte("starts_at", new Date(anchor - WINDOW_DAYS * DAY_MS).toISOString())
      .lte("starts_at", new Date(anchor + WINDOW_DAYS * DAY_MS).toISOString())
      .order("starts_at", { ascending: true })
      .limit(500);
    if (eventsError) throw eventsError;

    const match = pickServiceForSermon({
      sermonTitle: sermon.title as string,
      sermonDate,
      events: (events ?? []) as ServiceCandidate[],
      timeZone: (church?.timezone as string | null) || "America/New_York",
    });
    if (!match) return { status: "skipped" };

    // `event_id` is the key, so a service that already has slides (from
    // another sermon) refuses the insert instead of being overwritten.
    const { error: insertError } = await db.from("stream_event_presentations").insert({
      event_id: match.event.id,
      church_id: input.churchId,
      presentation_id: input.presentationId,
    });
    if (insertError) {
      if (insertError.code === "23505") return { status: "skipped" };
      throw insertError;
    }
    return {
      status: "linked",
      eventId: match.event.id,
      title: match.event.title,
      startsAt: match.event.starts_at,
    };
  } catch (error) {
    console.error("[sermon-builder] service auto link skipped", {
      code: (error as { code?: string } | null)?.code,
    });
    return { status: "skipped" };
  }
}
