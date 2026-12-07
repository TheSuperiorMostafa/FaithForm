import { NextResponse } from "next/server";

import { DEFAULT_BRAND } from "@/lib/branding/brand-colors";
import { compareSecret } from "@/lib/security/compare-secret";
import { absoluteAppPath } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendServiceReminderEmail } from "@/lib/watch/email";

/**
 * Watch page upkeep, every five minutes:
 *
 *   - sends "Remind me" emails that are due (each reminder at most once:
 *     `sent_at` is claimed before the email goes out);
 *   - deletes prayer requests past each church's retention period, plus
 *     spent app sign-in codes and old reminders.
 */
export const dynamic = "force-dynamic";

const BATCH = 100;

export async function GET(request: Request) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!compareSecret(provided, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const now = new Date().toISOString();
  let sent = 0;

  const { data: due } = await admin
    .from("watch_reminders")
    .select("id, user_id, stream_event_id, church_id")
    .is("sent_at", null)
    .lte("remind_at", now)
    .limit(BATCH);

  for (const reminder of due ?? []) {
    // Claim first, so two overlapping runs never send the same reminder.
    const { data: claimed } = await admin
      .from("watch_reminders")
      .update({ sent_at: now })
      .eq("id", reminder.id)
      .is("sent_at", null)
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    const [{ data: event }, { data: church }, { data: user }] = await Promise.all([
      admin
        .from("stream_events")
        .select("title, starts_at, status, public_access")
        .eq("id", reminder.stream_event_id)
        .maybeSingle(),
      admin
        .from("churches")
        .select("name, slug, timezone, logo_url, giving_primary_color, giving_accent_color")
        .eq("id", reminder.church_id)
        .maybeSingle(),
      admin.auth.admin.getUserById(reminder.user_id as string),
    ]);
    const email = user.user?.email;
    if (!event || !church || !email) continue;
    if (event.status === "cancelled" || event.public_access !== true) continue;
    // A reminder for a service that already finished is no use to anyone.
    if (Date.parse(event.starts_at as string) < Date.now() - 30 * 60_000) continue;

    const whenLabel = new Intl.DateTimeFormat("en-US", {
      timeZone: (church.timezone as string) || "America/New_York",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(event.starts_at as string));

    const ok = await sendServiceReminderEmail({
      churchName: church.name as string,
      brand: {
        name: church.name as string,
        primary: (church.giving_primary_color as string | null) ?? DEFAULT_BRAND.primary,
        accent: (church.giving_accent_color as string | null) ?? DEFAULT_BRAND.accent,
        logoUrl: (church.logo_url as string | null)?.startsWith("https://") ? (church.logo_url as string) : null,
      },
      to: email,
      serviceTitle: (event.title as string) || "Service",
      whenLabel: `at ${whenLabel}`,
      watchUrl: absoluteAppPath(`/live/${church.slug as string}`),
    });
    if (ok) sent += 1;
  }

  const { data: purged, error } = await admin.rpc("purge_expired_prayer_requests");
  if (error) console.error("[watch] prayer retention purge failed");

  return NextResponse.json({ ok: !error, remindersSent: sent, prayerRequestsPurged: Number(purged ?? 0) });
}
