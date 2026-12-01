"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check } from "lucide-react";

import {
  ChurchSetupChecklist,
  type RequestHelpResult,
} from "@/components/onboarding/church-setup-checklist";
import { CHURCH_SETUP_HREF } from "@/components/onboarding/church-setup-styles";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  ChurchSetupPlan,
  ChurchSetupRow,
  SelfServeKey,
} from "@/lib/onboarding/church-setup-checklist";
import { cn } from "@/lib/utils";

const COLLAPSED_KEY = "ff.setupGuide.collapsed";
const CELEBRATED_KEY = "ff.setupGuide.celebrated";

/** Per-viewer conveniences only; a blocked store simply means "not set". */
function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    if (value) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode or blocked storage: the launcher just forgets.
  }
}

/** A small ring that fills with progress. Decorative; the label says the numbers. */
export function ProgressRing({ ratio, done = false }: { ratio: number; done?: boolean }) {
  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.min(1, Math.max(0, ratio));
  return (
    <span aria-hidden className="relative flex size-7 shrink-0 items-center justify-center">
      <svg viewBox="0 0 24 24" className="size-7 -rotate-90">
        <circle cx="12" cy="12" r={radius} fill="none" strokeWidth="3" className="stroke-muted" />
        <circle
          cx="12"
          cy="12"
          r={radius}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - filled)}
          className="stroke-emerald-600 motion-safe:transition-[stroke-dashoffset] motion-safe:duration-500 dark:stroke-emerald-400"
        />
      </svg>
      {done && <Check className="absolute size-3.5 text-emerald-700 dark:text-emerald-300" strokeWidth={3} />}
    </span>
  );
}

/**
 * "Setup guide · 3 of 10": the first admin's way back into Church Setup from
 * any dashboard page. Opens the checklist in a side sheet. "Hide for now"
 * shrinks it to a smaller "Setup" button; it never disappears while there is
 * still something to do. Once every item is done or handed to FaithForm it
 * shows the celebration once, then retires itself.
 *
 * `placement="inline"` renders it in the flow (admin practice page).
 */
export function ChurchSetupLauncher({
  plan,
  onRequestHelp,
  onShowMe,
  placement = "floating",
  practice = false,
}: {
  plan: ChurchSetupPlan;
  onRequestHelp: (key: SelfServeKey) => Promise<RequestHelpResult>;
  onShowMe?: (row: ChurchSetupRow) => void;
  placement?: "floating" | "inline";
  practice?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [celebrated, setCelebrated] = React.useState(false);
  const [ready, setReady] = React.useState(practice);

  React.useEffect(() => {
    if (practice) return;
    setCollapsed(readFlag(COLLAPSED_KEY));
    setCelebrated(readFlag(CELEBRATED_KEY));
    setReady(true);
  }, [practice]);

  // A church that gets more to do later (e.g. a new tool) sees the launcher again.
  React.useEffect(() => {
    if (!plan.allHandled && celebrated && !practice) {
      writeFlag(CELEBRATED_KEY, false);
      setCelebrated(false);
    }
  }, [plan.allHandled, celebrated, practice]);

  if (!ready) return null;
  if (!practice && pathname?.startsWith(CHURCH_SETUP_HREF)) return null;
  if (plan.allHandled && celebrated) return null;

  const finished = plan.allHandled;
  const label = finished
    ? "Setup complete"
    : collapsed
      ? `Setup ${plan.doneCount}/${plan.totalCount}`
      : `Setup guide · ${plan.doneCount} of ${plan.totalCount}`;

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next && finished) {
      setCelebrated(true);
      if (!practice) writeFlag(CELEBRATED_KEY, true);
    }
  }

  function hideForNow() {
    setCollapsed(true);
    if (!practice) writeFlag(COLLAPSED_KEY, true);
    setOpen(false);
  }

  function showFully() {
    setCollapsed(false);
    if (!practice) writeFlag(COLLAPSED_KEY, false);
  }

  return (
    <>
      <div
        className={cn(
          placement === "floating" &&
            "fixed right-4 z-30 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] md:bottom-6 md:right-6 print:hidden",
        )}
      >
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if (collapsed) showFully();
            setOpen(true);
          }}
          className={cn(
            "flex min-h-11 items-center gap-2 rounded-full border border-border bg-card py-2 pl-2.5 pr-4 text-[15px] font-semibold text-foreground shadow-card-hover transition-colors hover:border-accent/60 hover:bg-accent/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
            finished && "border-emerald-300 dark:border-emerald-500/40",
          )}
        >
          <ProgressRing ratio={finished ? 1 : plan.progressRatio} done={finished} />
          <span>{label}</span>
          <span className="sr-only">. Open your church setup checklist.</span>
        </button>
      </div>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          aria-label="Church setup"
          className="my-0 mr-0 h-dvh max-h-dvh w-full max-w-[min(100%,30rem)] rounded-none sm:rounded-l-2xl"
        >
          <DialogHeader className="pr-16">
            <DialogTitle>Church setup</DialogTitle>
            <DialogDescription className="text-[15px]">
              {finished
                ? "Everything is done or in our hands."
                : "Complete what you can, and we'll personally help you with the rest."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-auto overflow-y-auto px-6 py-5">
            <ChurchSetupChecklist
              plan={plan}
              variant="sheet"
              onRequestHelp={onRequestHelp}
              onShowMe={
                onShowMe
                  ? (row) => {
                      setOpen(false);
                      onShowMe(row);
                    }
                  : undefined
              }
              onNavigate={() => setOpen(false)}
              practice={practice}
            />
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border px-6 py-4 sm:flex-row sm:justify-between">
            {!finished ? (
              <Button type="button" variant="ghost" onClick={hideForNow}>
                Hide for now
              </Button>
            ) : (
              <span />
            )}
            {practice ? (
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Close
              </Button>
            ) : (
              <Link
                href={CHURCH_SETUP_HREF}
                onClick={() => setOpen(false)}
                className={buttonVariants({ variant: "outline" })}
              >
                Open full page
              </Link>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
