"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Lightbulb, RotateCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  COACH_ANCHOR_ATTRIBUTE,
  COACH_PARAM,
  coachRecovery,
  coachStepLabel,
  coachStorageKey,
  coachTour,
  isCoachTourId,
  nextCoachStep,
  parseCoachProgress,
  pickCoachAnchor,
  placeCoachMark,
  previousCoachStep,
  routeMatches,
  startCoachTour,
  withoutCoachParam,
  type CoachPlacement,
  type CoachProgress,
  type CoachRect,
  type CoachTargetState,
  type CoachTour,
} from "@/lib/onboarding/coach-tours";

/** How long a step looks for its button before offering Retry / Skip step. */
const TARGET_WAIT_MS = 4000;
/** Room kept for the phone bottom navigation. */
const PHONE_NAV_INSET = 80;
const RING_PAD = 6;
/** Stamped on the tour's own surfaces so they never count as the app's windows. */
const OVERLAY_ATTRIBUTE = "data-coach-overlay";
const APP_DIALOG_SELECTOR = `dialog[open]:not([${OVERLAY_ATTRIBUTE}]), [role="dialog"][aria-modal="true"]:not([${OVERLAY_ATTRIBUTE}])`;

// ---------------------------------------------------------------------------
// Finding the button
// ---------------------------------------------------------------------------

function anchorSelector(anchor: string): string {
  return `[${COACH_ANCHOR_ATTRIBUTE}="${anchor.replace(/["\\]/g, "\\$&")}"]`;
}

function isRendered(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.display !== "none";
}

function isDisabled(element: HTMLElement): boolean {
  return (element as HTMLButtonElement).disabled === true || element.getAttribute("aria-disabled") === "true";
}

/**
 * The first *visible* element carrying the anchor. Pages render some buttons
 * twice (a phone and a desktop version), and the first in the document is
 * often the hidden one, so `querySelector` alone would point at nothing.
 */
export function resolveCoachAnchor(
  root: ParentNode,
  anchor: string,
): { state: Exclude<CoachTargetState, "elsewhere">; element: HTMLElement | null } {
  const elements = Array.from(root.querySelectorAll<HTMLElement>(anchorSelector(anchor)));
  const picked = pickCoachAnchor(elements.map((el) => ({ rendered: isRendered(el), disabled: isDisabled(el) })));
  return { state: picked.state, element: picked.index >= 0 ? elements[picked.index] : null };
}

function toRect(element: HTMLElement): CoachRect {
  const box = element.getBoundingClientRect();
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function focusableIn(element: HTMLElement): HTMLElement | null {
  const selector = "a[href],button:not([disabled]),input:not([disabled]),select,textarea,label[for],[tabindex]:not([tabindex='-1'])";
  return element.matches(selector) ? element : element.querySelector<HTMLElement>(selector);
}

function appDialogOpen(): boolean {
  return document.querySelector(APP_DIALOG_SELECTOR) !== null;
}

type TargetStatus = { state: CoachTargetState | "searching"; rect: CoachRect | null };

// ---------------------------------------------------------------------------
// One step on screen
// ---------------------------------------------------------------------------

/**
 * The step card and the ring around the button it explains.
 *
 * A non-modal dialog: focus moves into it on every step and goes back where it
 * was when the tour ends; Escape ends the tour; Back and Next also answer the
 * arrow keys while focus is in the card; nothing behind it is blocked. It is
 * never drawn over its button (see `placeCoachMark`), it steps aside while one
 * of the app's own windows is open, and every problem has a way forward.
 */
export function CoachTourOverlay({
  tour,
  stepIndex,
  routeOk,
  onBack,
  onNext,
  onEnd,
  onGoToPage,
  root,
  practice = false,
}: {
  tour: CoachTour;
  stepIndex: number;
  /** False when the step belongs to another page. */
  routeOk: boolean;
  onBack: () => void;
  /** Next, Skip step, Done and the automatic advance all come through here. */
  onNext: () => void;
  onEnd: () => void;
  onGoToPage?: () => void;
  /** Where to look for buttons (the practice page's sample). Defaults to the page. */
  root?: React.RefObject<HTMLElement | null>;
  practice?: boolean;
}) {
  const step = tour.steps[Math.min(stepIndex, tour.steps.length - 1)];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex >= tour.steps.length - 1;
  const stepLabel = coachStepLabel(stepIndex, tour.steps.length);
  const titleId = React.useId();
  const bodyId = React.useId();

  const [mounted, setMounted] = React.useState(false);
  const [status, setStatus] = React.useState<TargetStatus>({ state: "searching", rect: null });
  const [placement, setPlacement] = React.useState<CoachPlacement | null>(null);
  const [retry, setRetry] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const targetRef = React.useRef<HTMLElement | null>(null);
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  const handlers = React.useRef({ onNext, onEnd, onBack });
  handlers.current = { onNext, onEnd, onBack };

  React.useEffect(() => {
    setMounted(true);
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    return () => {
      const back = returnFocusRef.current;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else if (targetRef.current?.isConnected) focusableIn(targetRef.current)?.focus({ preventScroll: true });
    };
  }, []);

  // Look for the button: now, whenever the page changes, and give up (with a
  // way forward) only after a few seconds. No blind delays.
  React.useEffect(() => {
    targetRef.current = null;
    if (!routeOk) {
      setStatus({ state: "elsewhere", rect: null });
      return;
    }
    setStatus({ state: "searching", rect: null });
    const scope: ParentNode = root?.current ?? document.body;
    let scrolled = false;
    let settled = false;
    let resize: ResizeObserver | null = null;

    const track = (element: HTMLElement) => {
      if (targetRef.current === element) return;
      targetRef.current = element;
      resize?.disconnect();
      if (typeof ResizeObserver !== "undefined") {
        resize = new ResizeObserver(() => {
          if (element.isConnected) setStatus((prev) => (prev.state === "ready" ? { state: "ready", rect: toRect(element) } : prev));
        });
        resize.observe(element);
      }
    };

    const check = (final: boolean) => {
      const found = resolveCoachAnchor(scope, step.target);
      if (found.state === "ready" || found.state === "disabled") {
        const element = found.element!;
        track(element);
        if (!scrolled) {
          scrolled = true;
          element.scrollIntoView({ block: "center", inline: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        }
        settled = true;
        setStatus({ state: "ready", rect: toRect(element) });
        return;
      }
      if (final || settled) {
        // Once it has been found, losing it is reported straight away; before
        // that, only when the wait is over.
        targetRef.current = null;
        setStatus({ state: found.state, rect: null });
      }
    };

    check(false);
    // Batched to one look per frame: pages change many attributes at once.
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        check(false);
      });
    });
    observer.observe(scope as Node, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden", "disabled", "aria-disabled", COACH_ANCHOR_ATTRIBUTE],
    });
    const timer = window.setTimeout(() => {
      if (!settled) check(true);
    }, TARGET_WAIT_MS);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      resize?.disconnect();
      window.clearTimeout(timer);
    };
  }, [step.target, routeOk, retry, root]);

  // Follow the button while the page scrolls or the window resizes or zooms.
  React.useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = targetRef.current;
        if (element?.isConnected) setStatus((prev) => (prev.state === "ready" ? { state: "ready", rect: toRect(element) } : prev));
      });
    };
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, []);

  React.useEffect(() => {
    const update = () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      setPlacement(
        placeCoachMark(status.state === "ready" ? status.rect : null, viewport, {
          bottomInset: viewport.width < 768 ? PHONE_NAV_INSET : 0,
        }),
      );
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [status]);

  // Step aside while one of the app's windows is open (it would cover the card
  // and make it unreachable). A step whose button opens that window moves on
  // once the window closes: the person did what the step asked.
  const advanceOnClose = step.advance?.kind === "dialog-opened";
  React.useEffect(() => {
    let sawDialog = false;
    const sync = () => {
      const open = appDialogOpen();
      setPaused(open);
      if (open) sawDialog = true;
      else if (sawDialog && advanceOnClose) {
        sawDialog = false;
        handlers.current.onNext();
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "aria-modal"] });
    return () => observer.disconnect();
  }, [step.id, advanceOnClose]);

  // Each step takes focus so it is read out, and so the keys below work.
  React.useEffect(() => {
    if (mounted && !paused) cardRef.current?.focus({ preventScroll: true });
  }, [mounted, paused, stepIndex]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || appDialogOpen()) return;
      event.preventDefault();
      handlers.current.onEnd();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!mounted || paused || !placement) return null;

  const ring = status.state === "ready" ? status.rect : null;
  const problem =
    status.state !== "ready" && status.state !== "searching" ? coachRecovery(status.state, step) : null;

  return createPortal(
    <>
      {ring && (
        <div
          aria-hidden
          {...{ [OVERLAY_ATTRIBUTE]: "" }}
          className="pointer-events-none fixed z-[60] rounded-xl ring-4 ring-accent ring-offset-2 ring-offset-background motion-safe:transition-all motion-safe:duration-200"
          style={{
            top: ring.top - RING_PAD,
            left: ring.left - RING_PAD,
            width: ring.width + RING_PAD * 2,
            height: ring.height + RING_PAD * 2,
          }}
        />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        {...{ [OVERLAY_ATTRIBUTE]: "" }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "ArrowRight") {
            event.preventDefault();
            handlers.current.onNext();
          } else if (event.key === "ArrowLeft" && !isFirst) {
            event.preventDefault();
            handlers.current.onBack();
          }
        }}
        className="fixed z-[61] flex flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-card-hover outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:[animation:onboarding-step-in_0.2s_ease-out]"
        style={{
          top: placement.top ?? undefined,
          bottom: placement.bottom ?? undefined,
          left: placement.left,
          width: placement.width,
          maxHeight: placement.maxHeight,
        }}
      >
        <div className="min-h-0 flex-auto overflow-y-auto px-5 pb-3 pt-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-primary dark:text-accent">
            <Lightbulb className="size-4" aria-hidden />
            <span>{practice ? `Practice: ${tour.title}` : tour.title}</span>
            {stepLabel && <span className="ml-auto font-medium text-muted-foreground">{stepLabel}</span>}
          </div>
          <h2 id={titleId} className="mt-2 font-heading text-lg font-bold leading-snug text-foreground">
            {step.title}
          </h2>
          <p id={bodyId} className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">
            {step.body}
          </p>
          {advanceOnClose && status.state === "ready" && (
            <p className="mt-2 text-sm text-foreground/80">Try it now. The tour carries on when you&apos;re done, or choose Next.</p>
          )}
          {status.state === "searching" && (
            <p className="mt-2 text-sm text-muted-foreground" role="status">
              Finding this on the page…
            </p>
          )}
          {problem && (
            <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5 text-[15px] text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-100">
              <p role="status">{problem.message}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {problem.actions.includes("go-to-page") && onGoToPage && (
                  <Button type="button" size="sm" onClick={onGoToPage}>
                    Go to the page
                  </Button>
                )}
                {problem.actions.includes("retry") && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setRetry((value) => value + 1)}>
                    <RotateCw className="size-4" aria-hidden />
                    Retry
                  </Button>
                )}
                {problem.actions.includes("skip-step") && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => handlers.current.onNext()}>
                    {isLast ? "Finish the tour" : "Skip this step"}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-4 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={() => handlers.current.onEnd()}>
            {isLast ? "Close" : "Skip tour"}
          </Button>
          <div className="ml-auto flex gap-2">
            {!isFirst && (
              <Button type="button" variant="outline" size="sm" onClick={() => handlers.current.onBack()}>
                <ArrowLeft className="size-4" aria-hidden />
                Back
              </Button>
            )}
            <Button type="button" size="sm" onClick={() => handlers.current.onNext()}>
              {isLast ? "Done" : "Next"}
              {!isLast && <ArrowRight className="size-4" aria-hidden />}
            </Button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// The live tour on the dashboard
// ---------------------------------------------------------------------------

function readProgress(key: string): CoachProgress | null {
  try {
    return parseCoachProgress(window.localStorage.getItem(key), Date.now());
  } catch {
    return null;
  }
}

function writeProgress(key: string, progress: CoachProgress | null) {
  try {
    if (progress) window.localStorage.setItem(key, JSON.stringify(progress));
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode or blocked storage: the tour still runs, it just won't resume.
  }
}

/**
 * Mounted once in the dashboard. Starts the tour named by `?coach=` ("Show
 * me"), keeps this person's place across refreshes and pages, and sends them
 * to the right page when a step lives somewhere else.
 */
export function CoachTourProvider({ userId }: { userId: string }) {
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const router = useRouter();
  const storageKey = coachStorageKey(userId);
  const [progress, setProgress] = React.useState<CoachProgress | null>(null);
  const requested = params.get(COACH_PARAM);
  const search = params.toString();

  React.useEffect(() => {
    if (!isCoachTourId(requested)) setProgress(readProgress(storageKey));
    // Only on arrival; later changes come from this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // "Show me" always starts its tour from the first step, then the param goes
  // so a reload resumes rather than restarts.
  React.useEffect(() => {
    if (!isCoachTourId(requested)) return;
    const started = startCoachTour(requested, Date.now());
    setProgress(started);
    writeProgress(storageKey, started);
    router.replace(withoutCoachParam(pathname, search), { scroll: false });
  }, [requested, storageKey, router, pathname, search]);

  const update = React.useCallback(
    (next: CoachProgress | null) => {
      setProgress(next);
      writeProgress(storageKey, next);
    },
    [storageKey],
  );

  if (!progress || isCoachTourId(requested)) return null;

  const tour = coachTour(progress.tourId);
  const step = tour.steps[progress.stepIndex];
  const routeOk = routeMatches(step.route, pathname, withoutCoachParam("", search).replace(/^\?/, ""));

  return (
    <CoachTourOverlay
      key={tour.id}
      tour={tour}
      stepIndex={progress.stepIndex}
      routeOk={routeOk}
      onBack={() => update(previousCoachStep(progress, Date.now()))}
      onNext={() => update(nextCoachStep(progress, Date.now()))}
      onEnd={() => update(null)}
      onGoToPage={() => router.push(step.route)}
    />
  );
}
