import type { SupabaseClient } from "@supabase/supabase-js";

import type { FeatureAccess } from "@/lib/features/access";
import type { FeatureKey } from "@/lib/features/catalog";

/**
 * Counts on the sidebar rows, so something waiting on staff is seen without
 * opening the section. A join request sat unseen for a week because nobody
 * happened to click Groups; the number on the row is the fix.
 *
 * Only things that need a person to act belong here: a request to approve, a
 * question to answer. Activity, totals and "new since you last looked" do not,
 * or the badge stops meaning anything.
 *
 * Each source is one cheap `count` query (`head: true`, no rows returned) on an
 * index the table already has. A source that fails counts as nothing: a badge
 * must never break the dashboard around it.
 */

/** Nav row href → how many things are waiting there. Rows with nothing are absent. */
export type NavBadgeCounts = Record<string, number>;

type CountQuery = PromiseLike<{ count: number | null; error: unknown }>;

export type NavBadgeSource = {
  /** The sidebar row this counts toward (a `NavItem.href`). */
  href: string;
  /** What the count is, for the code reader and the tests. */
  description: string;
  /** The member needs this feature to see the count. */
  feature: FeatureKey;
  /** Church admins only: the member cannot act on it otherwise. */
  adminOnly?: boolean;
  count: (admin: SupabaseClient, churchId: string) => CountQuery;
};

export const NAV_BADGE_SOURCES: NavBadgeSource[] = [
  {
    href: "/dashboard/groups",
    description: "Requests to join a group, waiting for approval",
    feature: "groups",
    // Same query as the Join requests link inside Groups, so the two agree.
    count: (admin, churchId) =>
      admin
        .from("group_join_requests")
        .select("id, groups!inner(status)", { count: "exact", head: true })
        .eq("church_id", churchId)
        .eq("status", "pending")
        .eq("groups.status", "active"),
  },
  {
    href: "/dashboard/people",
    description: "People asking to join the church in the app",
    feature: "people",
    adminOnly: true,
    count: (admin, churchId) =>
      admin
        .from("visitor_church_relationships")
        .select("id", { count: "exact", head: true })
        .eq("church_id", churchId)
        .eq("state", "pending"),
  },
  {
    href: "/dashboard/people",
    description: "App members asking which person in People they are",
    feature: "people",
    adminOnly: true,
    count: (admin, churchId) =>
      admin
        .from("visitor_people_claims")
        .select("id", { count: "exact", head: true })
        .eq("church_id", churchId)
        .in("status", ["pending", "disputed"]),
  },
];

/** The sources this member may see, given their features and role. */
export function navBadgeSourcesFor(
  access: { allowed: FeatureKey[]; auth: { isAdmin: boolean } },
  sources: NavBadgeSource[] = NAV_BADGE_SOURCES,
): NavBadgeSource[] {
  return sources.filter(
    (source) =>
      access.allowed.includes(source.feature) &&
      (!source.adminOnly || access.auth.isAdmin),
  );
}

export async function getNavBadgeCounts(
  access: FeatureAccess,
  admin: SupabaseClient,
  sources: NavBadgeSource[] = NAV_BADGE_SOURCES,
): Promise<NavBadgeCounts> {
  const churchId = access.auth.churchId;
  if (!churchId) return {};

  const visible = navBadgeSourcesFor(access, sources);
  const results = await Promise.all(
    visible.map(async (source) => {
      try {
        const { count, error } = await source.count(admin, churchId);
        return error ? 0 : Math.max(0, count ?? 0);
      } catch {
        return 0;
      }
    }),
  );

  const counts: NavBadgeCounts = {};
  visible.forEach((source, index) => {
    const value = results[index];
    if (value > 0) counts[source.href] = (counts[source.href] ?? 0) + value;
  });
  return counts;
}

/** What the badge shows: the number, capped so it fits the rail. */
export function formatNavBadge(count: number): string {
  return count > 99 ? "99+" : String(count);
}

/** Spoken with the row's name: "Groups, 2 waiting". */
export function navBadgeLabel(label: string, count: number): string {
  return count > 0 ? `${label}, ${count} waiting` : label;
}
