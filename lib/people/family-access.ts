import { canAccessFeature, getFeatureAccess } from "@/lib/features/access";
import type { FeatureKey } from "@/lib/features/catalog";

/**
 * Families live under People (People → Families) and Kids Check-In uses them.
 * Either feature opens them, so a church that manages its roster without
 * Check-In can still make and change families.
 *
 * The Families pages and the family tables' read policies already accept
 * either feature (`households_select`: people OR checkin, 0110). The writes
 * used to accept only Check-In, so in every church with Check-In switched off,
 * "New family" and "Add to a family" failed with "This feature is not enabled
 * for your account." This is the one rule both sides now share.
 */
export const FAMILY_FEATURES = ["people", "checkin"] as const satisfies readonly FeatureKey[];

/** Server-action guard for family writes. Returns an error string, or null when allowed. */
export async function familyFeatureError(): Promise<string | null> {
  const access = await getFeatureAccess();
  if (!access) return "You must be signed in.";
  if (FAMILY_FEATURES.some((key) => canAccessFeature(access, key))) return null;
  return FAMILY_FEATURES.some((key) => access.flags[key])
    ? "You do not have access to this feature."
    : "This feature is not enabled for your account.";
}
