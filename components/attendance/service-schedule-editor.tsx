"use client";

import { useMemo, useState, useTransition } from "react";
import { Clock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { saveServiceTimes } from "@/app/dashboard/attendance/setup/actions";
import type { SetupCampus, SetupServiceTime } from "@/lib/attendance/v2/setup";
import {
  DAY_NAMES,
  SERVICE_TEMPLATES,
  addClockMinutes,
  checkinWindow,
  clockMinutes,
  formatClock,
  suggestServiceName,
} from "@/lib/attendance/v2/setup-view";
import { isWorshipLabel } from "@/lib/attendance/v2/sunday-worship";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { TimePicker } from "@/components/ui/date-picker";

type Row = {
  key: string;
  id: string | null;
  label: string;
  /** False while the name is still the one suggested from the day and time. */
  named: boolean;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  campusId: string;
};

function toRow(service: SetupServiceTime): Row {
  return {
    key: service.id,
    id: service.id,
    label: service.label,
    named: true,
    dayOfWeek: service.dayOfWeek,
    startTime: service.startTime,
    endTime: service.endTime ?? "",
    campusId: service.campusId ?? "",
  };
}

function signature(rows: Row[]): string {
  return JSON.stringify(
    rows.map((row) => [row.id, row.label, row.dayOfWeek, row.startTime, row.endTime, row.campusId]),
  );
}

/**
 * The church's weekly services, as attendance sees them.
 *
 * The same rows the website and the phone assistant read, so a time changed
 * here changes everywhere. Check-in only ever opens around these, so each row
 * shows the window it produces with the church's current check-in rules — the
 * one thing a person setting times up actually wants to know.
 *
 * A new church starts from a template rather than an empty form; a new row
 * names itself from its day and time until someone types a name.
 */
export function ServiceScheduleEditor({
  serviceTimes,
  campuses,
  isAdmin,
  onSaved,
  opensMinutesBefore,
  closesMinutesAfter,
}: {
  serviceTimes: SetupServiceTime[];
  campuses: SetupCampus[];
  isAdmin: boolean;
  onSaved: () => void;
  opensMinutesBefore: number;
  closesMinutesAfter: number;
}) {
  const [pending, startTransition] = useTransition();
  const [rows, setRows] = useState<Row[]>(() => serviceTimes.map(toRow));
  const saved = useMemo(() => signature(serviceTimes.map(toRow)), [serviceTimes]);
  const dirty = signature(rows) !== saved;
  const multiCampus = campuses.length > 1;
  const mainCampus = campuses.find((campus) => campus.isPrimary) ?? campuses[0] ?? null;
  // Name, day, starts, ends, remove: one line per service from lg up.
  const columns = "lg:grid-cols-[minmax(0,1fr)_9.5rem_8.5rem_8.5rem_auto]";

  const update = (key: string, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row) => {
        if (row.key !== key) return row;
        const next = { ...row, ...patch };
        // A name nobody typed follows the day and time it describes.
        if (!next.named && (patch.dayOfWeek !== undefined || patch.startTime !== undefined)) {
          next.label = suggestServiceName(next.dayOfWeek, next.startTime);
        }
        // Moving the start moves an end that was set, keeping the length.
        if (patch.startTime !== undefined) {
          const start = clockMinutes(row.startTime);
          const end = clockMinutes(row.endTime);
          if (start !== null && end !== null && end > start) {
            next.endTime = addClockMinutes(patch.startTime, end - start);
          }
        }
        return next;
      }),
    );

  const add = () =>
    setRows((current) => {
      const last = current[current.length - 1];
      const dayOfWeek = last?.dayOfWeek ?? 0;
      const startTime = last ? addClockMinutes(last.startTime, 120) : "10:00";
      return [
        ...current,
        {
          key: crypto.randomUUID(),
          id: null,
          label: suggestServiceName(dayOfWeek, startTime),
          named: false,
          dayOfWeek,
          startTime,
          endTime: addClockMinutes(startTime, 90),
          campusId: "",
        },
      ];
    });

  const applyTemplate = (templateId: string) => {
    const template = SERVICE_TEMPLATES.find((item) => item.id === templateId);
    if (!template) return;
    setRows(
      template.rows.map((row) => ({
        key: crypto.randomUUID(),
        id: null,
        label: row.label,
        named: false,
        dayOfWeek: row.dayOfWeek,
        startTime: row.startTime,
        endTime: row.endTime,
        campusId: "",
      })),
    );
  };

  const save = () => {
    startTransition(async () => {
      const result = await saveServiceTimes(
        rows.map((row) => ({
          id: row.id,
          label: row.label.trim() || suggestServiceName(row.dayOfWeek, row.startTime),
          dayOfWeek: row.dayOfWeek,
          startTime: row.startTime,
          endTime: row.endTime,
          campusId: row.campusId || null,
        })),
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setRows(result.data.serviceTimes.map(toRow));
      toast.success(
        `${result.data.serviceTimes.length} service ${result.data.serviceTimes.length === 1 ? "time" : "times"} saved. They show on Services and your website.`,
      );
      onSaved();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {rows.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-muted-foreground">
            Start from a common schedule, then adjust it, or add services one by one.
          </p>
          {isAdmin ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {SERVICE_TEMPLATES.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => applyTemplate(template.id)}
                  className="flex min-h-16 flex-col items-start gap-1 rounded-xl border border-border bg-background p-4 text-left transition-colors hover:border-accent hover:bg-brand-gold/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-sm font-semibold text-foreground">{template.title}</span>
                  <span className="text-sm text-muted-foreground">{template.detail}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {rows.length > 0 ? (
        // One compact line per service from lg up; the column names sit once
        // above the rows instead of over every field.
        <div
          aria-hidden
          className={cn("hidden gap-x-3 px-[13px] text-sm font-semibold text-muted-foreground lg:grid", columns)}
        >
          <span>Name</span>
          <span>Day</span>
          <span>Starts</span>
          <span>Ends</span>
        </div>
      ) : null}

      {rows.map((row) => {
        const open = checkinWindow({
          startTime: row.startTime,
          endTime: row.endTime || null,
          opensMinutesBefore,
          closesMinutesAfter,
        });
        const name = row.label || "this service";
        // Sunday worship is the main list on Services; everything else is
        // listed underneath it. Say where a service will show up.
        const onMainList =
          row.dayOfWeek === 0 &&
          isWorshipLabel(row.label.trim() || suggestServiceName(row.dayOfWeek, row.startTime));
        return (
          <fieldset
            key={row.key}
            disabled={!isAdmin || pending}
            className="flex flex-col gap-2 rounded-xl border border-border bg-background p-3"
          >
            <legend className="sr-only">{row.label || "New service"}</legend>
            <div className={cn("grid grid-cols-2 items-end gap-x-3 gap-y-2 lg:items-center", columns)}>
              <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm font-semibold text-foreground sm:col-span-1">
                <span className="lg:sr-only">Name</span>
                <Input
                  value={row.label}
                  maxLength={120}
                  placeholder={suggestServiceName(row.dayOfWeek, row.startTime)}
                  onChange={(event) =>
                    update(row.key, { label: event.target.value, named: true })
                  }
                />
              </label>
              <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm font-semibold text-foreground sm:col-span-1">
                <span className="lg:sr-only">Day</span>
                <Select
                  aria-label={`Day of ${name}`}
                  value={String(row.dayOfWeek)}
                  onChange={(event) => update(row.key, { dayOfWeek: Number(event.target.value) })}
                >
                  {DAY_NAMES.map((day, index) => (
                    <option key={day} value={index}>
                      {day}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-foreground">
                <span aria-hidden className="lg:sr-only">Starts</span>
                <TimePicker
                  aria-label={`${name} starts`}
                  value={row.startTime}
                  onChange={(value) => update(row.key, { startTime: value })}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-foreground">
                <span aria-hidden className="lg:sr-only">Ends</span>
                <TimePicker
                  aria-label={`${name} ends`}
                  value={row.endTime}
                  onChange={(value) => update(row.key, { endTime: value })}
                />
              </div>
              {isAdmin ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="col-span-2 w-fit text-muted-foreground hover:text-destructive lg:col-span-1"
                  aria-label={`Remove ${name}`}
                  onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                >
                  <Trash2 className="size-4" aria-hidden />
                  Remove
                </Button>
              ) : null}
            </div>

            {multiCampus ? (
              <label className="flex flex-col gap-1 text-sm font-semibold text-foreground sm:flex-row sm:items-center sm:gap-3">
                Campus
                <Select
                  className="sm:w-64"
                  value={row.campusId}
                  onChange={(event) => update(row.key, { campusId: event.target.value })}
                >
                  <option value="">
                    {mainCampus ? `Main (${mainCampus.name})` : "Main campus"}
                  </option>
                  {campuses.map((campus) => (
                    <option key={campus.id} value={campus.id}>
                      {campus.name}
                    </option>
                  ))}
                </Select>
              </label>
            ) : null}

            <p className="flex items-start gap-1.5 px-1 text-sm text-muted-foreground">
              <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Check-in open{" "}
                <span className="font-semibold text-foreground">
                  {formatClock(open.opens)} – {formatClock(open.closes)}
                </span>
                {row.endTime ? "" : " (no end time, so taken as 90 minutes)"}
                {onMainList ? "" : <>. Shows on Services under &ldquo;Other services on your schedule&rdquo;</>}
              </span>
            </p>
          </fieldset>
        );
      })}

      {isAdmin ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={add} disabled={pending || rows.length >= 20}>
            <Plus className="size-4" aria-hidden />
            Add a service
          </Button>
          <Button type="button" onClick={save} disabled={pending || !dirty}>
            {pending ? "Saving…" : "Save service times"}
          </Button>
          {dirty && rows.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRows(serviceTimes.map(toRow))}
              disabled={pending}
            >
              Undo changes
            </Button>
          ) : null}
        </div>
      ) : null}

      <p className="text-sm text-muted-foreground">
        Use the local time where the service is held. These are the same service
        times your website shows.
      </p>
    </div>
  );
}
