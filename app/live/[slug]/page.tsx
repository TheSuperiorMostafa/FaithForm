import { notFound } from "next/navigation";

import { firstParam, WatchPage } from "@/components/watch/server/render-watch";
import { getWatchPageData } from "@/lib/watch/page-data";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
  /** Optional so the page can be rendered directly in tests. */
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

/** The church's watch page: live when a service is on, the latest message otherwise. */
export default async function LiveWatchPage({ params, searchParams }: PageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)]);
  const data = await getWatchPageData({
    slug,
    basePath: `/live/${slug}`,
    embed: firstParam(query.embed) === "app" ? "app" : null,
  });
  if (!data) notFound();

  return <WatchPage data={data} tab={firstParam(query.tab)} />;
}
