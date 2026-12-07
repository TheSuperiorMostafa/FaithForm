"use client";

import { useRef } from "react";
import { CalendarDays, Gift, HandHeart, NotebookPen, type LucideIcon } from "lucide-react";

import { WATCH_TABS, type WatchTab } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

export const TAB_META: Record<WatchTab, { label: string; icon: LucideIcon; heading: string }> = {
  pray: { label: "Pray", icon: HandHeart, heading: "Pray with us" },
  give: { label: "Give", icon: Gift, heading: "Give" },
  schedule: { label: "Schedule", icon: CalendarDays, heading: "Upcoming services" },
  notes: { label: "Notes", icon: NotebookPen, heading: "Notes" },
};

export function tabId(prefix: string, tab: WatchTab): string {
  return `${prefix}-tab-${tab}`;
}

/**
 * The panel's tabs. A row at the foot of the panel, or a narrow column of
 * icons (the theater-mode rail). Arrow keys move between tabs; the selected
 * tab is the only one in the Tab order.
 */
export function WatchTabList({
  active,
  onSelect,
  variant,
  idPrefix,
  panelId,
  /** In the rail, whether the panel is showing over the video. */
  expanded,
  className,
}: {
  active: WatchTab;
  onSelect: (tab: WatchTab) => void;
  variant: "bar" | "rail";
  idPrefix: string;
  panelId: string;
  expanded?: boolean;
  className?: string;
}) {
  const refs = useRef<Partial<Record<WatchTab, HTMLButtonElement | null>>>({});
  const vertical = variant === "rail";

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = WATCH_TABS.indexOf(active);
    const prevKeys = vertical ? ["ArrowUp", "ArrowLeft"] : ["ArrowLeft", "ArrowUp"];
    const nextKeys = vertical ? ["ArrowDown", "ArrowRight"] : ["ArrowRight", "ArrowDown"];
    let next: WatchTab | null = null;
    if (nextKeys.includes(event.key)) next = WATCH_TABS[(index + 1) % WATCH_TABS.length];
    else if (prevKeys.includes(event.key)) next = WATCH_TABS[(index - 1 + WATCH_TABS.length) % WATCH_TABS.length];
    else if (event.key === "Home") next = WATCH_TABS[0];
    else if (event.key === "End") next = WATCH_TABS[WATCH_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    onSelect(next);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Service panel"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      onKeyDown={onKeyDown}
      className={cn(
        vertical ? "flex flex-col items-stretch gap-1 py-2" : "grid grid-cols-4",
        className,
      )}
    >
      {WATCH_TABS.map((tab) => {
        const meta = TAB_META[tab];
        const Icon = meta.icon;
        const selected = tab === active;
        const showSelected = vertical ? selected && expanded : selected;
        return (
          <button
            key={tab}
            ref={(node) => {
              refs.current[tab] = node;
            }}
            id={tabId(idPrefix, tab)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(tab)}
            title={vertical ? meta.label : undefined}
            className={cn(
              "group relative flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
              vertical
                ? "mx-1.5 min-h-14 flex-col gap-1 rounded-xl text-[11px] font-medium"
                : "min-h-11 flex-col gap-1 text-xs font-semibold",
              showSelected && "text-foreground",
              vertical && showSelected && "bg-muted",
            )}
          >
            {!vertical ? (
              <span
                aria-hidden
                className={cn(
                  "absolute inset-x-5 top-0 h-0.5 rounded-full bg-transparent transition-colors motion-reduce:transition-none",
                  selected && "bg-[var(--watch-accent-ink)]",
                )}
              />
            ) : null}
            <Icon
              aria-hidden
              strokeWidth={showSelected ? 2.1 : 1.75}
              className={cn("size-5", showSelected && "text-[var(--watch-accent-ink)]")}
            />
            <span>{meta.label}</span>
          </button>
        );
      })}
    </div>
  );
}
