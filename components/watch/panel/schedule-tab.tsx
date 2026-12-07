"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Bell, BellRing, CalendarDays, CalendarPlus, ChevronDown, Globe } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { postToApp } from "@/lib/watch/app-bridge";
import type { WatchPageData, WatchServiceItem } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

import { countdownParts, formatServiceDay, formatServiceTime, timeZoneCity } from "../format";
import { useNow } from "../hooks";
import { WatchMenu, watchMenuItemClass } from "../menu";

function supportedTimeZones(): string[] {
  try {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    return intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

export function ScheduleTab({
  data,
  googleCalendarLinks,
  inApp,
  onRequestSignIn,
}: {
  data: WatchPageData;
  /** Built on the server, keyed by service id. */
  googleCalendarLinks: Record<string, string>;
  inApp: boolean;
  onRequestSignIn: () => void;
}) {
  const { church, schedule } = data;
  const [timeZone, setTimeZone] = useState(church.timeZone);
  const [browserZone, setBrowserZone] = useState<string | null>(null);
  const [allZones, setAllZones] = useState<string[]>([]);
  const [reminded, setReminded] = useState(() => new Set(data.remindedServiceIds));
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null);
  const now = useNow(15_000);
  const zoneId = useId();

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) {
      setBrowserZone(zone);
      setTimeZone(zone);
    }
    setAllZones(supportedTimeZones());
  }, []);

  useEffect(() => {
    setReminded(new Set(data.remindedServiceIds));
  }, [data.remindedServiceIds]);

  const otherZones = useMemo(
    () => allZones.filter((zone) => zone !== church.timeZone && zone !== browserZone),
    [allZones, church.timeZone, browserZone],
  );

  const toggleReminder = async (service: WatchServiceItem) => {
    if (!data.member) {
      onRequestSignIn();
      return;
    }
    const on = reminded.has(service.id);
    setPending(service.id);
    setMessage(null);
    setReminded((current) => {
      const next = new Set(current);
      if (on) next.delete(service.id);
      else next.add(service.id);
      return next;
    });
    try {
      const res = await fetch("/api/watch/reminders", {
        method: on ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: church.slug, eventId: service.id }),
      });
      if (res.status === 401) {
        setReminded((current) => {
          const next = new Set(current);
          next.delete(service.id);
          return next;
        });
        onRequestSignIn();
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "");
      }
      setMessage({
        id: service.id,
        text: on ? "Reminder removed." : "We'll email you 15 minutes before it starts.",
      });
    } catch (error) {
      setReminded((current) => {
        const next = new Set(current);
        if (on) next.add(service.id);
        else next.delete(service.id);
        return next;
      });
      const text = error instanceof Error && error.message ? error.message : "We couldn't update your reminder. Please try again.";
      setMessage({ id: service.id, text });
    } finally {
      setPending(null);
    }
  };

  if (schedule.length === 0) {
    return (
      <EmptyState
        compact
        icon={CalendarDays}
        title="No services scheduled yet"
        description={`When ${church.name} schedules its next online service, it will show up here.`}
      />
    );
  }

  const [next, ...rest] = schedule;
  const parts = now !== null ? countdownParts(next.startsAt, now) : null;

  const renderActions = (service: WatchServiceItem) => {
    const on = reminded.has(service.id);
    const icsHref = `/api/watch/ics?slug=${encodeURIComponent(church.slug)}&event=${encodeURIComponent(service.id)}&base=${encodeURIComponent(data.basePath)}`;
    const openInApp = (event: React.MouseEvent, href: string) => {
      if (!inApp) return;
      const absolute = new URL(href, window.location.href).toString();
      if (postToApp({ type: "openExternal", url: absolute })) event.preventDefault();
    };
    const google = googleCalendarLinks[service.id];
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <WatchMenu
            align="start"
            triggerClassName="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-border bg-background px-3.5 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            trigger={
              <>
                <CalendarPlus className="size-4" aria-hidden />
                Add to calendar
                <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
              </>
            }
          >
            {(close) => (
              <>
                <a
                  role="menuitem"
                  href={icsHref}
                  download
                  className={watchMenuItemClass}
                  onClick={(event) => {
                    openInApp(event, icsHref);
                    close();
                  }}
                >
                  Apple Calendar
                </a>
                {google ? (
                  <a
                    role="menuitem"
                    href={google}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={watchMenuItemClass}
                    onClick={(event) => {
                      openInApp(event, google);
                      close();
                    }}
                  >
                    Google Calendar
                  </a>
                ) : null}
                <a
                  role="menuitem"
                  href={icsHref}
                  download
                  className={watchMenuItemClass}
                  onClick={(event) => {
                    openInApp(event, icsHref);
                    close();
                  }}
                >
                  Outlook
                </a>
              </>
            )}
          </WatchMenu>
          <button
            type="button"
            aria-pressed={on}
            disabled={pending === service.id}
            onClick={() => void toggleReminder(service)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-[10px] border px-3.5 text-sm font-semibold transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
              on
                ? "border-transparent bg-[var(--watch-accent)] text-[var(--watch-accent-fg)]"
                : "border-border bg-background hover:bg-muted",
            )}
          >
            {on ? <BellRing className="size-4" aria-hidden /> : <Bell className="size-4" aria-hidden />}
            {on ? "Reminder set" : "Remind me"}
          </button>
        </div>
        {message?.id === service.id ? (
          <p role="status" className="text-xs text-muted-foreground">
            {message.text}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby={`${zoneId}-next`} className="rounded-2xl border border-border bg-card p-5">
        <p id={`${zoneId}-next`} className="text-sm font-medium text-muted-foreground">
          Next service
        </p>
        <h3 className="mt-1 font-heading text-xl font-semibold leading-snug">{next.title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {formatServiceDay(next.startsAt, timeZone)} · {formatServiceTime(next.startsAt, timeZone)}
          {next.speaker ? ` · ${next.speaker}` : ""}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2" aria-live="off">
          {(
            [
              ["days", parts?.days],
              ["hours", parts?.hours],
              ["minutes", parts?.minutes],
            ] as const
          ).map(([unit, value]) => (
            <div key={unit} className="rounded-xl bg-muted/70 px-3 py-3 text-center">
              <span className="block font-heading text-2xl font-semibold tabular-nums">
                {value === undefined ? "–" : value}
              </span>
              <span className="text-xs text-muted-foreground">
                {value === 1 ? unit.slice(0, -1) : unit}
              </span>
            </div>
          ))}
        </div>
        {parts?.past ? (
          <p className="mt-3 text-sm font-medium">This service is starting now.</p>
        ) : null}
        {next.description ? (
          <p className="mt-4 line-clamp-4 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {next.description}
          </p>
        ) : null}
        <div className="mt-4">{renderActions(next)}</div>
      </section>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={zoneId} className="flex items-center gap-2 text-sm font-medium">
          <Globe className="size-4 text-muted-foreground" aria-hidden />
          Show times in
        </label>
        <select
          id={zoneId}
          value={timeZone}
          onChange={(event) => setTimeZone(event.target.value)}
          className="min-h-11 w-full rounded-[10px] border-[1.5px] border-border bg-background px-3 text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {browserZone && browserZone !== church.timeZone ? (
            <option value={browserZone}>Your time ({timeZoneCity(browserZone)})</option>
          ) : null}
          <option value={church.timeZone}>
            {browserZone === church.timeZone ? "Your time and church time" : "Church time"} (
            {timeZoneCity(church.timeZone)})
          </option>
          {otherZones.length > 0 ? (
            <optgroup label="Other time zones">
              {otherZones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        {browserZone && browserZone !== church.timeZone ? (
          <p className="text-xs text-muted-foreground">
            {church.name} is in {timeZoneCity(church.timeZone)} time.
          </p>
        ) : null}
      </div>

      {rest.length > 0 ? (
        <section aria-label="Later services" className="flex flex-col gap-3">
          <h3 className="text-sm font-medium text-muted-foreground">Coming up</h3>
          <ul className="flex flex-col gap-3">
            {rest.slice(0, 3).map((service) => (
              <li key={service.id} className="rounded-2xl border border-border bg-card p-4">
                <p className="font-semibold leading-snug">{service.title}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {formatServiceDay(service.startsAt, timeZone)} · {formatServiceTime(service.startsAt, timeZone)}
                  {service.speaker ? ` · ${service.speaker}` : ""}
                </p>
                <div className="mt-3">{renderActions(service)}</div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
