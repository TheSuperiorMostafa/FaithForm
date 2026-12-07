import { NextResponse } from "next/server";

import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { redeemAppSessionCode } from "@/lib/watch/member";

/**
 * The FaithForm app's web view opens this first. It trades the app's
 * one-time code for a web session cookie, then lands on the watch page in
 * app mode. A missing, used or expired code still lands on the page, just
 * signed out: watching never depends on signing in.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const slugParam = url.searchParams.get("slug") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const tab = url.searchParams.get("tab");

  const church = /^[a-z0-9-]{1,100}$/i.test(slugParam) ? await getChurchBySlug(slugParam) : null;
  if (!church) return NextResponse.redirect(new URL("/", url.origin));

  const target = new URL(`/live/${church.slug}`, url.origin);
  target.searchParams.set("embed", "app");
  if (tab && /^(pray|give|schedule|notes)$/.test(tab)) target.searchParams.set("tab", tab);

  const rate = await assertRateLimit(`watch-app-session:${getClientIp(request)}`, {
    limit: 30,
    windowMs: 60_000,
  });
  if (rate.ok && code) {
    const redeemed = await redeemAppSessionCode(code);
    if (redeemed && redeemed.churchId !== church.churchId) {
      // Issued for another church: the session is still the member's own,
      // so land on the church the code was for.
      const { data } = await createAdminClient()
        .from("churches")
        .select("slug")
        .eq("id", redeemed.churchId)
        .maybeSingle();
      if (data?.slug) target.pathname = `/live/${data.slug as string}`;
    }
  }

  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
