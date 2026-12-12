"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import { saveWatchSettings, youtubeEmbedUrl } from "@/lib/watch/settings";
import type { WatchSettings } from "@/lib/watch/types";

export type WatchSettingsField = "prayerEmail" | "externalGivingUrl" | "youtubeLiveUrl";

export type SaveWatchSettingsResult =
  | { ok: true; settings: WatchSettings }
  | { ok: false; error: string; field?: WatchSettingsField };

const blankToNull = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? null : typeof value === "string" ? value.trim() : value;

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const inputSchema = z.object({
  prayerEmail: z.preprocess(blankToNull, z.string().max(254).email().nullable()),
  prayerRetentionDays: z.number().int().min(7).max(3650),
  notesTemplateEnabled: z.boolean(),
  defaultTab: z.enum(["auto", "pray", "give", "schedule", "notes"]),
  /** Sent back unchanged when the field is hidden (the church gives through FaithForm). */
  externalGivingUrl: z.preprocess(blankToNull, z.string().max(500).nullable()),
  streamSource: z.enum(["faithform", "youtube"]),
  youtubeLiveUrl: z.preprocess(blankToNull, z.string().max(500).nullable()),
});

/** Watch page settings, from Live → Setup → Watch Page Setup. Church admins only. */
export async function saveWatchPageSettings(input: unknown): Promise<SaveWatchSettingsResult> {
  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "Sign in to change your watch page." };

  const featureError = await featureActionError("live_stream");
  if (featureError) return { ok: false, error: featureError };
  if (!auth.isAdmin) return { ok: false, error: "Only church admins can change the watch page." };

  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    if (field === "prayerEmail") {
      return { ok: false, field, error: "Enter an email address like prayer@yourchurch.org, or leave it blank." };
    }
    if (field === "externalGivingUrl" || field === "youtubeLiveUrl") {
      return { ok: false, field, error: "That link is too long. Copy it again and paste it here." };
    }
    return { ok: false, error: "Check your watch page choices and try again." };
  }
  const data = parsed.data;

  if (data.externalGivingUrl && !isHttpsUrl(data.externalGivingUrl)) {
    return {
      ok: false,
      field: "externalGivingUrl",
      error: "Use your giving page's full link, starting with https://",
    };
  }

  if (data.youtubeLiveUrl && (!isHttpsUrl(data.youtubeLiveUrl) || !youtubeEmbedUrl(data.youtubeLiveUrl))) {
    return {
      ok: false,
      field: "youtubeLiveUrl",
      error: "That isn't a YouTube link. Copy the link from your YouTube live video or channel and paste it here.",
    };
  }
  if (data.streamSource === "youtube" && !data.youtubeLiveUrl) {
    return {
      ok: false,
      field: "youtubeLiveUrl",
      error: "Add your YouTube live link, or turn off Stream from YouTube instead.",
    };
  }

  try {
    const settings: WatchSettings = {
      prayerEmail: data.prayerEmail,
      prayerRetentionDays: data.prayerRetentionDays,
      notesTemplateEnabled: data.notesTemplateEnabled,
      defaultTab: data.defaultTab,
      externalGivingUrl: data.externalGivingUrl,
      streamSource: data.streamSource,
      youtubeLiveUrl: data.youtubeLiveUrl,
    };
    await saveWatchSettings(auth.churchId, auth.userId, settings);
    revalidatePath("/dashboard/live-streaming/setup/watch-page");
    return { ok: true, settings };
  } catch (error) {
    return { ok: false, error: toUserError(error, "We couldn't save your watch page settings.") };
  }
}
