"use server";

import { WELCOME_TOUR_SEEN_KEY } from "@/lib/onboarding/welcome-tour";
import { createClient } from "@/lib/supabase/server";

/**
 * Records that this person was offered the welcome walkthrough, whether they
 * started it or chose "Not now". Their own `user_metadata`: a harmless
 * preference, so no service role is needed.
 */
export async function markWelcomeTourSeen(): Promise<{ ok: boolean }> {
  const supabase = createClient();
  const { error } = await supabase.auth.updateUser({
    data: { [WELCOME_TOUR_SEEN_KEY]: new Date().toISOString() },
  });
  if (error) {
    console.error("[welcome-tour] could not save:", error.name);
    return { ok: false };
  }
  // The dashboard reads the flag from the signed session token; reissue it so
  // the card stays gone on the next page.
  await supabase.auth.refreshSession();
  return { ok: true };
}
