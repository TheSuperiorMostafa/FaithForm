import { notFound, redirect } from "next/navigation";

import { PeopleTabs, PRAYER_DESCRIPTION, PRAYER_TITLE } from "@/components/people/people-tabs";
import { PrayerInbox, type PrayerInboxRow } from "@/components/people/prayer-inbox";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader } from "@/components/ui/page-header";
import { getChurchAuth } from "@/lib/auth/church";
import { pageFeatureBlocked } from "@/lib/features/page-gate";
import {
  canReadPrayerRequests,
  countPrayerRequests,
  listPrayerRequests,
  type PrayerRequestRow,
} from "@/lib/watch/prayer";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ show?: string | string[] }>;
};

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** "Today", "Yesterday", "3 days ago", then a date, in the church's own time zone. */
function whenLabel(iso: string, timeZone: string, now: Date): string {
  const date = new Date(iso);
  const days = Math.round(
    (Date.parse(dayKey(now, timeZone)) - Date.parse(dayKey(date, timeZone))) / (24 * 60 * 60 * 1000),
  );
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    ...(dayKey(date, timeZone).slice(0, 4) === dayKey(now, timeZone).slice(0, 4) ? {} : { year: "numeric" }),
  }).format(date);
}

export default async function PrayerRequestsPage({ searchParams }: PageProps) {
  if (await pageFeatureBlocked("people")) return null;

  const auth = await getChurchAuth();
  if (!auth) redirect("/login");
  // Pastoral data: anyone else is told the page doesn't exist.
  if (!auth.churchId || !canReadPrayerRequests(auth)) notFound();

  const query = await searchParams;
  const show = (Array.isArray(query.show) ? query.show[0] : query.show) === "all" ? "all" : "open";

  let requests: PrayerRequestRow[] | null = null;
  try {
    requests = await listPrayerRequests(auth.churchId, { status: show });
  } catch {
    requests = null;
  }

  const header = (
    <>
      <PageHeader title={PRAYER_TITLE} description={PRAYER_DESCRIPTION} />
      <PeopleTabs showPrayer />
    </>
  );

  if (!requests) {
    return (
      <div className="flex w-full flex-col gap-8">
        {header}
        <ErrorState
          title="Prayer requests didn't load"
          description="Nothing was lost. Try again, and if it keeps happening, contact FaithForm support."
          refreshOnRetry
        />
      </div>
    );
  }

  // With nothing open, say whether there were ever any.
  const hasAny =
    requests.length > 0 || (show === "open" && (await countPrayerRequests(auth.churchId)) > 0);

  const now = new Date();
  const rows: PrayerInboxRow[] = requests.map((request) => ({
    id: request.id,
    name: request.name,
    email: request.email,
    phone: request.phone,
    body: request.body,
    pastorOnly: request.visibility === "pastor_only",
    wantsContact: request.wantsContact,
    status: request.status,
    when: whenLabel(request.createdAt, auth.churchTimezone, now),
    serviceTitle: request.serviceTitle,
  }));

  return (
    <div className="flex w-full flex-col gap-8">
      {header}
      <PrayerInbox key={show} show={show} requests={rows} hasAny={hasAny} />
    </div>
  );
}
