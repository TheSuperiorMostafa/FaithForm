import "server-only";

import { headers } from "next/headers";

import { googleCalendarUrl } from "@/lib/watch/schedule";
import type { WatchPageData } from "@/lib/watch/types";

/** The address the visitor used, from the request headers. */
export async function requestOriginFromHeaders(): Promise<string> {
  const list = await headers();
  const host = list.get("x-forwarded-host") ?? list.get("host") ?? "localhost:3000";
  const proto =
    list.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/** "Add to Google Calendar" links for each upcoming service, pointing back at this page. */
export async function googleCalendarLinksFor(data: WatchPageData): Promise<Record<string, string>> {
  if (data.schedule.length === 0) return {};
  const watchUrl = `${await requestOriginFromHeaders()}${data.basePath}`;
  return Object.fromEntries(
    data.schedule.map((service) => [
      service.id,
      googleCalendarUrl({ service, churchName: data.church.name, watchUrl }),
    ]),
  );
}
