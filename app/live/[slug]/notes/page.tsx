import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, NotebookPen, PlayCircle } from "lucide-react";

import { NotesSignIn } from "@/components/watch/notes/notes-sign-in";
import { getChurchBySlug } from "@/lib/queries/giving";
import { getWatchMember } from "@/lib/watch/member";
import { getNotesHistory } from "@/lib/watch/notes-history";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "My notes",
  robots: { index: false, follow: false },
};

type PageProps = { params: Promise<{ slug: string }> };

function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));
}

/** Every sermon this member took notes on at this church. Private to them. */
export default async function MyNotesPage({ params }: PageProps) {
  const { slug } = await params;
  const church = await getChurchBySlug(slug);
  if (!church) notFound();

  const basePath = `/live/${church.slug}`;
  const member = await getWatchMember();
  const timeZone = church.timeZone ?? "America/New_York";
  const notes = member
    ? await getNotesHistory({ userId: member.userId, churchId: church.churchId, churchSlug: church.slug, basePath })
    : [];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <Link
        href={basePath}
        className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to {church.churchName}
      </Link>

      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-2xl font-bold">My notes</h1>
        <p className="text-[15px] text-muted-foreground">
          Notes you took during services at {church.churchName}. Only you can see them.
        </p>
      </header>

      {!member ? (
        <NotesSignIn next={`${basePath}/notes`} churchName={church.churchName} />
      ) : notes.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <NotebookPen className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-[15px] font-semibold">No notes yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Open the Notes tab while you watch, and your notes for each sermon will be kept here.
          </p>
          <Link
            href={`${basePath}?tab=notes`}
            className="mt-2 inline-flex min-h-11 items-center rounded-[10px] bg-accent px-5 text-[15px] font-semibold text-accent-foreground"
          >
            Go to the service
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-2xl border border-border bg-card">
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-4 p-5 [&::-webkit-details-marker]:hidden">
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-semibold leading-snug">{note.title}</span>
                    <span className="text-sm text-muted-foreground">Last edited {formatDate(note.updatedAt, timeZone)}</span>
                    <span className="line-clamp-2 text-sm text-muted-foreground group-open:hidden">{note.text.slice(0, 240)}</span>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-primary group-open:hidden dark:text-accent">Read</span>
                  <span className="hidden shrink-0 text-sm font-semibold text-primary group-open:inline dark:text-accent">Close</span>
                </summary>
                <div className="flex flex-col gap-4 border-t border-border px-5 pb-5 pt-4">
                  <p className="whitespace-pre-line text-[15px] leading-relaxed">{note.text.slice(0, 20_000)}</p>
                  {note.watchPath && (
                    <Link
                      href={`${note.watchPath}?tab=notes`}
                      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-[10px] border border-primary/45 px-4 text-sm font-semibold text-primary hover:bg-accent/10 dark:border-accent/60 dark:text-accent"
                    >
                      <PlayCircle className="size-4" aria-hidden />
                      Watch again and edit notes
                    </Link>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
