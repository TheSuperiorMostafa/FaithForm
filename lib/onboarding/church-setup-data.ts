import { cache } from "react";

import type { ChurchAuth } from "@/lib/auth/church";
import type { FeatureKey } from "@/lib/features/catalog";
import { getIntegrationStatus } from "@/lib/integrations/tokens";
import {
  brandingProgress,
  churchInfoProgress,
  isFirstChurchAdmin,
  isSelfServeKey,
  planChurchSetup,
  type ChurchSetupKey,
  type ChurchSetupPlan,
  type ChurchSetupSignals,
  type SelfServeKey,
} from "@/lib/onboarding/church-setup-checklist";
import { getChurchProfile } from "@/lib/queries/church-profile";
import { createAdminClientOrNull } from "@/lib/supabase/admin";

/**
 * Server reads for the Church Setup checklist. Every query is scoped by the
 * church id from the caller's verified `ChurchAuth`, and each check fails on
 * its own: an unreadable signal shows that item as not done, it never breaks
 * the dashboard and never claims something is done.
 */

type Admin = NonNullable<ReturnType<typeof createAdminClientOrNull>>;

/** True when this signed-in person is the church's first admin. One indexed read. */
export const isFirstChurchAdminForAuth = cache(async (auth: ChurchAuth): Promise<boolean> => {
  if (!auth.isAdmin || auth.impersonation || !auth.churchId) return false;
  const admin = createAdminClientOrNull();
  if (!admin) return false;
  const [church, invites, earliest] = await Promise.all([
    admin.from("churches").select("created_at").eq("id", auth.churchId).maybeSingle(),
    admin
      .from("church_invites")
      .select("email")
      .eq("church_id", auth.churchId)
      .not("accepted_at", "is", null)
      .limit(10),
    admin
      .from("church_users")
      .select("user_id")
      .eq("church_id", auth.churchId)
      .eq("role", "admin")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  const error = church.error ?? invites.error ?? earliest.error;
  if (error) {
    console.error("[church-setup] first admin check:", error.code ?? "unknown");
    return false;
  }
  return isFirstChurchAdmin({
    isAdmin: auth.isAdmin,
    impersonating: Boolean(auth.impersonation),
    userId: auth.userId,
    userEmail: auth.userEmail,
    acceptedInviteEmails: (invites.data ?? []).map((row) => row.email as string | null),
    earliestAdminUserId: (earliest.data?.user_id as string | undefined) ?? null,
    churchCreatedAt: (church.data?.created_at as string | undefined) ?? null,
  });
});

async function countRows(
  admin: Admin,
  table: string,
  churchId: string,
  filter: { notEqual?: [string, string]; isNull?: string } = {},
): Promise<number | null> {
  let query = admin.from(table).select("id", { count: "exact", head: true }).eq("church_id", churchId);
  if (filter.notEqual) query = query.neq(filter.notEqual[0], filter.notEqual[1]);
  if (filter.isNull) query = query.is(filter.isNull, null);
  const { count, error } = await query;
  if (error) {
    console.error(`[church-setup] ${table} count:`, error.code ?? "unknown");
    return null;
  }
  return count ?? 0;
}

async function readSignals(churchId: string): Promise<ChurchSetupSignals> {
  const admin = createAdminClientOrNull();
  const none = <T>(label: string) => (error: unknown): T | null => {
    console.error(`[church-setup] ${label}:`, error instanceof Error ? error.name : "unknown");
    return null;
  };

  const [profile, integrations, members, groups, teams, policies, site, church] = await Promise.all([
    getChurchProfile(churchId).catch(none<Awaited<ReturnType<typeof getChurchProfile>>>("profile")),
    getIntegrationStatus(churchId).catch(none<Awaited<ReturnType<typeof getIntegrationStatus>>>("integrations")),
    admin ? countRows(admin, "members", churchId) : null,
    admin ? countRows(admin, "groups", churchId, { notEqual: ["status", "deleted"] }) : null,
    admin ? countRows(admin, "teams", churchId, { isNull: "archived_at" }) : null,
    admin ? countRows(admin, "attendance_policies", churchId) : null,
    admin
      ? admin
          .from("site_settings")
          .select("is_published")
          .eq("church_id", churchId)
          .maybeSingle()
          .then(({ data, error }) => (error ? null : Boolean(data?.is_published)))
      : null,
    admin
      ? admin
          .from("churches")
          .select("is_discoverable")
          .eq("id", churchId)
          .maybeSingle()
          .then(({ data, error }) => (error ? null : Boolean(data?.is_discoverable)))
      : null,
  ]);

  const info = profile
    ? churchInfoProgress({
        name: profile.name,
        address: profile.address,
        phone: profile.phone,
        email: profile.email,
        serviceTimeCount: profile.serviceTimes.length,
      })
    : null;
  const branding = profile ? brandingProgress(profile) : null;
  const hasSocialLink = profile
    ? Boolean(profile.facebookUrl || profile.instagramUrl || profile.youtubeUrl || profile.tiktokUrl || profile.xUrl)
    : false;

  const done: Record<ChurchSetupKey, boolean | null> = {
    church_info: info?.done ?? null,
    branding: branding?.done ?? null,
    people: members === null ? null : members > 0,
    groups: groups === null ? null : groups > 0,
    calendar: integrations ? integrations.google.connected || integrations.apple.connected : null,
    communications: integrations
      ? integrations.facebook.connected || integrations.youtube.connected || hasSocialLink
      : hasSocialLink || null,
    attendance_volunteers:
      teams === null && policies === null ? null : (teams ?? 0) > 0 || (policies ?? 0) > 0,
    website: site,
    app: church,
    giving: profile ? profile.stripeChargesEnabled : null,
  };

  return {
    done,
    progress: {
      church_info: info?.progress ?? 0,
      branding: branding?.progress ?? 0,
    },
  };
}

/** The items this church has handed to FaithForm. Empty when unreadable. */
export async function readSetupHelpRequests(churchId: string): Promise<SelfServeKey[]> {
  const admin = createAdminClientOrNull();
  if (!admin) return [];
  const { data, error } = await admin
    .from("church_setup_help_requests")
    .select("item_key")
    .eq("church_id", churchId);
  if (error) {
    // Before migration 0185 lands the table is missing: no item shows as
    // requested, and "Do it for me" reports that it could not save.
    console.error("[church-setup] help requests:", error.code ?? "unknown");
    return [];
  }
  return (data ?? []).map((row) => row.item_key).filter(isSelfServeKey);
}

const loadPlanForRequest = cache(async (churchId: string, featuresKey: string | null): Promise<ChurchSetupPlan> => {
  const allowedFeatures = featuresKey === null ? null : (featuresKey ? (featuresKey.split(",") as FeatureKey[]) : []);
  const [signals, helpRequested] = await Promise.all([readSignals(churchId), readSetupHelpRequests(churchId)]);
  return planChurchSetup({ signals, helpRequested, allowedFeatures });
});

/** The checklist for this church, read once per request (launcher and page share it). */
export function loadChurchSetupPlan(
  churchId: string,
  allowedFeatures: readonly FeatureKey[] | null,
): Promise<ChurchSetupPlan> {
  return loadPlanForRequest(churchId, allowedFeatures === null ? null : [...allowedFeatures].sort().join(","));
}
