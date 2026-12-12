import { getNavBadgeCounts } from "@/lib/dashboard/nav-badges";
import { getFeatureAccess } from "@/lib/features/access";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * The sidebar's "waiting" counts for the signed-in member's own church. Each
 * count is gated on the member's own features and role inside
 * `getNavBadgeCounts`, and only counts leave this route, never rows.
 */
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const access = await getFeatureAccess();
  if (!access) return Response.json({ error: "unauthenticated" }, { status: 401, headers });

  const counts = await getNavBadgeCounts(access, createAdminClient());
  return Response.json({ counts }, { headers });
}
