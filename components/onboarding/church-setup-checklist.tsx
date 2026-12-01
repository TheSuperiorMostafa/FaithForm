"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  HandHelping,
  PartyPopper,
  Phone,
} from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  SETUP_CELEBRATION_DESCRIPTION,
  SETUP_CELEBRATION_TITLE,
  SETUP_MEETING_DESCRIPTION,
  SETUP_MEETING_TITLE,
  CHURCH_SETUP_PROGRESS_LABEL,
  setupActionsClass,
  setupMeetingActionsClass,
  setupMeetingClass,
  setupRowClass,
} from "@/components/onboarding/church-setup-styles";
import {
  setupProgressLabel,
  withHelpRequested,
  type ChurchSetupPlan,
  type ChurchSetupRow,
  type SelfServeKey,
} from "@/lib/onboarding/church-setup-checklist";
import { SUPPORT_PHONE, SUPPORT_PHONE_DISPLAY } from "@/lib/support/contact";
import { helpHref } from "@/lib/support/help-topics";
import { cn } from "@/lib/utils";

export type RequestHelpResult =
  | { ok: true; message: string; warning?: string }
  | { ok: false; error: string };

type Variant = "page" | "sheet";

/**
 * The Church Setup checklist from the founder's mockup: progress, ten rows,
 * and the setup-meeting card. Used full size on /dashboard/church-setup, in
 * the launcher's side sheet, and on the admin practice page.
 *
 * Every self-serve row that is not done offers "Show me" (goes to the exact
 * place, with a coach mark) and "Do it for me" (hands it to FaithForm). What
 * those do is passed in, so the practice page can run the same component
 * with nothing saved.
 */
export function ChurchSetupChecklist({
  plan,
  variant = "page",
  onRequestHelp,
  onShowMe,
  onNavigate,
  practice = false,
}: {
  plan: ChurchSetupPlan;
  variant?: Variant;
  onRequestHelp: (key: SelfServeKey) => Promise<RequestHelpResult>;
  /** Replaces the "Show me" link (practice mode). */
  onShowMe?: (row: ChurchSetupRow) => void;
  /** Called when a "Show me" link is followed, e.g. to close the sheet. */
  onNavigate?: () => void;
  practice?: boolean;
}) {
  const [current, setCurrent] = React.useState(plan);
  const [pendingKey, setPendingKey] = React.useState<SelfServeKey | null>(null);
  const progressId = React.useId();

  React.useEffect(() => {
    setCurrent(plan);
  }, [plan]);

  async function requestHelp(key: SelfServeKey) {
    setPendingKey(key);
    const before = current;
    setCurrent(withHelpRequested(current, key));
    try {
      const result = await onRequestHelp(key);
      if (!result.ok) {
        setCurrent(before);
        toast.error(result.error);
        return;
      }
      toast.success(result.message);
      if (result.warning) toast.warning(result.warning);
    } catch {
      setCurrent(before);
      toast.error("We couldn't send your request. Please try again.");
    } finally {
      setPendingKey(null);
    }
  }

  const percent = Math.round(current.progressRatio * 100);

  return (
    <div className="flex flex-col">
      {current.allHandled && <SetupCelebration compact={variant === "sheet"} />}

      <div className={cn(current.allHandled && "mt-6")}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p id={progressId} className="text-base text-muted-foreground">
            {CHURCH_SETUP_PROGRESS_LABEL}
          </p>
          <p className="text-lg font-bold text-foreground">{setupProgressLabel(current)}</p>
        </div>
        <div
          role="progressbar"
          aria-labelledby={progressId}
          aria-valuemin={0}
          aria-valuemax={current.totalCount}
          aria-valuenow={current.doneCount}
          aria-valuetext={setupProgressLabel(current)}
          className="mt-3 h-3 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-emerald-600 motion-safe:transition-[width] motion-safe:duration-500 dark:bg-emerald-500"
            style={{ width: `${Math.max(percent, current.doneCount > 0 ? 4 : 0)}%` }}
          />
        </div>
      </div>

      <ul className="mt-4 divide-y divide-border" aria-label="Setup steps">
        {current.rows.map((row) => (
          <SetupRow
            key={row.key}
            row={row}
            variant={variant}
            pending={pendingKey === row.key}
            onRequestHelp={() => requestHelp(row.key as SelfServeKey)}
            onShowMe={onShowMe}
            onNavigate={onNavigate}
          />
        ))}
      </ul>

      <SetupMeetingCard practice={practice} variant={variant} />
    </div>
  );
}

function StatusIcon({ row }: { row: ChurchSetupRow }) {
  const base = "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full";
  switch (row.state) {
    case "done":
      return (
        <span aria-hidden className={cn(base, "bg-emerald-600 text-white dark:bg-emerald-500")}>
          <Check className="size-4" strokeWidth={3} />
        </span>
      );
    case "help_requested":
      return (
        <span aria-hidden className={cn(base, "text-orange-600 dark:text-orange-400")}>
          <Clock3 className="size-6" strokeWidth={2} />
        </span>
      );
    case "setup_call":
      return (
        <span aria-hidden className={cn(base, "text-muted-foreground")}>
          <CalendarDays className="size-6" strokeWidth={1.75} />
        </span>
      );
    default:
      return (
        <span
          aria-hidden
          className={cn(base, "border-2 border-muted-foreground/40 bg-muted", row.progress > 0 && "border-emerald-600/60 dark:border-emerald-500/60")}
        />
      );
  }
}

const STATE_WORDS: Record<ChurchSetupRow["state"], string> = {
  done: "Done",
  help_requested: "Help requested",
  setup_call: "Setup call",
  todo: "Not done yet",
};

function SetupRow({
  row,
  variant,
  pending,
  onRequestHelp,
  onShowMe,
  onNavigate,
}: {
  row: ChurchSetupRow;
  variant: Variant;
  pending: boolean;
  onRequestHelp: () => void;
  onShowMe?: (row: ChurchSetupRow) => void;
  onNavigate?: () => void;
}) {
  const showMe =
    row.kind === "self_serve" && row.state !== "done" ? (
      onShowMe ? (
        <Button
          type="button"
          variant={row.state === "todo" ? "outline" : "ghost"}
          size="sm"
          onClick={() => onShowMe(row)}
        >
          Show me<span className="sr-only">: {row.title}</span>
          <ChevronRight className="size-4" aria-hidden />
        </Button>
      ) : row.href ? (
        <Link
          href={row.href}
          onClick={onNavigate}
          className={buttonVariants({ variant: row.state === "todo" ? "outline" : "ghost", size: "sm" })}
        >
          Show me<span className="sr-only">: {row.title}</span>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null
    ) : null;

  const hasButtons = row.state === "todo" || row.state === "help_requested";

  return (
    <li className={setupRowClass(variant, hasButtons)}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <StatusIcon row={row} />
        <div className="min-w-0">
          <p className="text-base font-semibold text-foreground">
            {row.title}
            <span className="sr-only">: {STATE_WORDS[row.state]}</span>
          </p>
          <p className="text-[15px] text-muted-foreground">{row.description}</p>
          {row.state === "todo" && row.progress > 0 && (
            <p className="mt-0.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">Started</p>
          )}
        </div>
      </div>

      <div className={setupActionsClass(variant, hasButtons)}>
        {row.state === "done" && <span className="min-w-12 text-[15px] font-medium text-muted-foreground" aria-hidden>Done</span>}
        {row.state === "setup_call" && (
          <span className="text-[15px] font-medium text-muted-foreground" aria-hidden>Setup call</span>
        )}
        {row.state === "help_requested" && (
          <>
            <span className="text-[15px] font-semibold text-orange-700 dark:text-orange-400" aria-hidden>
              Help requested
            </span>
            {showMe}
          </>
        )}
        {row.state === "todo" && (
          <>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onRequestHelp}>
              <HandHelping className="size-4" aria-hidden />
              {pending ? "Sending…" : "Do it for me"}
              <span className="sr-only">: {row.title}</span>
            </Button>
            {showMe}
          </>
        )}
      </div>
    </li>
  );
}

function SetupMeetingCard({ practice, variant }: { practice: boolean; variant: Variant }) {
  const titleId = React.useId();
  const practiceOnly = () => toast.info("Practice: in a church's dashboard this calls or messages FaithForm.");
  return (
    <section
      aria-labelledby={titleId}
      className={setupMeetingClass(variant)}
    >
      <div className="flex items-start gap-3">
        <CalendarCheck className="mt-0.5 size-7 shrink-0 text-primary dark:text-accent" strokeWidth={1.75} aria-hidden />
        <div>
          <h2 id={titleId} className="text-lg font-bold text-foreground">
            {SETUP_MEETING_TITLE}
          </h2>
          <p className="text-[15px] text-muted-foreground">{SETUP_MEETING_DESCRIPTION}</p>
        </div>
      </div>
      <div className={setupMeetingActionsClass(variant)}>
        {practice ? (
          <>
            <Button type="button" variant="outline" size="sm" onClick={practiceOnly}>
              <Phone className="size-4" aria-hidden />
              Call or text {SUPPORT_PHONE_DISPLAY}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={practiceOnly}>
              Message our team
            </Button>
          </>
        ) : (
          <>
            <a href={`tel:${SUPPORT_PHONE}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Phone className="size-4" aria-hidden />
              Call or text {SUPPORT_PHONE_DISPLAY}
            </a>
            <Link
              href={helpHref("getting-started", { from: "/dashboard/church-setup" })}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Message our team
            </Link>
          </>
        )}
      </div>
    </section>
  );
}

/** Light, short and skipped under reduced motion. */
export function SetupCelebration({ compact = false }: { compact?: boolean }) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center gap-3 rounded-3xl border border-emerald-200 bg-emerald-50/70 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10",
        compact ? "px-4 py-6" : "px-6 py-8",
      )}
    >
      <span
        aria-hidden
        className="flex size-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm motion-safe:[animation:checkmark-pop_0.5s_ease-out]"
      >
        <PartyPopper className="size-7" strokeWidth={2} />
      </span>
      <div className="max-w-lg space-y-1.5">
        <h2 className="font-heading text-xl font-bold text-foreground sm:text-2xl">{SETUP_CELEBRATION_TITLE}</h2>
        <p className="text-base leading-relaxed text-foreground/80">{SETUP_CELEBRATION_DESCRIPTION}</p>
      </div>
    </div>
  );
}
