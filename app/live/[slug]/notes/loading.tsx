import { Skeleton, SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";

/** Mirrors the My notes page: back link, title block, then note cards. */
export default function MyNotesLoading() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
      <SkeletonContainer label="your notes" className="flex flex-col gap-6">
        <Skeleton className="h-11 w-48 rounded-lg" />
        <header className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-bold">My notes</h1>
          <SkeletonText lines={1} lastLineWidth="w-2/3" />
        </header>
        <ul className="flex flex-col gap-3" aria-hidden>
          {Array.from({ length: 4 }).map((_, index) => (
            <li key={index} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-4 w-40" />
              <SkeletonText lines={2} size="sm" />
            </li>
          ))}
        </ul>
      </SkeletonContainer>
    </main>
  );
}
