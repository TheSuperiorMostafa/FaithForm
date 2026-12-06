import { NextResponse } from "next/server";

import { syncGivingToLedger } from "@/lib/finance/giving-sync";
import { queueBillReminders } from "@/lib/finance/bill-reminders";
import { draftBoardPacketIfDue } from "@/lib/finance/board-packet";
import { compareSecret } from "@/lib/security/compare-secret";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Finance's daily job, for each church whose books are set up and whose
 * Finance feature is on:
 *  1. post new gifts, refunds and payouts from Giving into the ledger,
 *  2. queue "bills due soon" reminders for the treasurer,
 *  3. draft last month's board packet once the month has ended.
 * Every step is idempotent, so a retry or a second run in a day is harmless.
 * One church's failure never stops the others.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BUDGET_MS = 270_000;

export async function GET(request: Request) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!compareSecret(provided, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const admin = createAdminClient();

  const [{ data: settings, error: settingsError }, { data: enabled, error: featureError }] = await Promise.all([
    admin.from("finance_settings").select("church_id").not("setup_completed_at", "is", null),
    admin.from("church_features").select("church_id").eq("feature_key", "finance").eq("enabled", true),
  ]);
  // Before migration 0188 is applied there are no Finance tables: nothing to do.
  if (settingsError && (settingsError.code === "42P01" || settingsError.code === "PGRST205")) {
    return NextResponse.json({ ok: true, churches: 0, note: "Finance tables not installed" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (settingsError || featureError) {
    console.error("[finance-daily] church lookup failed", settingsError ?? featureError);
    return NextResponse.json(
      { ok: false, error: "Couldn't list churches. Retry the job." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  // Finance ships off, so a church needs an explicit "on" row.
  const on = new Set((enabled ?? []).map((row) => row.church_id as string));
  const churchIds = (settings ?? []).map((row) => row.church_id as string).filter((id) => on.has(id));

  const { data: churches } = churchIds.length
    ? await admin.from("churches").select("id, timezone").in("id", churchIds)
    : { data: [] as { id: string; timezone: string | null }[] };
  const zones = new Map((churches ?? []).map((c) => [c.id as string, (c.timezone as string | null) || "America/New_York"]));

  const summary = { churches: churchIds.length, posted: 0, reminders: 0, packets: 0, failed: 0, unfinished: 0 };

  for (const churchId of churchIds) {
    if (Date.now() - startedAt > BUDGET_MS) {
      summary.unfinished += 1;
      continue;
    }
    const timeZone = zones.get(churchId) ?? "America/New_York";
    const steps = await Promise.allSettled([
      syncGivingToLedger(admin, churchId, timeZone, { limit: 1000 }),
      queueBillReminders(admin, churchId, timeZone),
    ]);
    const [sync, reminders] = steps;
    if (sync.status === "fulfilled") summary.posted += sync.value.posted;
    if (reminders.status === "fulfilled") summary.reminders += reminders.value;
    let packetFailed = false;
    try {
      // After the sync, so the packet sees last month's final gifts.
      if ((await draftBoardPacketIfDue(admin, churchId, timeZone)) === "created") summary.packets += 1;
    } catch (error) {
      packetFailed = true;
      console.error("[finance-daily] board packet failed", { churchId, error });
    }
    for (const step of steps) {
      if (step.status === "rejected") console.error("[finance-daily] step failed", { churchId, error: step.reason });
    }
    if (packetFailed || steps.some((s) => s.status === "rejected")) summary.failed += 1;
  }

  return NextResponse.json(
    { ok: summary.failed === 0, durationMs: Date.now() - startedAt, ...summary },
    { headers: { "Cache-Control": "no-store" } },
  );
}
