import { NextResponse } from "next/server";
import { z } from "zod";

import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getWatchService } from "@/lib/watch/schedule";
import { resolveWatchSlug } from "@/lib/watch/request";

/**
 * "Remind me" for one upcoming service: an email fifteen minutes before it
 * starts, sent by the watch maintenance job. Signed-in members only.
 *
 * POST   { slug, eventId }  → { remindAt }
 * DELETE { slug, eventId }  → { ok }
 */
export const dynamic = "force-dynamic";

const REMIND_BEFORE_MS = 15 * 60_000;
const schema = z.object({ slug: z.string().trim().min(1).max(100), eventId: z.string().uuid() });

async function resolve(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return { error: NextResponse.json({ error: "Please try again." }, { status: 400 }) };
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: NextResponse.json({ error: "Please log in." }, { status: 401 }) };
  const slug = await resolveWatchSlug(request, parsed.data.slug);
  const church = slug ? await getChurchBySlug(slug) : null;
  const service = church ? await getWatchService(church.churchId, parsed.data.eventId) : null;
  if (!church || !service) return { error: NextResponse.json({ error: "That service isn't scheduled." }, { status: 404 }) };
  return { userId: data.user.id, church, service };
}

export async function POST(request: Request) {
  const resolved = await resolve(request);
  if ("error" in resolved) return resolved.error;
  const rate = await assertRateLimit(`watch-remind:${resolved.userId}`, { limit: 20, windowMs: 60 * 60_000 });
  if (!rate.ok) return rateLimitResponse(rate.retryAfterSeconds);

  const startsAt = Date.parse(resolved.service.startsAt);
  if (startsAt <= Date.now()) {
    return NextResponse.json({ error: "This service has already started." }, { status: 409 });
  }
  const remindAt = new Date(Math.max(Date.now(), startsAt - REMIND_BEFORE_MS)).toISOString();
  const { error } = await createAdminClient().from("watch_reminders").upsert(
    {
      church_id: resolved.church.churchId,
      stream_event_id: resolved.service.id,
      user_id: resolved.userId,
      remind_at: remindAt,
      sent_at: null,
    },
    { onConflict: "stream_event_id,user_id" },
  );
  if (error) return NextResponse.json({ error: "We couldn't set your reminder." }, { status: 500 });
  return NextResponse.json({ remindAt });
}

export async function DELETE(request: Request) {
  const resolved = await resolve(request);
  if ("error" in resolved) return resolved.error;
  await createAdminClient()
    .from("watch_reminders")
    .delete()
    .eq("stream_event_id", resolved.service.id)
    .eq("user_id", resolved.userId);
  return NextResponse.json({ ok: true });
}
