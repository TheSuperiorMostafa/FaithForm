import { NextResponse } from "next/server";

import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  getWatchNote,
  noteSaveSchema,
  noteSubjectSchema,
  saveWatchNote,
  subjectBelongsToChurch,
} from "@/lib/watch/notes";
import { resolveWatchSlug } from "@/lib/watch/request";

/**
 * A signed-in member's notes for one service or recording.
 *
 * GET  ?slug=&kind=service|recording&id=  → { note | null }
 * PUT  { slug, subject, title, sermonId?, content, text } → { updatedAt }
 *
 * Reads and writes run on the member's own session, so row-level security
 * keeps every note private to the person who wrote it.
 */
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

async function currentUserId(): Promise<{ userId: string | null; supabase: ReturnType<typeof createClient> }> {
  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  return { userId: data.user?.id ?? null, supabase };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const subject = noteSubjectSchema.safeParse({
    kind: url.searchParams.get("kind"),
    id: url.searchParams.get("id"),
  });
  if (!subject.success) return NextResponse.json({ error: "Unknown service." }, { status: 400 });

  const { userId, supabase } = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Please log in." }, { status: 401, headers: NO_STORE });

  try {
    const note = await getWatchNote(supabase, userId, subject.data);
    return NextResponse.json({ note }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "We couldn't open your notes." }, { status: 500, headers: NO_STORE });
  }
}

export async function PUT(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Please try again." }, { status: 400 });
  }
  const parsed = noteSaveSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "These notes are too long to save." }, { status: 400 });
  }

  const { userId, supabase } = await currentUserId();
  if (!userId) return NextResponse.json({ error: "Please log in." }, { status: 401, headers: NO_STORE });

  // Autosave fires every second and a half while typing; this only stops a
  // runaway client.
  const rate = await assertRateLimit(`watch-notes:${userId}`, { limit: 120, windowMs: 60_000 });
  if (!rate.ok) return rateLimitResponse(rate.retryAfterSeconds);

  const slug = await resolveWatchSlug(request, parsed.data.slug);
  const church = slug ? await getChurchBySlug(slug) : null;
  if (!church) return NextResponse.json({ error: "Unknown church." }, { status: 404 });

  const admin = createAdminClient();
  if (!(await subjectBelongsToChurch(admin, church.churchId, parsed.data.subject))) {
    return NextResponse.json({ error: "Unknown service." }, { status: 404 });
  }

  try {
    const saved = await saveWatchNote(supabase, {
      userId,
      churchId: church.churchId,
      subject: parsed.data.subject,
      title: parsed.data.title,
      sermonId: parsed.data.sermonId ?? null,
      content: parsed.data.content,
      text: parsed.data.text,
    });
    return NextResponse.json(saved, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "We couldn't save your notes." }, { status: 500, headers: NO_STORE });
  }
}
