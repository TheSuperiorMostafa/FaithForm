"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Compass, X } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * The once-only welcome for a new teammate: a small card in the corner, never
 * a pop-up over the page, that offers the 2-minute walkthrough. It doesn't
 * take focus; the page stays usable around it.
 */
export function WelcomeTourCard({
  churchName,
  tourHref,
  onSeen,
}: {
  churchName: string | null;
  tourHref: string;
  onSeen: () => Promise<{ ok: boolean }>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(true);
  const titleId = React.useId();

  // Church Setup is its own guided start; no card on top of it.
  if (!open || pathname.startsWith("/dashboard/church-setup")) return null;

  function dismiss() {
    setOpen(false);
    void onSeen();
  }

  function start() {
    setOpen(false);
    void onSeen();
    router.push(tourHref);
  }

  return (
    <section
      aria-labelledby={titleId}
      className="fixed right-4 z-30 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-card-hover md:bottom-6 md:right-6 print:hidden"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close"
        className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent/10 hover:text-accent"
      >
        <X className="size-4" aria-hidden />
      </button>
      <div className="flex items-start gap-3 pr-8">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-primary dark:text-accent">
          <Compass className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="font-heading text-lg font-semibold leading-tight">
            Welcome to {churchName?.trim() || "your church"} on FaithForm
          </h2>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Take a 2-minute tour to find your way around. It points at each button and says what it does.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" size="lg" onClick={start}>
          Start the tour
        </Button>
        <Button type="button" size="lg" variant="ghost" onClick={dismiss}>
          Not now
        </Button>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">You can take tours any time from Help.</p>
    </section>
  );
}
