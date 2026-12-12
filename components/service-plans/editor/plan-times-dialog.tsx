"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { updatePlanAction, updatePlanTimesAction } from "@/app/dashboard/plans/actions";
import { Button } from "@/components/ui/button";
import { DatePicker, TimePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { Plan, TimeKind } from "@/lib/service-plans/types";

export type DraftPlanTime = { key: string; kind: TimeKind; label: string; date: string; time: string };

/** A plan time's local date and clock time in the church's zone. */
export function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** `date` moved by whole days, as YYYY-MM-DD. */
export function shiftDate(date: string, days: number): string {
  if (!days || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`; 0 when either is missing. */
export function daysBetween(from: string, to: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 0;
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

/**
 * The plan's date, title and times in one place, opened from the pencil on a
 * Rehearsal or Service time above the plan. Moving the date moves every time
 * with it at the same clock time, so the two never disagree.
 */
export function PlanDetailsDialog({
  open,
  onOpenChange,
  plan,
  timeZone,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: Pick<Plan, "id" | "isTemplate" | "date" | "title" | "series" | "times">;
  timeZone: string;
  onSaved: () => void | Promise<void>;
}) {
  const [date, setDate] = useState(plan.date ?? "");
  const [title, setTitle] = useState(plan.title ?? "");
  const [series, setSeries] = useState(plan.series ?? "");
  const [draft, setDraft] = useState<DraftPlanTime[]>([]);
  const [timesTouched, setTimesTouched] = useState(false);
  const [pending, start] = useTransition();

  // Fill the form each time it opens, not on every live update to the plan,
  // so someone else's change never wipes what is being typed.
  const filled = useRef(false);
  useEffect(() => {
    if (!open) {
      filled.current = false;
      return;
    }
    if (filled.current) return;
    filled.current = true;
    setDate(plan.date ?? "");
    setTitle(plan.title ?? "");
    setSeries(plan.series ?? "");
    setDraft(plan.times.map((t) => ({ key: t.id, kind: t.kind, label: t.label, ...localParts(t.startsAt, timeZone) })));
    setTimesTouched(false);
  }, [open, plan.date, plan.title, plan.series, plan.times, timeZone]);

  const editTimes = (next: (all: DraftPlanTime[]) => DraftPlanTime[]) => {
    setTimesTouched(true);
    setDraft(next);
  };
  const update = (key: string, patch: Partial<DraftPlanTime>) =>
    editTimes((all) => all.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  // The server moves saved times with the date; the draft follows here too so
  // what you see is what gets saved.
  const changeDate = (next: string) => {
    const days = daysBetween(date, next);
    setDate(next);
    if (days) setDraft((all) => all.map((t) => ({ ...t, date: shiftDate(t.date, days) })));
  };

  const save = () => {
    const detailsChanged =
      title.trim() !== (plan.title ?? "").trim() ||
      series.trim() !== (plan.series ?? "").trim() ||
      (!plan.isTemplate && date !== (plan.date ?? ""));
    if (!plan.isTemplate && !date) return void toast.error("Pick a date for this plan.");
    if (plan.isTemplate && !title.trim()) return void toast.error("Give the template a name.");
    if (!detailsChanged && !timesTouched) return onOpenChange(false);
    start(async () => {
      if (detailsChanged) {
        const result = await updatePlanAction(plan.id, { title, series, ...(plan.isTemplate ? {} : { date }) });
        if (!result.ok) return void toast.error(result.error);
      }
      if (timesTouched) {
        const result = await updatePlanTimesAction(
          plan.id,
          draft.map(({ kind, label, date: day, time }) => ({ kind, label, date: day, time })),
        );
        if (!result.ok) return void toast.error(result.error);
      }
      toast.success(
        plan.isTemplate
          ? timesTouched
            ? "Template name and times saved."
            : "Template renamed."
          : timesTouched
            ? "Plan date, title and times saved. Start times have been worked out again."
            : "Plan date and title saved. Times moved with the date.",
      );
      await onSaved();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <form
          className="flex min-h-0 flex-auto flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{plan.isTemplate ? "Template name and times" : "Date, title and times"}</DialogTitle>
            <DialogDescription>
              {plan.isTemplate
                ? "What this template is called, and the times a new plan starts with."
                : "Moving the date moves every time with it, at the same clock time."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-auto space-y-6 overflow-y-auto px-6 py-5">
            <div className={plan.isTemplate ? "grid gap-4" : "grid gap-4 sm:grid-cols-3"}>
              {!plan.isTemplate && (
                <div className="space-y-2">
                  <Label htmlFor="plan-date">Date</Label>
                  <DatePicker id="plan-date" value={date} onChange={changeDate} required />
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="plan-title">{plan.isTemplate ? "Name" : "Title (optional)"}</Label>
                <Input
                  id="plan-title"
                  value={title}
                  maxLength={120}
                  onChange={(e) => setTitle(e.target.value)}
                  required={plan.isTemplate}
                />
              </div>
              {!plan.isTemplate && (
                <div className="space-y-2">
                  <Label htmlFor="plan-series">Series (optional)</Label>
                  <Input id="plan-series" value={series} maxLength={120} onChange={(e) => setSeries(e.target.value)} />
                </div>
              )}
            </div>

            <section aria-labelledby="plan-times-title" className="space-y-3">
              <div className="space-y-1">
                <h3 id="plan-times-title" className="font-semibold">
                  Times
                </h3>
                <p className="text-sm text-muted-foreground">
                  Several times share one order. Start times follow the time you pick above the plan.
                </p>
              </div>
              {draft.length > 0 && (
                <div
                  aria-hidden
                  className="hidden gap-3 px-[13px] text-sm font-semibold text-muted-foreground md:grid md:grid-cols-[minmax(0,1fr)_9rem_11rem_8.5rem_auto]"
                >
                  <span>Label</span>
                  <span>Kind</span>
                  <span>Date</span>
                  <span>Time</span>
                </div>
              )}
              {draft.map((t) => {
                const name = t.label || "this time";
                return (
                  <div
                    key={t.key}
                    role="group"
                    aria-label={name}
                    className="grid grid-cols-2 items-end gap-3 rounded-xl border border-border p-3 md:grid-cols-[minmax(0,1fr)_9rem_11rem_8.5rem_auto] md:items-center"
                  >
                    <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1">
                      <Label htmlFor={`pt-label-${t.key}`} className="md:sr-only">
                        Label
                      </Label>
                      <Input
                        id={`pt-label-${t.key}`}
                        value={t.label}
                        maxLength={60}
                        onChange={(e) => update(t.key, { label: e.target.value })}
                      />
                    </div>
                    <div className="col-span-2 min-w-0 space-y-1 sm:col-span-1">
                      <Label htmlFor={`pt-kind-${t.key}`} className="md:sr-only">
                        Kind
                      </Label>
                      <Select
                        id={`pt-kind-${t.key}`}
                        value={t.kind}
                        onChange={(e) => update(t.key, { kind: e.target.value as TimeKind })}
                      >
                        <option value="service">Service</option>
                        <option value="rehearsal">Rehearsal</option>
                        <option value="other">Other</option>
                      </Select>
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor={`pt-date-${t.key}`} className="md:sr-only">
                        Date
                      </Label>
                      <DatePicker id={`pt-date-${t.key}`} value={t.date} onChange={(v) => update(t.key, { date: v })} />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <Label htmlFor={`pt-time-${t.key}`} className="md:sr-only">
                        Time
                      </Label>
                      <TimePicker
                        id={`pt-time-${t.key}`}
                        value={t.time}
                        onChange={(v) => update(t.key, { time: v })}
                        step={15}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="col-span-2 w-fit md:col-span-1"
                      aria-label={`Remove ${name}`}
                      onClick={() => editTimes((all) => all.filter((x) => x.key !== t.key))}
                    >
                      <Trash2 aria-hidden />
                      Remove
                    </Button>
                  </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  editTimes((all) => [
                    ...all,
                    {
                      key: crypto.randomUUID(),
                      kind: "service",
                      label: "Service",
                      date: all.at(-1)?.date ?? (date || new Date().toISOString().slice(0, 10)),
                      time: "11:00",
                    },
                  ])
                }
              >
                <Plus aria-hidden />
                Add a time
              </Button>
            </section>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
