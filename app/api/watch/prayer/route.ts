import { NextResponse } from "next/server";

import { isChurchFeatureEnabled } from "@/lib/features/access";
import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { verifyTurnstile } from "@/lib/security/turnstile";
import { getWatchMember } from "@/lib/watch/member";
import { prayerInputSchema, submitPrayerRequest } from "@/lib/watch/prayer";
import { resolveWatchSlug } from "@/lib/watch/request";

/**
 * A prayer request from the watch page.
 *
 * Stored first, then emailed, so a mail outage costs the church a
 * notification and never the request. Rate limited to three per ten minutes
 * per visitor and church. Request text is never logged.
 */
export const dynamic = "force-dynamic";

const RATE_LIMIT = { limit: 3, windowMs: 10 * 60 * 1000 };

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Please try sending that again." }, { status: 400 });
  }

  const parsed = prayerInputSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const message =
      issue?.path[0] === "body"
        ? "Please write your request (up to 2,000 characters)."
        : issue?.path[0] === "email"
          ? issue.message.startsWith("Add") ? issue.message : "Please check your email address."
          : "Please check the form and try again.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // Honeypot filled in: answer as if it worked, store nothing.
  if (parsed.data.website) return NextResponse.json({ ok: true });

  const slug = await resolveWatchSlug(request, parsed.data.slug);
  const church = slug ? await getChurchBySlug(slug) : null;
  if (!church || !(await isChurchFeatureEnabled(church.churchId, "live_stream"))) {
    return NextResponse.json({ error: "Prayer requests aren't available here." }, { status: 404 });
  }

  const ip = getClientIp(request);
  const member = await getWatchMember();
  const rate = await assertRateLimit(
    `watch-prayer:${member?.userId ?? ip}:${church.churchId}`,
    RATE_LIMIT,
  );
  if (!rate.ok) return rateLimitResponse(rate.retryAfterSeconds);

  if (!member && !(await verifyTurnstile(parsed.data.turnstileToken, ip))) {
    return NextResponse.json(
      { error: "Please complete the check and send again." },
      { status: 400 },
    );
  }

  try {
    await submitPrayerRequest({
      church: {
        id: church.churchId,
        name: church.churchName,
        timeZone: church.timeZone ?? "America/New_York",
        logoUrl: church.logoUrl,
        primaryColor: church.givingPrimaryColor,
        accentColor: church.givingAccentColor,
      },
      userId: member?.userId ?? null,
      data: {
        ...parsed.data,
        email: parsed.data.email || member?.email || null,
      },
    });
    return NextResponse.json({ ok: true });
  } catch {
    console.error("[watch] prayer request could not be stored");
    return NextResponse.json(
      { error: "We couldn't send your request. Please try again in a moment." },
      { status: 500 },
    );
  }
}
