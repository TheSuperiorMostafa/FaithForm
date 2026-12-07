import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { isChurchFeatureEnabled } from "@/lib/features/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { countPrayerRequests } from "@/lib/watch/prayer";

/**
 * What Live → Setup shows beside the watch page settings: where prayer
 * requests fall back to, whether the church takes gifts through FaithForm,
 * and three counts for the last 30 days.
 *
 * Reads with the service role because prayer requests and other members'
 * notes are closed to staff clients. Only counts and sums leave here: never a
 * prayer request's text or a note's content.
 */

export type WatchPageStats = {
  prayerRequests: number;
  /** Null when the church doesn't have Giving turned on. */
  givenCents: number | null;
  noteTakers: number;
};

export type WatchSetupContext = {
  churchEmail: string | null;
  givingEnabled: boolean;
  /** Gifts on the watch page go through FaithForm Giving (no external link). */
  usesFaithFormGiving: boolean;
  stats: WatchPageStats;
};

const PAGE = 1000;
/** A ceiling so an unusually busy church can't turn the page into a long scan. */
const MAX_ROWS = 50_000;

async function sumWatchGifts(admin: SupabaseClient, churchId: string, since: string): Promise<number> {
  let total = 0;
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await admin
      .from("giving_donations")
      .select("amount_cents")
      .eq("church_id", churchId)
      .eq("status", "succeeded")
      .eq("metadata->>source", "watch")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error("watch_gift_sum_failed");
    const rows = (data ?? []) as { amount_cents: number | null }[];
    for (const row of rows) total += row.amount_cents ?? 0;
    if (rows.length < PAGE) break;
  }
  return total;
}

async function countNoteTakers(admin: SupabaseClient, churchId: string, since: string): Promise<number> {
  const people = new Set<string>();
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    // Only who, never what: the note's text is not selected.
    const { data, error } = await admin
      .from("watch_notes")
      .select("user_id")
      .eq("church_id", churchId)
      .gte("updated_at", since)
      .order("updated_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error("watch_note_count_failed");
    const rows = (data ?? []) as { user_id: string }[];
    for (const row of rows) people.add(row.user_id);
    if (rows.length < PAGE) break;
  }
  return people.size;
}

export async function getWatchSetupContext(churchId: string): Promise<WatchSetupContext> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [churchResult, givingEnabled, prayerRequests, noteTakers] = await Promise.all([
    admin
      .from("churches")
      .select("email, stripe_charges_enabled, stripe_account_id")
      .eq("id", churchId)
      .maybeSingle(),
    isChurchFeatureEnabled(churchId, "giving"),
    countPrayerRequests(churchId, { since }),
    countNoteTakers(admin, churchId, since).catch(() => 0),
  ]);

  const church = churchResult.data as
    | { email: string | null; stripe_charges_enabled: boolean | null; stripe_account_id: string | null }
    | null;
  const givenCents = givingEnabled
    ? await sumWatchGifts(admin, churchId, since).catch(() => 0)
    : null;

  return {
    churchEmail: church?.email?.trim() || null,
    givingEnabled,
    // The same test the watch page uses to show FaithForm's own Give tab.
    usesFaithFormGiving: Boolean(givingEnabled && church?.stripe_charges_enabled && church?.stripe_account_id),
    stats: { prayerRequests, givenCents, noteTakers },
  };
}
