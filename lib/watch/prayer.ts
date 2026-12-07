import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { ChurchAuth } from "@/lib/auth/church";
import { DEFAULT_BRAND } from "@/lib/branding/brand-colors";
import { absoluteAppPath } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendPrayerRequestEmail } from "@/lib/watch/email";
import { getWatchSettings } from "@/lib/watch/settings";
import { PRAYER_BODY_MAX } from "@/lib/watch/types";

/**
 * Prayer requests from the watch page.
 *
 * Pastoral data. The table is closed to every client role: requests are
 * written only by the rate-limited public route, and read or changed only
 * here, after `canReadPrayerRequests` has passed. Request text never goes
 * into a URL, a log line or an analytics event.
 */

export const PRAYER_STATUSES = ["new", "praying", "followed_up", "closed"] as const;
export type PrayerStatus = (typeof PRAYER_STATUSES)[number];

export const prayerInputSchema = z
  .object({
    slug: z.string().trim().min(1).max(100),
    name: z.string().trim().max(120).optional().nullable(),
    email: z.string().trim().max(254).email().optional().nullable().or(z.literal("")),
    phone: z.string().trim().max(40).optional().nullable(),
    body: z.string().trim().min(1).max(PRAYER_BODY_MAX),
    visibility: z.enum(["prayer_team", "pastor_only"]).default("prayer_team"),
    wantsContact: z.boolean().default(false),
    streamEventId: z.string().uuid().optional().nullable(),
    recordingId: z.string().uuid().optional().nullable(),
    /** Honeypot: people never fill this in. */
    website: z.string().optional().nullable(),
    turnstileToken: z.string().max(4096).optional().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.wantsContact && !value.email && !value.phone?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "Add an email or phone number so someone can get in touch.",
      });
    }
  });

export type PrayerInput = z.infer<typeof prayerInputSchema>;

/**
 * Church admins, and team members granted the pastor-only Follow-up
 * permission. Everyone else on the team never sees a prayer request.
 */
export function canReadPrayerRequests(auth: Pick<ChurchAuth, "isAdmin" | "featurePermissions">): boolean {
  return auth.isAdmin || auth.featurePermissions.includes("attendance_follow_up");
}

async function prayerRecipient(churchId: string, admin: SupabaseClient): Promise<string | null> {
  const settings = await getWatchSettings(churchId, admin);
  if (settings.prayerEmail) return settings.prayerEmail;
  const [{ data: church }, { data: site }] = await Promise.all([
    admin.from("churches").select("email").eq("id", churchId).maybeSingle(),
    admin.from("site_settings").select("contact_email").eq("church_id", churchId).maybeSingle(),
  ]);
  return (
    (church?.email as string | null)?.trim() ||
    (site?.contact_email as string | null)?.trim() ||
    null
  );
}

function serviceLabel(iso: string | null, timeZone: string): string {
  const date = iso ? new Date(iso) : new Date();
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

/**
 * Stores the request, then emails it. The stored row is what matters: a
 * failed email leaves `emailed_at` empty and the request still waits in the
 * dashboard inbox.
 */
export async function submitPrayerRequest(input: {
  church: {
    id: string;
    name: string;
    timeZone: string;
    logoUrl: string | null;
    primaryColor: string | null;
    accentColor: string | null;
  };
  userId: string | null;
  data: PrayerInput;
}): Promise<{ id: string; emailed: boolean }> {
  const admin = createAdminClient();
  const { data } = input;

  // Only attach a service or recording that belongs to this church.
  let streamEventId: string | null = null;
  let serviceStartsAt: string | null = null;
  if (data.streamEventId) {
    const { data: event } = await admin
      .from("stream_events")
      .select("id, starts_at")
      .eq("id", data.streamEventId)
      .eq("church_id", input.church.id)
      .maybeSingle();
    streamEventId = (event?.id as string | undefined) ?? null;
    serviceStartsAt = (event?.starts_at as string | undefined) ?? null;
  }
  let recordingId: string | null = null;
  if (data.recordingId) {
    const { data: recording } = await admin
      .from("stream_recordings")
      .select("id")
      .eq("id", data.recordingId)
      .eq("church_id", input.church.id)
      .maybeSingle();
    recordingId = (recording?.id as string | undefined) ?? null;
  }

  const email = data.email?.trim() || null;
  const phone = data.phone?.trim() || null;
  const name = data.name?.trim() || null;

  const { data: row, error } = await admin
    .from("prayer_requests")
    .insert({
      church_id: input.church.id,
      stream_event_id: streamEventId,
      recording_id: recordingId,
      user_id: input.userId,
      name,
      email,
      phone,
      body: data.body,
      visibility: data.visibility,
      wants_contact: data.wantsContact,
    })
    .select("id")
    .single();
  if (error || !row) throw new Error("prayer_insert_failed");

  const recipient = await prayerRecipient(input.church.id, admin);
  let emailed = false;
  if (recipient) {
    emailed = await sendPrayerRequestEmail({
      churchName: input.church.name,
      brand: {
        name: input.church.name,
        primary: input.church.primaryColor ?? DEFAULT_BRAND.primary,
        accent: input.church.accentColor ?? DEFAULT_BRAND.accent,
        logoUrl: input.church.logoUrl?.startsWith("https://") ? input.church.logoUrl : null,
      },
      recipient,
      name,
      email,
      phone,
      body: data.body,
      visibility: data.visibility,
      wantsContact: data.wantsContact,
      serviceLabel: serviceLabel(serviceStartsAt, input.church.timeZone),
      inboxUrl: absoluteAppPath("/dashboard/people/prayer"),
    });
    if (emailed) {
      await admin
        .from("prayer_requests")
        .update({ emailed_at: new Date().toISOString() })
        .eq("id", row.id);
    }
  }

  return { id: row.id as string, emailed };
}

export type PrayerRequestRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  body: string;
  visibility: "prayer_team" | "pastor_only";
  wantsContact: boolean;
  status: PrayerStatus;
  emailedAt: string | null;
  createdAt: string;
  serviceTitle: string | null;
};

export async function listPrayerRequests(
  churchId: string,
  options: { status?: PrayerStatus | "open" | "all"; limit?: number } = {},
): Promise<PrayerRequestRow[]> {
  const admin = createAdminClient();
  let query = admin
    .from("prayer_requests")
    .select(
      "id, name, email, phone, body, visibility, wants_contact, status, emailed_at, created_at, stream_events(title)",
    )
    .eq("church_id", churchId)
    .order("created_at", { ascending: false })
    .limit(options.limit ?? 200);
  const status = options.status ?? "open";
  if (status === "open") query = query.neq("status", "closed");
  else if (status !== "all") query = query.eq("status", status);

  const { data, error } = await query;
  if (error) throw new Error("prayer_list_failed");
  return (data ?? []).map((row) => {
    const event = row.stream_events as { title?: string } | { title?: string }[] | null;
    const title = Array.isArray(event) ? event[0]?.title : event?.title;
    return {
      id: row.id as string,
      name: (row.name as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      phone: (row.phone as string | null) ?? null,
      body: row.body as string,
      visibility: row.visibility as PrayerRequestRow["visibility"],
      wantsContact: Boolean(row.wants_contact),
      status: row.status as PrayerStatus,
      emailedAt: (row.emailed_at as string | null) ?? null,
      createdAt: row.created_at as string,
      serviceTitle: title ?? null,
    };
  });
}

export async function countPrayerRequests(
  churchId: string,
  options: { since?: string; status?: "new" } = {},
): Promise<number> {
  let query = createAdminClient()
    .from("prayer_requests")
    .select("id", { count: "exact", head: true })
    .eq("church_id", churchId);
  if (options.since) query = query.gte("created_at", options.since);
  if (options.status) query = query.eq("status", options.status);
  const { count } = await query;
  return count ?? 0;
}

export async function updatePrayerStatus(input: {
  churchId: string;
  requestId: string;
  status: PrayerStatus;
  userId: string;
}): Promise<PrayerStatus | null> {
  const admin = createAdminClient();
  const { data: before } = await admin
    .from("prayer_requests")
    .select("status")
    .eq("id", input.requestId)
    .eq("church_id", input.churchId)
    .maybeSingle();
  if (!before) return null;
  const { error } = await admin
    .from("prayer_requests")
    .update({
      status: input.status,
      status_updated_at: new Date().toISOString(),
      status_updated_by: input.userId,
    })
    .eq("id", input.requestId)
    .eq("church_id", input.churchId);
  if (error) throw new Error("prayer_update_failed");
  return before.status as PrayerStatus;
}
