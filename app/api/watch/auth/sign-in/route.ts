import { NextResponse } from "next/server";
import { z } from "zod";

import { assertRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { watchCallbackUrl } from "@/lib/watch/member";
import { requestOrigin } from "@/lib/watch/request";

/**
 * Emails a member a sign-in link for the watch page. The same FaithForm
 * account as the app: someone new gets one, someone with the app is signed
 * in to theirs. The link returns to the page they were on.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  next: z.string().max(500).default("/"),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const ip = getClientIp(request);
  const rate = await assertRateLimit(`watch-signin:${ip}`, { limit: 5, windowMs: 10 * 60_000 });
  if (!rate.ok) return rateLimitResponse(rate.retryAfterSeconds);
  const perEmail = await assertRateLimit(`watch-signin-email:${parsed.data.email}`, {
    limit: 3,
    windowMs: 10 * 60_000,
  });
  if (!perEmail.ok) return rateLimitResponse(perEmail.retryAfterSeconds);

  const supabase = createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      emailRedirectTo: watchCallbackUrl(requestOrigin(request), parsed.data.next),
      shouldCreateUser: true,
    },
  });
  if (error) {
    const throttled = /rate|seconds|too many/i.test(error.message);
    return NextResponse.json(
      {
        error: throttled
          ? "We just sent you a link. Please wait a minute before asking for another."
          : "We couldn't send your sign-in link. Please try again.",
      },
      { status: throttled ? 429 : 502 },
    );
  }
  return NextResponse.json({ ok: true });
}
