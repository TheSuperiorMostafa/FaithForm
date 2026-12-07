import Link from "next/link";
import { ArrowLeft, CirclePlay } from "lucide-react";

import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formatLongDate } from "@/lib/sites/format";
import { formatDuration } from "@/lib/stream/format";
import type { WebRecording } from "@/lib/stream/web-recordings";

const backClass =
  "inline-flex min-h-11 w-fit items-center gap-2 rounded-lg pr-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function PastMessagesHeader({ backHref, churchName }: { backHref?: string; churchName: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-4">
      {backHref ? (
        <Link href={backHref} className={backClass}>
          <ArrowLeft className="size-4" aria-hidden />
          Back to the service
        </Link>
      ) : (
        <span className={backClass}>
          <ArrowLeft className="size-4" aria-hidden />
          Back to the service
        </span>
      )}
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-semibold tracking-tight">Past messages</h1>
        <div className="text-[15px] text-muted-foreground">{churchName}</div>
      </div>
    </header>
  );
}

/** Every message the church published to its website, newest first. Scrolls normally. */
export function PastMessages({
  churchName,
  timeZone,
  basePath,
  recordings,
}: {
  churchName: string;
  timeZone: string;
  /** The watch page's address; recordings live under `${basePath}/watch/<id>`. */
  basePath: string;
  recordings: WebRecording[];
}) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
      <PastMessagesHeader backHref={basePath} churchName={churchName} />
      {recordings.length === 0 ? (
        <EmptyState
          icon={CirclePlay}
          title="No past messages yet"
          description={`When ${churchName} shares a recorded service, it will be here to watch any time.`}
        />
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {recordings.map((recording) => (
            <li key={recording.id}>
              <Link
                href={`${basePath}/watch/${recording.id}`}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-shadow hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
              >
                <div className="relative aspect-video bg-muted">
                  {recording.posterUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={recording.posterUrl} alt="" className="size-full object-cover" loading="lazy" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <CirclePlay className="size-10" strokeWidth={1.5} aria-hidden />
                    </div>
                  )}
                  {recording.durationSec ? (
                    <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-2 py-0.5 text-xs font-medium text-white">
                      {formatDuration(recording.durationSec)}
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1 p-4">
                  <span className="font-semibold leading-snug group-hover:underline">{recording.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {formatLongDate(recording.recordedAt, timeZone)}
                    {recording.speakers.length > 0 ? ` · ${recording.speakers.join(", ")}` : ""}
                    {recording.seriesName ? ` · ${recording.seriesName}` : ""}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export function PastMessagesSkeleton() {
  return (
    <SkeletonContainer label="Past messages">
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        <PastMessagesHeader churchName={<Skeleton className="mt-1 h-4 w-40" />} />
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
