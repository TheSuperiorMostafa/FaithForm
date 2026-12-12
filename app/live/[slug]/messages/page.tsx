import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PastMessages } from "@/components/watch/past-messages";
import { isChurchFeatureEnabled } from "@/lib/features/access";
import { getChurchBySlug } from "@/lib/queries/giving";
import { ALL_WEB_RECORDINGS_LIMIT, listWebRecordings } from "@/lib/stream/web-recordings";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const church = await getChurchBySlug(slug);
  return { title: church ? `Past messages — ${church.churchName}` : "Past messages" };
}

export default async function PastMessagesPage({ params }: PageProps) {
  const { slug } = await params;
  const church = await getChurchBySlug(slug);
  if (!church || !(await isChurchFeatureEnabled(church.churchId, "live_stream"))) notFound();

  // Only services the church published to its website, and only listed ones.
  const recordings = await listWebRecordings(church.slug, ALL_WEB_RECORDINGS_LIMIT);

  return (
    <PastMessages
      churchName={church.churchName}
      timeZone={church.timeZone ?? "America/New_York"}
      basePath={`/live/${church.slug}`}
      recordings={recordings}
    />
  );
}
