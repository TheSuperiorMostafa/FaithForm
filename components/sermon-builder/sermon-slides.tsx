"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Pencil } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { getSermonSlidesAction } from "@/app/dashboard/sermon-builder/actions";
import { SlideView } from "@/components/sermon-builder/slide-view";
import { buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import type { PresentSlides } from "@/lib/sermon-builder/present-slides";
import { cn } from "@/lib/utils";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; slides: PresentSlides }
  | { status: "error"; message: string };

/**
 * Built slides, per sermon and version, so switching tabs does not look the
 * scripture up again. A saved edit changes `updated_at`, which is the version.
 */
const slidesCache = new Map<string, PresentSlides>();

/** Loads the deck once per version for the preview. */
function useSermonSlides(sermonId: string, version: string) {
  const cacheKey = `${sermonId}:${version}`;
  const [state, setState] = useState<LoadState>(() => {
    const cached = slidesCache.get(cacheKey);
    return cached ? { status: "ready", slides: cached } : { status: "loading" };
  });
  const warned = useRef(false);

  const load = useCallback(async (force = false) => {
    const cached = slidesCache.get(cacheKey);
    if (cached && !force) {
      setState({ status: "ready", slides: cached });
      return;
    }
    setState({ status: "loading" });
    try {
      const result = await getSermonSlidesAction(sermonId);
      if (!result.ok) {
        setState({ status: "error", message: result.error });
        return;
      }
      slidesCache.set(cacheKey, result.slides);
      setState({ status: "ready", slides: result.slides });
      if (result.slides.missing.length > 0 && !warned.current) {
        warned.current = true;
        toast.warning(
          `We couldn't look up ${result.slides.missing.join(", ")}, so it isn't in the slides. Check the reference in Edit sermon.`,
        );
      }
    } catch {
      setState({
        status: "error",
        message: "We couldn't load the slides. Check your internet connection and try again.",
      });
    }
  }, [sermonId, cacheKey]);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, reload: () => load(true) };
}

/**
 * The Slides tab: two PowerPoint downloads (the full slides, or one verse per
 * slide) and a preview of every slide underneath.
 */
export function SermonSlides({
  sermonId,
  version,
  canEdit,
}: {
  sermonId: string;
  /** The sermon's `updated_at`: new slides are built after an edit. */
  version: string;
  /** Simple slide decks can be edited in the builder. */
  canEdit: boolean;
}) {
  const { state, reload } = useSermonSlides(sermonId, version);
  const [previewIndex, setPreviewIndex] = useState(0);

  const pages = state.status === "ready" ? state.slides.pages : [];
  const theme = state.status === "ready" ? state.slides.theme : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={`/api/sermon/${sermonId}/export/pptx`}
          download
          className={cn(buttonVariants({ size: "lg" }))}
        >
          <Download aria-hidden className="size-5" />
          Download full slides
        </a>
        <a
          href={`/api/sermon/${sermonId}/export/pptx?layout=verse`}
          download
          className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
        >
          <Download aria-hidden className="size-5" />
          Download one verse per slide
        </a>
        {canEdit && (
          <Link
            href={`/dashboard/sermon-builder/${sermonId}/edit`}
            className={cn(buttonVariants({ variant: "ghost", size: "lg" }))}
          >
            <Pencil aria-hidden className="size-5" />
            Edit slides
          </Link>
        )}
      </div>
      <p className="text-[15px] text-muted-foreground">
        Both downloads are PowerPoint files. &ldquo;Full slides&rdquo; puts as
        many verses on each slide as fit. &ldquo;One verse per slide&rdquo; gives every
        verse its own slide, with the reference at the bottom.
      </p>

      {state.status === "loading" && (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading slides">
          <Skeleton className="aspect-video w-full rounded-2xl" />
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="aspect-video w-full rounded-lg" />
            ))}
          </div>
        </div>
      )}

      {state.status === "error" && (
        <ErrorState
          compact
          title="The slides didn't load"
          description={state.message}
          onRetry={() => void reload()}
        />
      )}

      {state.status === "ready" && pages.length > 0 && (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-2xl border border-border shadow-card">
            <SlideView page={pages[previewIndex] ?? pages[0]!} theme={theme} />
          </div>
          <p className="text-[15px] text-muted-foreground">
            {pages.length} slide{pages.length === 1 ? "" : "s"}. Choose one to
            see it larger.
          </p>
          <ol className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {pages.map((page, index) => (
              <li key={page.id}>
                <button
                  type="button"
                  onClick={() => setPreviewIndex(index)}
                  aria-pressed={index === previewIndex}
                  aria-label={`Slide ${index + 1}`}
                  className={cn(
                    "block w-full overflow-hidden rounded-lg border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    index === previewIndex ? "border-accent" : "border-border hover:border-accent/60",
                  )}
                >
                  <SlideView page={page} theme={theme} />
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
