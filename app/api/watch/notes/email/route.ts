import { NextResponse } from "next/server";
import { z } from "zod";

import { docHighlights, isDoc } from "@/components/watch/notes/notes-doc";
import { DEFAULT_BRAND } from "@/lib/branding/brand-colors";
import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { sendNotesEmail } from "@/lib/watch/email";
import { getWatchNote, noteSubjectSchema } from "@/lib/watch/notes";
import { requestOrigin, resolveWatchSlug } from "@/lib/watch/request";

/**
 * "Email to me": sends the member's saved notes to their own address. The
 * text comes from the stored note, never from the request, so this cannot be
 * used to send arbitrary mail.
 */
export const dynamic = "force-dynamic";

const schema = z.object({
  slug: z.string().trim().min(1).max(100),
  subject: noteSubjectSchema,
  basePath: z.string().max(200).optional(),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please try again." }, { status: 400 });

  const supabase = createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user?.email) return NextResponse.json({ error: "Please log in." }, { status: 401 });

  const rate = await assertRateLimit(`watch-notes-email:${user.id}`, { limit: 5, windowMs: 60 * 60_000 });
  if (!rate.ok) return rateLimitResponse(rate.retryAfterSeconds);

  const slug = await resolveWatchSlug(request, parsed.data.slug);
  const church = slug ? await getChurchBySlug(slug) : null;
  if (!church) return NextResponse.json({ error: "Unknown church." }, { status: 404 });

  const note = await getWatchNote(supabase, user.id, parsed.data.subject).catch(() => null);
  if (!note || !note.text.trim()) {
    return NextResponse.json({ error: "There are no saved notes to send yet." }, { status: 404 });
  }

  const basePath = parsed.data.basePath?.startsWith("/") ? parsed.data.basePath : `/live/${church.slug}`;
  const sent = await sendNotesEmail({
    churchName: church.churchName,
    brand: {
      name: church.churchName,
      primary: church.givingPrimaryColor ?? DEFAULT_BRAND.primary,
      accent: church.givingAccentColor ?? DEFAULT_BRAND.accent,
      logoUrl: church.logoUrl?.startsWith("https://") ? church.logoUrl : null,
    },
    to: user.email,
    title: note.title || "Sermon notes",
    dateLabel: null,
    text: note.text,
    // Highlights come from the saved note too, never from the request.
    highlights: isDoc(note.content) ? docHighlights(note.content) : [],
    notesUrl: `${requestOrigin(request)}${basePath}/notes`,
  });

  if (!sent) return NextResponse.json({ error: "We couldn't send the email. Please try again." }, { status: 502 });
  return NextResponse.json({ ok: true, to: user.email });
}
