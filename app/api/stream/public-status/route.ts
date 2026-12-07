import { NextResponse } from "next/server";
import { getChurchBySlug } from "@/lib/queries/giving";
import { getPublicLiveStatus } from "@/lib/stream/public-status";

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug")?.trim();
  if (!slug) {
    return NextResponse.json({ error: "slug required" }, { status: 400 });
  }

  const church = await getChurchBySlug(slug);
  if (!church) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const live = await getPublicLiveStatus(church.churchId);

  return NextResponse.json({
    churchName: church.churchName,
    slug: church.slug,
    eventTitle: live.eventTitle,
    startsAt: live.startsAt,
    countdownEnabled: live.countdownEnabled,
    chatEnabled: live.chatEnabled,
    status: live.status,
    playbackUrl: live.playbackUrl,
    logoUrl: church.logoUrl ?? null,
    givingColor: church.givingPrimaryColor ?? null,
    streamEventId: live.streamEventId,
    speaker: live.speaker,
  }, { headers: { "Cache-Control": "no-store" } });
}
