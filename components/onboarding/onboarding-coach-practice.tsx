"use client";

import * as React from "react";
import { toast } from "sonner";
import { Play, RotateCcw } from "lucide-react";

import { ChurchSetupChecklist, type RequestHelpResult } from "@/components/onboarding/church-setup-checklist";
import { ChurchSetupLauncher } from "@/components/onboarding/church-setup-launcher";
import { CHURCH_SETUP_DESCRIPTION, CHURCH_SETUP_EYEBROW, CHURCH_SETUP_TITLE, SETUP_CARD_CLASS } from "@/components/onboarding/church-setup-styles";
import { CoachTourOverlay } from "@/components/onboarding/coach-tour";
import { PRACTICE_STATES, type PracticeState } from "@/components/onboarding/practice-chrome";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  CHURCH_SETUP_ITEMS,
  churchSetupItem,
  planChurchSetup,
  withHelpRequested,
  withItemDone,
  type ChurchSetupKey,
  type ChurchSetupPlan,
  type ChurchSetupRow,
  type SelfServeKey,
} from "@/lib/onboarding/church-setup-checklist";
import { COACH_TOURS, coachTour, type CoachTour, type CoachTourId } from "@/lib/onboarding/coach-tours";

const SAMPLE_CHURCH = "Grace Community Church";

/** Sample data for each preview state. Nothing here is read from or written to a church. */
export function practicePlan(state: PracticeState): ChurchSetupPlan {
  const done = Object.fromEntries(CHURCH_SETUP_ITEMS.map((item) => [item.key, false])) as Record<ChurchSetupKey, boolean>;
  let helpRequested: SelfServeKey[] = [];
  const progress: Partial<Record<ChurchSetupKey, number>> = { church_info: 0.25 };

  if (state === "partly" || state === "help") {
    done.church_info = true;
    done.branding = true;
    done.people = true;
  }
  if (state === "help") helpRequested = ["calendar", "communications"];
  if (state === "done") {
    for (const item of CHURCH_SETUP_ITEMS) done[item.key] = true;
  }
  return planChurchSetup({ signals: { done, progress }, helpRequested, allowedFeatures: null });
}

type ActiveTour = { id: CoachTourId; stepIndex: number; row: ChurchSetupKey | null };

/**
 * The admin practice page: the real Church Setup checklist, launcher and
 * guided tours, run against a sample church. Request help, Show me and Done
 * change only this page's state; nothing is sent or saved.
 */
export function OnboardingCoachPractice() {
  const [state, setState] = React.useState<PracticeState>("partly");
  const [plan, setPlan] = React.useState<ChurchSetupPlan>(() => practicePlan("partly"));
  const [tour, setTour] = React.useState<ActiveTour | null>(null);
  const [launcherKey, setLauncherKey] = React.useState(0);
  const sampleRef = React.useRef<HTMLDivElement>(null);

  function choose(next: PracticeState) {
    setState(next);
    setPlan(practicePlan(next));
    setTour(null);
    setLauncherKey((key) => key + 1);
  }

  async function requestHelp(key: SelfServeKey): Promise<RequestHelpResult> {
    setPlan((current) => withHelpRequested(current, key));
    return {
      ok: true,
      message: `Practice: "${churchSetupItem(key).title}" now shows Help requested. Nothing was sent.`,
    };
  }

  function startTour(id: CoachTourId, row: ChurchSetupKey | null) {
    setTour({ id, stepIndex: 0, row });
    sampleRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
  }

  function showMe(row: ChurchSetupRow) {
    if (row.coach) startTour(row.coach as CoachTourId, row.key);
  }

  function finishTour(completed: boolean) {
    if (completed && tour?.row) {
      const row = tour.row;
      setPlan((current) => withItemDone(current, row));
      toast.success(`Practice: "${churchSetupItem(row).title}" is marked Done on this page only.`);
    }
    setTour(null);
  }

  const activeTour = tour ? coachTour(tour.id) : null;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="practice-state" className="flex flex-col gap-3">
        <h2 id="practice-state" className="text-lg font-bold text-foreground">
          Preview a church at
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl label="Preview state" value={state} options={PRACTICE_STATES} onChange={choose} />
          <Button type="button" variant="ghost" onClick={() => choose(state)}>
            <RotateCcw className="size-4" aria-hidden />
            Start over
          </Button>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <section aria-labelledby="practice-page" className="flex min-w-0 flex-col gap-3">
          <h2 id="practice-page" className="text-lg font-bold text-foreground">
            Church Setup page
          </h2>
          <Card className={SETUP_CARD_CLASS}>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary dark:text-accent">{CHURCH_SETUP_EYEBROW}</p>
            <h3 className="mt-2 font-heading text-[28px] font-bold leading-tight text-foreground">{CHURCH_SETUP_TITLE}</h3>
            <p className="mb-6 mt-1.5 text-base text-muted-foreground">{CHURCH_SETUP_DESCRIPTION}</p>
            <ChurchSetupChecklist plan={plan} onRequestHelp={requestHelp} onShowMe={showMe} practice />
          </Card>
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="practice-launcher" className="flex flex-col gap-3">
            <h2 id="practice-launcher" className="text-lg font-bold text-foreground">
              Launcher
            </h2>
            <p className="text-[15px] text-muted-foreground">
              Floats at the bottom right of every dashboard page for {SAMPLE_CHURCH}&apos;s first admin. Open it to see the side sheet.
            </p>
            <ChurchSetupLauncher
              key={launcherKey}
              plan={plan}
              onRequestHelp={requestHelp}
              onShowMe={showMe}
              placement="inline"
              practice
            />
          </section>

          <section aria-labelledby="practice-tours" className="flex flex-col gap-3">
            <h2 id="practice-tours" className="text-lg font-bold text-foreground">
              Guided tours
            </h2>
            <ul className="flex flex-col gap-2">
              {COACH_TOURS.map((entry) => (
                <li key={entry.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-foreground">
                      {entry.title} <span className="font-normal text-muted-foreground">· {entry.steps.length} steps</span>
                    </p>
                    <p className="text-sm text-muted-foreground">{entry.summary}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => startTour(entry.id, (entry as CoachTour).item ?? null)}>
                    <Play className="size-4" aria-hidden />
                    Play<span className="sr-only"> the {entry.title} tour</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <section aria-labelledby="practice-sample" className="flex flex-col gap-3">
        <h2 id="practice-sample" className="text-lg font-bold text-foreground">
          Sample page {activeTour ? `· ${activeTour.title}` : ""}
        </h2>
        <p className="text-[15px] text-muted-foreground">
          {activeTour
            ? "Stand-ins for the buttons on the real page. The tour points at each one in turn."
            : "Play a tour, or choose Show me on a row, to walk through it here."}
        </p>
        <div ref={sampleRef} className="scroll-mt-6 rounded-3xl border border-dashed border-border bg-muted/30 p-4 sm:p-6">
          {activeTour ? (
            <div className="flex flex-col gap-4">
              {activeTour.steps.map((step) => (
                <div key={step.id} className="flex flex-wrap items-center gap-3">
                  <span
                    data-coach={step.target}
                    className="inline-flex min-h-11 items-center rounded-[10px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground shadow-sm"
                  >
                    {step.sample}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[15px] text-muted-foreground">No tour running.</p>
          )}
        </div>
      </section>

      {activeTour && tour && (
        <CoachTourOverlay
          key={activeTour.id}
          tour={activeTour}
          stepIndex={tour.stepIndex}
          routeOk
          root={sampleRef}
          practice
          onBack={() => setTour((current) => (current ? { ...current, stepIndex: Math.max(0, current.stepIndex - 1) } : current))}
          onNext={() => {
            if (tour.stepIndex + 1 >= activeTour.steps.length) finishTour(true);
            else setTour({ ...tour, stepIndex: tour.stepIndex + 1 });
          }}
          onEnd={() => finishTour(false)}
        />
      )}
    </div>
  );
}
