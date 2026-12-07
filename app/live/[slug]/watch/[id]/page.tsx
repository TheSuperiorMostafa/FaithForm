import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { firstParam, WatchPage } from "@/components/watch/server/render-watch";
import { getChurchBySlug } from "@/lib/queries/giving";
import { getWebRecording } from "@/lib/stream/web-recordings";
import { getWatchPageData } from "@/lib/watch/page-data";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string; id: string }>;
  /** Optional so the page can be rendered directly in tests. */
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, id } = await params;
  const church = await getChurchBySlug(slug);
  if (!church) return {};
  const found = await getWebRecording(church.slug, id);
  if (!found) return {};

  return {
    title: `${found.recording.title} — ${church.churchName}`,
    description: found.recording.summary ?? undefined,
    // Unlisted means "not advertised": reachable by link, but never indexed.
    robots: found.recording.listed ? undefined : { index: false, follow: false },
  };
}

/**
 * Watch one past message, in the same watch page as the live service.
 *
 * Only a recording the church published to its website, and that FaithForm
 * has proved playable, is shown here. Anything else is a plain 404, so an
 * unpublished service cannot be found by guessing its link.
 */
export default async function PublicRecordingPage({ params, searchParams }: PageProps) {
  const [{ slug, id }, query] = await Promise.all([params, searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)]);
  const data = await getWatchPageData({
    slug,
    recordingId: id,
    basePath: `/live/${slug}`,
    embed: firstParam(query.embed) === "app" ? "app" : null,
  });
  if (!data) notFound();

  return <WatchPage data={data} tab={firstParam(query.tab)} />;
}
