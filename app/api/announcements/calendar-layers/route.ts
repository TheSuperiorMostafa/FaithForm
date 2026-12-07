import { NextResponse } from "next/server";

import { loadCalendarLayers, validLayerRange } from "@/lib/announcements/calendar-layer-data";
import { getChurchAuth } from "@/lib/auth/church";
import { featureAccessDenied } from "@/lib/features/guard";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Group meetings, service times, birthdays and anniversaries for the Events
 * calendar, one month grid at a time. Each layer is checked against the
 * area it comes from inside `loadCalendarLayers`.
 */
export async function GET(request: Request) {
  const supabase = createClient();
  const auth = await getChurchAuth(supabase);
  if (!auth) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const denied = await featureAccessDenied("announcements", supabase);
  if (denied) return denied;

  const url = new URL(request.url);
  const range = validLayerRange(url.searchParams.get("from"), url.searchParams.get("to"));
  if (!range) {
    return NextResponse.json({ error: "Pick a month to show." }, { status: 400 });
  }

  try {
    const payload = await loadCalendarLayers({ supabase, auth, ...range });
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("calendar layers:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "We couldn't load the rest of your calendar. Please try again." },
      { status: 500 },
    );
  }
}
