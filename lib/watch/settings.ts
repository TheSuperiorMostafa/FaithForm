import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_WATCH_SETTINGS,
  isWatchTab,
  type WatchDefaultTab,
  type WatchSettings,
} from "@/lib/watch/types";

type SettingsRow = {
  prayer_email: string | null;
  prayer_retention_days: number | null;
  external_giving_url: string | null;
  default_tab: string | null;
  notes_template_enabled: boolean | null;
  stream_source: string | null;
  youtube_live_url: string | null;
};

const COLUMNS =
  "prayer_email, prayer_retention_days, external_giving_url, default_tab, notes_template_enabled, stream_source, youtube_live_url";

function toSettings(row: SettingsRow | null): WatchSettings {
  if (!row) return { ...DEFAULT_WATCH_SETTINGS };
  const tab = row.default_tab;
  return {
    prayerEmail: row.prayer_email ?? null,
    prayerRetentionDays: row.prayer_retention_days ?? DEFAULT_WATCH_SETTINGS.prayerRetentionDays,
    externalGivingUrl: row.external_giving_url ?? null,
    defaultTab: (tab === "auto" || isWatchTab(tab) ? tab : "auto") as WatchDefaultTab,
    notesTemplateEnabled: row.notes_template_enabled ?? true,
    streamSource: row.stream_source === "youtube" ? "youtube" : "faithform",
    youtubeLiveUrl: row.youtube_live_url ?? null,
  };
}

/**
 * A church's watch page settings. A church that never saved any gets the
 * defaults, and a read failure also falls back to them: the watch page must
 * still play the service when this table is unreachable.
 */
export async function getWatchSettings(
  churchId: string,
  client?: SupabaseClient,
): Promise<WatchSettings> {
  const admin = client ?? createAdminClient();
  const { data, error } = await admin
    .from("church_watch_settings")
    .select(COLUMNS)
    .eq("church_id", churchId)
    .maybeSingle();
  if (error) {
    console.warn("[watch] settings unavailable; using defaults");
    return { ...DEFAULT_WATCH_SETTINGS };
  }
  return toSettings(data as SettingsRow | null);
}

export async function saveWatchSettings(
  churchId: string,
  userId: string,
  settings: WatchSettings,
  client?: SupabaseClient,
): Promise<void> {
  const admin = client ?? createAdminClient();
  const { error } = await admin.from("church_watch_settings").upsert(
    {
      church_id: churchId,
      prayer_email: settings.prayerEmail,
      prayer_retention_days: settings.prayerRetentionDays,
      external_giving_url: settings.externalGivingUrl,
      default_tab: settings.defaultTab,
      notes_template_enabled: settings.notesTemplateEnabled,
      stream_source: settings.streamSource,
      youtube_live_url: settings.youtubeLiveUrl,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    },
    { onConflict: "church_id" },
  );
  if (error) throw new Error("Could not save watch settings.");
}

export { youtubeEmbedUrl } from "@/lib/watch/urls";
