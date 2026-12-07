import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { finishMemberSignIn, safeWatchReturnPath } from "@/lib/watch/member";

/**
 * Where a watch page sign-in link (or Google / Apple) lands. Lives under
 * /api so it works on a church's own domain too, and returns to the page the
 * member came from: same-origin paths only.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeWatchReturnPath(url.searchParams.get("next"));
  const code = url.searchParams.get("code");

  if (code) {
    const supabase = createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      await finishMemberSignIn(data.user.id);
      const target = new URL(next, url.origin);
      target.searchParams.set("signedIn", "1");
      return NextResponse.redirect(target);
    }
  }

  const target = new URL(next, url.origin);
  target.searchParams.set("signIn", "expired");
  return NextResponse.redirect(target);
}
