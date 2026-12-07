import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { enabledOAuthProviders, safeWatchReturnPath, watchCallbackUrl } from "@/lib/watch/member";
import { requestOrigin } from "@/lib/watch/request";

/** Starts Google or Apple sign-in, when that provider is switched on. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider");
  const next = safeWatchReturnPath(url.searchParams.get("next"));
  const allowed = enabledOAuthProviders();
  if (provider !== "google" && provider !== "apple") {
    return NextResponse.redirect(new URL(next, url.origin));
  }
  if (!allowed.includes(provider)) {
    return NextResponse.redirect(new URL(next, url.origin));
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: watchCallbackUrl(requestOrigin(request), next) },
  });
  if (error || !data.url) {
    const target = new URL(next, url.origin);
    target.searchParams.set("signIn", "failed");
    return NextResponse.redirect(target);
  }
  return NextResponse.redirect(data.url);
}
