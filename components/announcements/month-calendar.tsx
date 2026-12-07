"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Megaphone,
  Radio,
  Users,
} from "lucide-react";
import { AnnouncementSubmittedView } from "@/components/announcements/announcement-submitted-view";
import { useAnnouncementComposer } from "@/components/announcements/composer-context";
import { CreateEventDialog } from "@/components/announcements/create-event-dialog";
import { DeleteEventButton } from "@/components/announcements/delete-event-button";
import {
  EventAttendanceEditor,
  type EventAttendanceCampus,
} from "@/components/announcements/event-attendance-editor";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/page-header";
import {
  DayLayerList,
  LayerChip,
  LayerLegend,
  LayerToggles,
} from "@/components/announcements/calendar-layer-ui";
import type { CalendarLayersPayload } from "@/lib/announcements/calendar-layer-data";
import {
  layerItemsForDay,
  localDateKey,
  monthGridRange,
  serializeLayers,
  shownLayers,
  toggleLayer,
  type CalendarLayerKey,
} from "@/lib/announcements/calendar-layers";
import { describeWhen } from "@/lib/announcements/composer";
import type { AnnouncementRow } from "@/lib/queries/announcements";
import type { CalendarEventPreview } from "@/lib/integrations/types";
import type { AttendanceSetupPolicy } from "@/lib/attendance/v2/setup";
import type { EventAttendanceSettings } from "@/lib/attendance/v2/event-attendance-types";
import {
  addMonths,
  buildMonthGridCells,
  eventOverlapsDay,
  eventStartDay,
  formatDayAgendaHeading,
  formatEventStart,
  formatMonthYear,
  getMonthWindow,
  getWeekdayLabels,
  startOfDay,
} from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";

type MonthCalendarProps = {
  initialYear: number;
  initialMonthIndex: number;
  initialEvents: CalendarEventPreview[];
  initialPublishedByGoogleId: Record<string, string>;
  initialPublishedAnnouncements: Record<string, AnnouncementRow>;
  /** Events put in this week's email from the weekly queue. */
  initialEmailQueuedEventIds?: string[];
  /** Any calendar at all — Google, iCloud, or both. */
  calendarConnected: boolean;
  /** False when the only calendar is a read-only iCloud link. */
  canCreateEvents: boolean;
  initialAttendanceByEventId: Record<string, EventAttendanceSettings>;
  attendanceCampuses: EventAttendanceCampus[];
  attendancePolicy: AttendanceSetupPolicy;
  isAdmin: boolean;
  timeZone: string | null;
  /** Group meetings, service times, birthdays and anniversaries for the first month. */
  initialLayers?: CalendarLayersPayload;
  /** Where this person's layer choice is remembered in this browser. */
  layerStorageId?: string;
};

const MAX_CHIPS_PER_CELL = 2;
/** Events and layer items together; events keep their two places first. */
const MAX_ITEMS_PER_CELL = 3;
const NO_LAYERS: CalendarLayersPayload = { available: ["events"], items: [], from: "", to: "" };

/*
 * Tints of the church's accent. Theme colours are plain `var(--accent)` hex
 * values, and Tailwind 3 cannot put an opacity modifier on those: `bg-accent/15`
 * compiles to nothing, which is why the selected day used to show no highlight
 * at all. `color-mix` does the same job for real.
 */
const NOT_ANNOUNCED_TINT =
  "border-[color:color-mix(in_srgb,var(--accent)_60%,transparent)] bg-[color:color-mix(in_srgb,var(--accent)_15%,transparent)] text-foreground";
const NOT_ANNOUNCED_HOVER =
  "hover:bg-[color:color-mix(in_srgb,var(--accent)_25%,transparent)]";
const POSTED_TINT = "border-border bg-secondary text-secondary-foreground";

function eventChipClassName(opts: {
  published: boolean;
  selected: boolean;
}): string {
  const { published, selected } = opts;
  return cn(
    "flex w-full flex-col gap-0.5 rounded-md border px-1.5 py-1 text-left leading-tight transition-colors",
    published ? POSTED_TINT : cn(NOT_ANNOUNCED_TINT, NOT_ANNOUNCED_HOVER),
    selected &&
      "ring-2 ring-accent ring-offset-1 ring-offset-background shadow-sm",
  );
}

/** The day the calendar lands on for a month: today in this month, else the 1st. */
function defaultDayForMonth(year: number, monthIndex: number): Date {
  const now = new Date();
  return now.getFullYear() === year && now.getMonth() === monthIndex
    ? startOfDay(now)
    : new Date(year, monthIndex, 1);
}

/**
 * The month grid and the announcement panel beside it are one control: the
 * panel always describes the selected day. Clicking a day lists that day's
 * events (or offers to create one); clicking an event opens it. Nothing from a
 * previously selected day can stay on screen, because the open event is looked
 * up among the selected day's events rather than kept as its own copy.
 */
export function MonthCalendar({
  initialYear,
  initialMonthIndex,
  initialEvents,
  initialPublishedByGoogleId,
  initialPublishedAnnouncements,
  initialEmailQueuedEventIds,
  calendarConnected,
  canCreateEvents,
  initialAttendanceByEventId,
  attendanceCampuses,
  attendancePolicy,
  isAdmin,
  timeZone,
  initialLayers = NO_LAYERS,
  layerStorageId,
}: MonthCalendarProps) {
  const router = useRouter();
  const { openComposer, setSelectedDate } = useAnnouncementComposer();
  const [year, setYear] = useState(initialYear);
  const [monthIndex, setMonthIndex] = useState(initialMonthIndex);
  const [events, setEvents] = useState(initialEvents);
  const [publishedByGoogleId, setPublishedByGoogleId] = useState(
    initialPublishedByGoogleId,
  );
  const [publishedAnnouncements, setPublishedAnnouncements] = useState(
    initialPublishedAnnouncements,
  );
  const [attendanceByEventId, setAttendanceByEventId] = useState(
    initialAttendanceByEventId,
  );
  const [emailQueuedIds, setEmailQueuedIds] = useState(
    () => new Set(initialEmailQueuedEventIds ?? []),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [layers, setLayers] = useState(initialLayers);
  const [layerError, setLayerError] = useState(false);
  const availableKey = layers.available.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- same layers, same list
  const availableLayers = useMemo(() => layers.available, [availableKey]);
  // Everything shows until this browser's remembered choice is read after mount.
  const [shown, setShown] = useState<CalendarLayerKey[]>(() => [...initialLayers.available]);
  const layerRequest = useRef(0);
  useEffect(() => {
    if (!layerStorageId) return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(layerStorageId);
    } catch {
      stored = null;
    }
    setShown(shownLayers(stored, availableLayers));
  }, [layerStorageId, availableLayers]);
  const handleToggleLayer = (key: CalendarLayerKey) => {
    const next = toggleLayer(shown, key, availableLayers);
    setShown(next);
    if (key === "events" && !next.includes("events")) setSelectedEventId(null);
    if (!layerStorageId) return;
    try {
      window.localStorage.setItem(layerStorageId, serializeLayers(next, availableLayers));
    } catch {
      // Private browsing: the choice lasts for this visit only.
    }
  };
  const showEvents = shown.includes("events");
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<Date>(() => startOfDay(new Date()));
  useEffect(() => {
    const year = selectedDay.getFullYear();
    const month = String(selectedDay.getMonth() + 1).padStart(2, "0");
    const day = String(selectedDay.getDate()).padStart(2, "0");
    setSelectedDate(`${year}-${month}-${day}`);
  }, [selectedDay, setSelectedDate]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shownMonth = useRef({ year: initialYear, monthIndex: initialMonthIndex });
  shownMonth.current = { year, monthIndex };

  // The weekly queue above publishes too, then refreshes the page. Take the
  // fresh submitted state, and the fresh events when this month is still the
  // one on screen, so a publish there shows up here without a reload.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setPublishedByGoogleId(initialPublishedByGoogleId);
    setPublishedAnnouncements(initialPublishedAnnouncements);
    setEmailQueuedIds(new Set(initialEmailQueuedEventIds ?? []));
    if (
      shownMonth.current.year === initialYear &&
      shownMonth.current.monthIndex === initialMonthIndex
    ) {
      setEvents(initialEvents);
      setLayers(initialLayers);
    }
  }, [
    initialLayers,
    initialEvents,
    initialPublishedByGoogleId,
    initialPublishedAnnouncements,
    initialEmailQueuedEventIds,
    initialYear,
    initialMonthIndex,
  ]);

  const today = useMemo(() => new Date(), []);

  const cells = useMemo(
    () => buildMonthGridCells(year, monthIndex, today),
    [year, monthIndex, today],
  );

  const eventsForDay = useCallback(
    (day: Date) =>
      events
        .filter((e) => eventOverlapsDay(e, day))
        .sort((a, b) => {
          // All-day events first, then by start time.
          if (Boolean(a.allDay) !== Boolean(b.allDay)) return a.allDay ? -1 : 1;
          return new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
        }),
    [events],
  );

  const layerItemsFor = useCallback(
    (day: Date) => layerItemsForDay(layers.items, localDateKey(day), shown),
    [layers.items, shown],
  );

  const dayEvents = eventsForDay(selectedDay);
  const dayLayerItems = layerItemsFor(selectedDay);
  const selectedEvent = selectedEventId
    ? (dayEvents.find((e) => e.googleEventId === selectedEventId) ?? null)
    : null;

  /** The extra layers load beside the events; a failure leaves the events alone. */
  const fetchLayers = useCallback(async (y: number, m: number) => {
    const request = ++layerRequest.current;
    const { from, to } = monthGridRange(y, m);
    try {
      const res = await fetch(
        `/api/announcements/calendar-layers?from=${from}&to=${to}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error("layers");
      const data = (await res.json()) as CalendarLayersPayload;
      if (request !== layerRequest.current) return;
      // No connected calendar: there are no church events to switch on.
      setLayers(
        calendarConnected
          ? data
          : { ...data, available: data.available.filter((key) => key !== "events") },
      );
      setLayerError(false);
    } catch {
      if (request !== layerRequest.current) return;
      setLayers((previous) => ({ ...previous, items: [], from, to }));
      setLayerError(true);
    }
  }, [calendarConnected]);

  const hasExtraLayers = initialLayers.available.some((key) => key !== "events");

  const fetchMonth = useCallback(
    async (y: number, m: number, preferredGoogleId?: string) => {
      const { startISO, endISO } = getMonthWindow(y, m);
      if (hasExtraLayers) void fetchLayers(y, m);
      if (!calendarConnected) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/announcements/calendar?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}`,
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error ?? "We couldn't load this month.");
        }
        const nextEvents: CalendarEventPreview[] = data.events ?? [];
        setEvents(nextEvents);
        setPublishedByGoogleId(data.publishedByGoogleId ?? {});
        setPublishedAnnouncements(data.publishedAnnouncements ?? {});
        setAttendanceByEventId(data.attendanceByEventId ?? {});
        setEmailQueuedIds(new Set(data.emailQueuedEventIds ?? []));
        if (preferredGoogleId) {
          const preferred = nextEvents.find(
            (e) => e.googleEventId === preferredGoogleId,
          );
          if (preferred) {
            setSelectedDay(eventStartDay(preferred));
            setSelectedEventId(preferred.googleEventId);
          }
        }
      } catch {
        setError(
          "We couldn't load this month of your calendar. Try again, or reconnect your calendar in Settings.",
        );
      } finally {
        setLoading(false);
      }
    },
    [fetchLayers, hasExtraLayers, calendarConnected],
  );

  const goToMonth = (y: number, m: number, day?: Date) => {
    setYear(y);
    setMonthIndex(m);
    setSelectedDay(day ?? defaultDayForMonth(y, m));
    setSelectedEventId(null);
    void fetchMonth(y, m);
  };

  const goPrev = () => {
    const next = addMonths(year, monthIndex, -1);
    goToMonth(next.year, next.monthIndex);
  };

  const goNext = () => {
    const next = addMonths(year, monthIndex, 1);
    goToMonth(next.year, next.monthIndex);
  };

  const goToday = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    if (y !== year || m !== monthIndex) {
      goToMonth(y, m, startOfDay(now));
      return;
    }
    setSelectedDay(startOfDay(now));
    setSelectedEventId(null);
  };

  /** On small screens the panel sits under the grid; bring it into view. */
  const revealPanel = () => {
    const panel = panelRef.current;
    if (!panel || typeof window === "undefined") return;
    if (window.matchMedia("(min-width: 1280px)").matches) return;
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleDayClick = (day: Date) => {
    setSelectedDay(startOfDay(day));
    setSelectedEventId(null);
    revealPanel();
  };

  /** A chip opens its event on the day it was clicked, even mid-way through a multi-day event. */
  const handleChipClick = (event: CalendarEventPreview, day: Date) => {
    setSelectedDay(startOfDay(day));
    setSelectedEventId(event.googleEventId);
    revealPanel();
  };

  /** Back to "not announced" at once; the refresh the dialog starts confirms it. */
  const handleTakenDown = (eventId: string) => {
    const without = <T,>(record: Record<string, T>) => {
      const next = { ...record };
      delete next[eventId];
      return next;
    };
    setPublishedByGoogleId(without);
    setPublishedAnnouncements(without);
  };

  /** Takes a deleted event off the grid at once; the refresh confirms it. */
  const handleEventDeleted = (eventId: string) => {
    const without = <T,>(record: Record<string, T>) => {
      const next = { ...record };
      delete next[eventId];
      return next;
    };
    setEvents((prev) => prev.filter((e) => e.googleEventId !== eventId));
    setPublishedByGoogleId(without);
    setPublishedAnnouncements(without);
    setAttendanceByEventId(without);
    setSelectedEventId(null);
    router.refresh();
  };

  const handleEventCreated = (
    event: CalendarEventPreview,
    attendance?: EventAttendanceSettings | null,
  ) => {
    const eventDay = eventStartDay(event);
    const y = eventDay.getFullYear();
    const m = eventDay.getMonth();
    setSelectedDay(eventDay);

    if (y !== year || m !== monthIndex) {
      setYear(y);
      setMonthIndex(m);
      void fetchMonth(y, m, event.googleEventId);
      return;
    }

    setEvents((prev) =>
      prev.some((e) => e.googleEventId === event.googleEventId)
        ? prev
        : [...prev, event],
    );
    setSelectedEventId(event.googleEventId);
    if (attendance) {
      setAttendanceByEventId((previous) => ({
        ...previous,
        [event.googleEventId]: attendance,
      }));
    }
  };

  const selectedIsPublished = selectedEvent
    ? Boolean(publishedByGoogleId[selectedEvent.googleEventId])
    : false;

  const selectedAnnouncement = selectedEvent
    ? publishedAnnouncements[selectedEvent.googleEventId]
    : null;

  const dayHeading = formatDayAgendaHeading(selectedDay);

  // Nothing to show at all: "From your calendar" already offers to connect one.
  if (!calendarConnected && !hasExtraLayers) return null;

  const announceSelected = (event: CalendarEventPreview) =>
    openComposer({
      kind: "calendar",
      event,
      announcementId: publishedByGoogleId[event.googleEventId] ?? null,
    });

  return (
    <section aria-labelledby="church-calendar-heading" data-coach="events-calendar" className="flex flex-col gap-4">
      <SectionHeader
        id="church-calendar-heading"
        title="Church calendar"
        description={
          calendarConnected
            ? "Pick any day to see its events, announce one, or add a new event."
            : "Group meetings, service times and birthdays by day. Connect Google or Apple Calendar in Settings to see and announce your events here too."
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={goPrev}
            disabled={loading}
            aria-label="Previous month"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <h2 className="min-w-[10rem] text-center font-heading text-xl font-semibold">
            {formatMonthYear(year, monthIndex)}
          </h2>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={goNext}
            disabled={loading}
            aria-label="Next month"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {loading && (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
          <Button type="button" variant="outline" onClick={goToday}>
            Today
          </Button>
          {canCreateEvents && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(true)}
            >
              <CalendarPlus className="size-4" strokeWidth={1.75} />
              New event
            </Button>
          )}
        </div>
      </div>

      <LayerToggles available={availableLayers} shown={shown} onToggle={handleToggleLayer} />

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-[15px] text-destructive"
        >
          {error}
        </p>
      )}

      {layerError && (
        <p role="status" className="text-sm text-muted-foreground">
          We couldn&apos;t load group meetings, service times or birthdays for this month. Your events are still here.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="w-full overflow-hidden rounded-xl border border-border bg-card shadow-card dark:shadow-none">
            <div className="grid grid-cols-7 border-b border-border bg-primary text-primary-foreground dark:bg-secondary dark:text-secondary-foreground">
              {getWeekdayLabels().map((label) => (
                <div
                  key={label}
                  className="px-2 py-3 text-center font-heading text-sm font-semibold uppercase tracking-wide"
                >
                  <span className="hidden sm:inline">{label}</span>
                  <span className="sm:hidden">{label.slice(0, 1)}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {cells.map((cell) => {
                const cellEvents = showEvents ? eventsForDay(cell.date) : [];
                const visible = cellEvents.slice(0, MAX_CHIPS_PER_CELL);
                const cellLayerItems = layerItemsFor(cell.date);
                const visibleLayerItems = cellLayerItems.slice(
                  0,
                  Math.max(0, MAX_ITEMS_PER_CELL - visible.length),
                );
                const overflow =
                  cellEvents.length - visible.length +
                  cellLayerItems.length - visibleLayerItems.length;
                const otherCount = cellLayerItems.length;
                const isSelected =
                  startOfDay(cell.date).getTime() ===
                  startOfDay(selectedDay).getTime();

                return (
                  <button
                    key={cell.date.toISOString()}
                    type="button"
                    onClick={() => handleDayClick(cell.date)}
                    aria-pressed={isSelected}
                    aria-label={`${formatDayAgendaHeading(cell.date)}, ${
                      cellEvents.length === 0
                        ? "no events"
                        : `${cellEvents.length} event${cellEvents.length === 1 ? "" : "s"}`
                    }${
                      otherCount === 0
                        ? ""
                        : `, ${otherCount} more on the calendar`
                    }`}
                    className={cn(
                      "min-h-[5.5rem] border-b border-r border-border p-1.5 text-left transition-all sm:min-h-[7rem] lg:min-h-[8rem]",
                      !isSelected &&
                        "hover:bg-[color:color-mix(in_srgb,var(--accent)_10%,transparent)]",
                      !cell.isCurrentMonth &&
                        "bg-[color:color-mix(in_srgb,var(--muted)_45%,transparent)]",
                      cell.isToday &&
                        !isSelected &&
                        "ring-2 ring-inset ring-[color:color-mix(in_srgb,var(--accent)_55%,transparent)]",
                      isSelected &&
                        "bg-[color:color-mix(in_srgb,var(--accent)_22%,transparent)] ring-2 ring-inset ring-accent",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex size-8 items-center justify-center rounded-full text-sm font-medium",
                        cell.isToday && "bg-accent text-accent-foreground font-semibold",
                        isSelected && !cell.isToday && "bg-primary text-primary-foreground",
                        !cell.isCurrentMonth && "text-muted-foreground",
                      )}
                    >
                      {cell.dayOfMonth}
                    </span>
                    <div className="mt-1 flex flex-col gap-1">
                      {visible.map((event) => {
                        const published = Boolean(
                          publishedByGoogleId[event.googleEventId],
                        );
                        const attendance = attendanceByEventId[event.googleEventId];
                        const selected =
                          isSelected &&
                          selectedEvent?.googleEventId === event.googleEventId;
                        return (
                          <span
                            key={event.googleEventId}
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleChipClick(event, cell.date);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                handleChipClick(event, cell.date);
                              }
                            }}
                            className={eventChipClassName({ published, selected })}
                          >
                            <span className="flex items-center gap-1">
                              {published && (
                                <Check className="size-3.5 shrink-0 text-accent" />
                              )}
                              {attendance?.enabled && (
                                attendance.automaticEnabled ? (
                                  <Radio className="size-3 shrink-0 text-accent" />
                                ) : (
                                  <Users className="size-3 shrink-0 text-accent/80" />
                                )
                              )}
                              <span
                                className={cn(
                                  "truncate text-xs font-bold tabular-nums",
                                  !published && "text-accent",
                                )}
                              >
                                {formatEventStart(event)}
                              </span>
                            </span>
                            <span className="line-clamp-2 text-xs font-semibold text-foreground">
                              {event.title}
                            </span>
                          </span>
                        );
                      })}
                      {visibleLayerItems.map((item) => (
                        <LayerChip key={item.id} item={item} />
                      ))}
                      {overflow > 0 && (
                        <span className="rounded px-1 text-xs font-semibold text-accent">
                          +{overflow} more
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            {showEvents && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className={cn("inline-block size-3 rounded border", NOT_ANNOUNCED_TINT)} />
                  Not announced yet
                </span>
                <span className="mx-2">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className={cn("inline-block size-3 rounded border", POSTED_TINT)} />
                  <Check className="size-3.5 text-accent" />
                  Posted
                </span>
              </>
            )}
            <LayerLegend shown={shown} leadingSeparator={showEvents} />
          </p>
        </div>

        {/* Wide screens: exactly as tall as the calendar; long panels scroll inside. */}
        <div ref={panelRef} className="relative w-full scroll-mt-4">
          <Card className="xl:absolute xl:inset-0 xl:overflow-y-auto">
            {selectedEvent ? (
              <>
                <CardHeader className="gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedEventId(null)}
                      className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ArrowLeft className="size-4" />
                      {dayEvents.length > 1
                        ? `All ${dayEvents.length} events on ${dayHeading}`
                        : `Back to ${dayHeading}`}
                    </button>
                    {isAdmin && (
                      <DeleteEventButton
                        key={selectedEvent.googleEventId}
                        event={selectedEvent}
                        announcement={selectedAnnouncement}
                        queuedForWeeklyEmail={emailQueuedIds.has(
                          selectedEvent.googleEventId,
                        )}
                        attendance={attendanceByEventId[selectedEvent.googleEventId]}
                        onDeleted={handleEventDeleted}
                      />
                    )}
                  </div>
                  <CardTitle>{selectedEvent.title}</CardTitle>
                  <CardDescription className="text-[15px]">
                    {describeWhen(
                      {
                        startAt: selectedEvent.startAt,
                        endAt: selectedEvent.endAt,
                        allDay: Boolean(selectedEvent.allDay),
                      },
                      timeZone,
                    )}
                    {selectedEvent.location ? ` · ${selectedEvent.location}` : ""}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-6">
                  {selectedIsPublished ? (
                    selectedAnnouncement ? (
                      <AnnouncementSubmittedView
                        announcement={selectedAnnouncement}
                        eventHtmlLink={selectedEvent.htmlLink}
                        calendarSource={selectedEvent.source}
                        queuedForWeeklyEmail={emailQueuedIds.has(
                          selectedEvent.googleEventId,
                        )}
                        isAdmin={isAdmin}
                        timeZone={timeZone}
                        onChange={() =>
                          openComposer({
                            kind: "change",
                            item: {
                              announcement: selectedAnnouncement,
                              undated: false,
                              queuedForWeeklyEmail: emailQueuedIds.has(
                                selectedEvent.googleEventId,
                              ),
                              calendar: {
                                source: selectedEvent.source === "apple" ? "apple" : "google",
                                readOnly: Boolean(selectedEvent.readOnly),
                              },
                            },
                          })
                        }
                        onTakenDown={() => handleTakenDown(selectedEvent.googleEventId)}
                      />
                    ) : (
                      <p className="text-[15px] text-muted-foreground">
                        This event is posted. Refresh the page to see where it went.
                      </p>
                    )
                  ) : (
                    <div className="flex flex-col gap-3">
                      {selectedEvent.description?.trim() && (
                        <p className="line-clamp-4 whitespace-pre-wrap text-[15px] text-foreground/85">
                          {selectedEvent.description.trim()}
                        </p>
                      )}
                      <p className="text-[15px] text-muted-foreground">
                        Not announced yet. Announce it to share it with your church.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="self-start"
                        onClick={() => announceSelected(selectedEvent)}
                      >
                        <Megaphone aria-hidden strokeWidth={1.75} />
                        Announce
                      </Button>
                    </div>
                  )}
                  <EventAttendanceEditor
                    event={selectedEvent}
                    campuses={attendanceCampuses}
                    policy={attendancePolicy}
                    initial={attendanceByEventId[selectedEvent.googleEventId]}
                    canEdit={isAdmin}
                    onSaved={(settings) =>
                      setAttendanceByEventId((previous) => ({
                        ...previous,
                        [selectedEvent.googleEventId]: settings,
                      }))
                    }
                  />
                </CardContent>
              </>
            ) : (
              <>
                <CardHeader>
                  <CardTitle>{dayHeading}</CardTitle>
                  <CardDescription className="text-[15px]">
                    {!calendarConnected
                      ? dayLayerItems.length > 0
                        ? "What's on at your church this day."
                        : "Nothing on this day."
                      : !showEvents && dayEvents.length > 0
                      ? `${dayEvents.length} event${dayEvents.length === 1 ? " is" : "s are"} hidden. Turn on Events above to see ${dayEvents.length === 1 ? "it" : "them"}.`
                      : dayEvents.length === 0
                      ? dayLayerItems.length > 0
                        ? "No events this day."
                        : "Nothing on the calendar this day."
                      : dayEvents.length === 1
                        ? "1 event this day. Choose it to announce it."
                        : `${dayEvents.length} events this day. Choose one to announce it.`}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-6">
                  {!showEvents ? null : dayEvents.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      <ul className="flex flex-col gap-2">
                        {dayEvents.map((event) => {
                          const published = Boolean(
                            publishedByGoogleId[event.googleEventId],
                          );
                          const attendance = attendanceByEventId[event.googleEventId];
                          return (
                            <li key={event.googleEventId}>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedEventId(event.googleEventId)
                                }
                                className={cn(
                                  "group flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                                  published
                                    ? cn(POSTED_TINT, "hover:brightness-95")
                                    : cn(NOT_ANNOUNCED_TINT, NOT_ANNOUNCED_HOVER),
                                )}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-1.5">
                                    {published && (
                                      <Check className="size-3.5 shrink-0 text-accent" />
                                    )}
                                    <span className="text-sm font-bold tabular-nums text-accent">
                                      {formatEventStart(event)}
                                    </span>
                                    {attendance?.enabled && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 text-sm font-medium text-accent">
                                        {attendance.automaticEnabled ? (
                                          <>
                                            <Radio className="size-3" />
                                            <span>Auto attendance</span>
                                          </>
                                        ) : (
                                          <>
                                            <Users className="size-3" />
                                            <span>Attendance</span>
                                          </>
                                        )}
                                      </span>
                                    )}
                                  </span>
                                  <span className="mt-0.5 block text-[15px] font-semibold text-foreground">
                                    {event.title}
                                  </span>
                                  {event.location ? (
                                    <span className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                                      <MapPin className="size-3.5 shrink-0" />
                                      <span className="truncate">{event.location}</span>
                                    </span>
                                  ) : null}
                                </span>
                                <span className="shrink-0 self-center text-sm font-semibold text-foreground">
                                  {published ? "Open" : "Announce"}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {canCreateEvents && (
                        <Button
                          type="button"
                          variant="outline"
                          className="self-start"
                          onClick={() => setCreateOpen(true)}
                        >
                          <CalendarPlus className="size-4" strokeWidth={1.75} />
                          Add another event this day
                        </Button>
                      )}
                    </div>
                  ) : canCreateEvents ? (
                    <button
                      type="button"
                      onClick={() => setCreateOpen(true)}
                      className="flex w-full flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-10 text-center transition-colors hover:border-accent hover:bg-[color:color-mix(in_srgb,var(--accent)_6%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <CalendarPlus
                        className="size-6 text-accent"
                        strokeWidth={1.75}
                      />
                      <span className="text-[15px] font-semibold text-foreground">
                        Create a new event for this day.
                      </span>
                    </button>
                  ) : (
                    <p className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-[15px] text-muted-foreground">
                      Nothing on this day. Add an event in Apple Calendar and
                      it will show up here within a few minutes.
                    </p>
                  )}
                  <DayLayerList items={dayLayerItems} />
                </CardContent>
              </>
            )}
          </Card>
        </div>
      </div>

      <CreateEventDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultDate={selectedDay}
        timeZone={timeZone}
        attendanceCampuses={attendanceCampuses}
        attendancePolicy={attendancePolicy}
        onCreated={handleEventCreated}
      />
    </section>
  );
}
