import Link from "next/link";
import { ArrowLeft, CirclePlay } from "lucide-react";

import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formatLongDate } from "@/lib/sites/format";
import { formatDuration } from "@/lib/stream/format";
import type { WebRecording } from "@/lib/stream/web-recordings";

const backClass =
  "inline-flex min-h-11 w-fit items-center gap-2 rounded-lg pr-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const BACK_TO_SERVICE = "Back to the service";
export const BACK_TO_WEBSITE = "Back to the website";

function PastMessagesHeader({
  backHref,
  backLabel = BACK_TO_SERVICE,
  churchName,
}: {
  backHref?: string;
  backLabel?: string;
  churchName: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4">
      {backHref ? (
        <Link href={backHref} className={backClass}>
          <ArrowLeft className="size-4" aria-hidden />
          {backLabel}
        </Link>
      ) : (
        <span className={backClass}>
          <ArrowLeft className="size-4" aria-hidden />
          {backLabel}
        </span>
      )}
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Past messages</h1>
        <div className="text-[15px] text-muted-foreground">{churchName}</div>
      </div>
    </header>
  );
}

/** A video link the church added in Website › Sermons (YouTube, Vimeo…). */
export type PastMessageLink = {
  id: string;
  title: string;
  series: string | null;
  speaker: string | null;
  publishedAt: string | null;
  videoUrl: string | null;
  thumbnailUrl: string | null;
};

type Item = {
  key: string;
  title: string;
  href: string | null;
  external: boolean;
  date: string | null;
  posterUrl: string | null;
  durationSec: number | null;
  details: string[];
};

function toItems(recordings: WebRecording[], links: PastMessageLink[], basePath: string): Item[] {
  const items: Item[] = [
    ...recordings.map((recording) => ({
      key: `recording:${recording.id}`,
      title: recording.title,
      href: `${basePath}/watch/${recording.id}`,
      external: false,
      date: recording.recordedAt,
      posterUrl: recording.posterUrl,
      durationSec: recording.durationSec,
      details: [recording.speakers.join(", "), recording.seriesName ?? ""].filter(Boolean),
    })),
    ...links.map((link) => ({
      key: `link:${link.id}`,
      title: link.title,
      href: link.videoUrl,
      external: true,
      date: link.publishedAt,
      posterUrl: link.thumbnailUrl,
      durationSec: null,
      details: [link.speaker ?? "", link.series ?? ""].filter(Boolean),
    })),
  ];
  // Newest first across both kinds; undated links go last.
  return links.length
    ? items.sort((a, b) => (Date.parse(b.date ?? "") || 0) - (Date.parse(a.date ?? "") || 0))
    : items;
}

const cardClass =
  "group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-shadow hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

function MessageCard({ item, timeZone }: { item: Item; timeZone: string }) {
  const date = formatLongDate(item.date, timeZone);
  const body = (
    <>
      <div className="relative aspect-video bg-muted">
        {item.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.posterUrl} alt="" className="size-full object-cover" loading="lazy" />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <CirclePlay className="size-10" strokeWidth={1.5} aria-hidden />
          </div>
        )}
        {item.durationSec ? (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-xs font-medium text-white">
            {formatDuration(item.durationSec)}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 p-4">
        <span className="font-semibold leading-snug group-hover:underline">{item.title}</span>
        <span className="text-sm text-muted-foreground">{[date, ...item.details].filter(Boolean).join(" · ")}</span>
      </div>
    </>
  );
  if (!item.href) return <div className={cardClass}>{body}</div>;
  if (item.external) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" className={cardClass}>
        {body}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link href={item.href} className={cardClass}>
      {body}
    </Link>
  );
}

/**
 * Every message the church published to its website, newest first. Scrolls
 * normally. On a church website it also lists the site's own video links,
 * so "Show all" under the sermon section shows everything that was there.
 */
export function PastMessages({
  churchName,
  timeZone,
  basePath,
  recordings,
  links = [],
  back,
}: {
  churchName: string;
  timeZone: string;
  /** The watch page's address; recordings live under `${basePath}/watch/<id>`. */
  basePath: string;
  recordings: WebRecording[];
  links?: PastMessageLink[];
  /** Where the back link goes. Defaults to the watch page. */
  back?: { href: string; label: string };
}) {
  const items = toItems(recordings, links, basePath);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <PastMessagesHeader backHref={back?.href ?? basePath} backLabel={back?.label} churchName={churchName} />
      {items.length === 0 ? (
        <EmptyState
          icon={CirclePlay}
          title="No past messages yet"
          description={`When ${churchName} shares a recorded service, it will be here to watch any time.`}
        />
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.key}>
              <MessageCard item={item} timeZone={timeZone} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export function PastMessagesSkeleton({ backLabel }: { backLabel?: string } = {}) {
  return (
    <SkeletonContainer label="Past messages">
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        <PastMessagesHeader backLabel={backLabel} churchName={<Skeleton className="mt-1 h-4 w-40" />} />
        <ul aria-hidden className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <li key={index} className="overflow-hidden rounded-2xl border border-border bg-card">
              <Skeleton className="aspect-video rounded-none" />
              <div className="p-4">
                <SkeletonText lines={2} size="sm" lastLineWidth="w-2/5" />
              </div>
            </li>
          ))}
        </ul>
      </main>
    </SkeletonContainer>
  );
}
