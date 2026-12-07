import { resolveInitialTab, type WatchPageData } from "@/lib/watch/types";

import { WatchShell } from "../watch-shell";
import { googleCalendarLinksFor } from "./calendar-links";

/** Everything a watch route renders once it has the page data. */
export async function WatchPage({
  data,
  tab,
  style,
}: {
  data: WatchPageData;
  tab: string | null | undefined;
  style?: React.CSSProperties;
}) {
  const googleCalendarLinks = await googleCalendarLinksFor(data);
  return (
    <WatchShell
      data={data}
      initialTab={resolveInitialTab(tab, data.settings.defaultTab, data.mode)}
      googleCalendarLinks={googleCalendarLinks}
      style={style}
    />
  );
}

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
