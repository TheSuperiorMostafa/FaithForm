"use client";

import {
  CALENDAR_LAYERS,
  type CalendarLayerKey,
  type ExtraLayerKey,
  type LayerItem,
} from "@/lib/announcements/calendar-layers";
import { cn } from "@/lib/utils";

/**
 * Each layer's own colour. Events keep the church's accent; the others use
 * fixed hues that read in light and dark mode and stay apart from each other.
 */
export const LAYER_STYLES: Record<ExtraLayerKey, { dot: string; chip: string; row: string }> = {
  groups: {
    dot: "bg-sky-500",
    chip: "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-50",
    row: "border-l-sky-500",
  },
  services: {
    dot: "bg-violet-500",
    chip: "border-violet-300 bg-violet-50 text-violet-950 dark:border-violet-400/40 dark:bg-violet-500/15 dark:text-violet-50",
    row: "border-l-violet-500",
  },
  birthdays: {
    dot: "bg-rose-500",
    chip: "border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-400/40 dark:bg-rose-500/15 dark:text-rose-50",
    row: "border-l-rose-500",
  },
  anniversaries: {
    dot: "bg-amber-500",
    chip: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-50",
    row: "border-l-amber-500",
  },
};

const EVENTS_DOT = "bg-accent";
/** The Events switch when on: the same accent tint as an event not announced yet. */
const EVENTS_ON =
  "border-[color:color-mix(in_srgb,var(--accent)_60%,transparent)] bg-[color:color-mix(in_srgb,var(--accent)_15%,transparent)] text-foreground";

function layerLabel(key: CalendarLayerKey): string {
  return CALENDAR_LAYERS.find((layer) => layer.key === key)?.label ?? key;
}

/** "Show": one labelled switch per layer this person can see, in a row the loading state reserves. */
export function LayerToggles({
  available,
  shown,
  onToggle,
}: {
  available: readonly CalendarLayerKey[];
  shown: readonly CalendarLayerKey[];
  onToggle: (key: CalendarLayerKey) => void;
}) {
  if (available.length === 0) return null;
  return (
    <div role="group" aria-label="Show on calendar" className="flex flex-wrap items-center gap-2">
      <span aria-hidden className="text-[15px] font-semibold text-foreground">
        Show
      </span>
      {CALENDAR_LAYERS.filter((layer) => available.includes(layer.key)).map(({ key, label, description }) => {
        const on = shown.includes(key);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            title={description}
            onClick={() => onToggle(key)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              on
                ? key === "events"
                  ? EVENTS_ON
                  : LAYER_STYLES[key].chip
                : "border-border bg-card text-foreground/80 hover:border-accent hover:text-foreground",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-2.5 shrink-0 rounded-full",
                key === "events" ? EVENTS_DOT : LAYER_STYLES[key].dot,
                !on && "opacity-50",
              )}
            />
            {label}
            <span className="sr-only">: {description}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A small read-only chip inside a month cell. */
export function LayerChip({ item }: { item: LayerItem }) {
  return (
    <span
      title={item.time ? `${item.time} · ${item.title}` : item.title}
      className={cn(
        "block w-full truncate rounded-md border px-1.5 py-0.5 text-xs font-semibold leading-tight",
        LAYER_STYLES[item.layer].chip,
      )}
    >
      {/* The name matters most in a narrow day; the day panel has the time. */}
      {item.title}
    </span>
  );
}

/** The day panel's read-only list of layer items. */
export function DayLayerList({ items }: { items: readonly LayerItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="day-layers-heading" className="flex flex-col gap-2">
      <h3 id="day-layers-heading" className="text-sm font-semibold text-muted-foreground">
        Also this day
      </h3>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li
            key={item.id}
            className={cn(
              "flex items-start gap-3 rounded-lg border border-border border-l-4 bg-card px-3 py-2.5",
              LAYER_STYLES[item.layer].row,
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                <span className="font-semibold text-foreground/80">{layerLabel(item.layer)}</span>
                <span className="tabular-nums">{item.time ?? "All day"}</span>
              </span>
              <span className="mt-0.5 block text-[15px] font-semibold text-foreground">{item.title}</span>
              {item.detail && <span className="mt-0.5 block text-sm text-muted-foreground">{item.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The legend's entries for the layers that are switched on. */
export function LayerLegend({
  shown,
  leadingSeparator = true,
}: {
  shown: readonly CalendarLayerKey[];
  /** False when nothing comes before it in the legend. */
  leadingSeparator?: boolean;
}) {
  const extras = shown.filter((key): key is ExtraLayerKey => key !== "events");
  return (
    <>
      {extras.map((key, index) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          {(leadingSeparator || index > 0) && (
            <span className="mx-2" aria-hidden>
              ·
            </span>
          )}
          <span aria-hidden className={cn("inline-block size-3 rounded border", LAYER_STYLES[key].chip)} />
          {layerLabel(key)}
        </span>
      ))}
    </>
  );
}
