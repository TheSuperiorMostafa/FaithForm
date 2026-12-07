"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, HandHeart, Mail, Phone, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";

import { setPrayerRequestStatus } from "@/app/dashboard/people/prayer-actions";
import { Button } from "@/components/ui/button";
import { PRAYER_FILTERS } from "@/components/people/people-tabs";
import { EmptyState } from "@/components/ui/empty-state";
import { List } from "@/components/ui/list-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { undoToast } from "@/lib/ui/undo-toast";
import { cn } from "@/lib/utils";
import type { PrayerStatus } from "@/lib/watch/prayer";

export type PrayerInboxRow = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  body: string;
  pastorOnly: boolean;
  wantsContact: boolean;
  status: PrayerStatus;
  /** "Today", "Yesterday", "Mar 4", worked out on the server in the church's time zone. */
  when: string;
  serviceTitle: string | null;
};

type Show = "open" | "all";

const STATUS: Record<PrayerStatus, { label: string; tone: StatusTone }> = {
  new: { label: "New", tone: "attention" },
  praying: { label: "Praying", tone: "working" },
  followed_up: { label: "Followed up", tone: "done" },
  closed: { label: "Closed", tone: "neutral" },
};

/** What each status change says when it happens. */
function changedMessage(status: PrayerStatus, who: string): string {
  switch (status) {
    case "praying":
      return `Marked as praying for ${who}.`;
    case "followed_up":
      return `Marked ${who} as followed up.`;
    case "closed":
      return `Closed ${who}.`;
    default:
      return `Reopened ${who}.`;
  }
}

export function PrayerInbox({
  show,
  requests,
  hasAny,
}: {
  show: Show;
  requests: PrayerInboxRow[];
  /** Whether the church has any prayer requests at all, open or not. */
  hasAny: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(requests);
  const [filter, setFilter] = useState<Show>(show);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [navigating, startNavigation] = useTransition();

  // A saved change re-renders the page with fresh rows: take them.
  useEffect(() => {
    setRows(requests);
  }, [requests]);

  const visible = filter === "open" ? rows.filter((row) => row.status !== "closed") : rows;

  function changeFilter(next: Show) {
    setFilter(next);
    startNavigation(() => {
      router.replace(next === "all" ? "/dashboard/people/prayer?show=all" : "/dashboard/people/prayer", {
        scroll: false,
      });
    });
  }

  function setLocalStatus(id: string, status: PrayerStatus) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, status } : row)));
  }

  async function changeStatus(row: PrayerInboxRow, status: PrayerStatus) {
    const who = row.name ? `${row.name}'s request` : "this request";
    setBusyId(row.id);
    setLocalStatus(row.id, status);
    try {
      const result = await setPrayerRequestStatus({ requestId: row.id, status });
      if (!result.ok) {
        setLocalStatus(row.id, row.status);
        toast.error(result.error);
        return;
      }
      const previous = result.previous;
      undoToast(
        changedMessage(status, who),
        async () => {
          setLocalStatus(row.id, previous);
          const undone = await setPrayerRequestStatus({ requestId: row.id, status: previous });
          if (!undone.ok) {
            setLocalStatus(row.id, status);
            return undone.error;
          }
        },
        { undoneMessage: `${row.name ? `${row.name}'s request is` : "The request is"} back as ${STATUS[previous].label.toLowerCase()}.` },
      );
    } catch {
      setLocalStatus(row.id, row.status);
      toast.error("We couldn't update this prayer request. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Prayer requests" className="flex flex-col gap-5">
      <SegmentedControl label="Which prayer requests to show" value={filter} options={PRAYER_FILTERS} onChange={changeFilter} />

      <div className={cn("transition-opacity", navigating && "opacity-60")} aria-busy={navigating || undefined}>
        {visible.length === 0 ? (
          hasAny && filter === "open" ? (
            <EmptyState
              icon={HandHeart}
              title="No open prayer requests"
              description="Every request has been closed. Choose All to read past requests."
            />
          ) : (
            <EmptyState
              icon={HandHeart}
              title="No prayer requests yet"
              description="When someone sends a prayer request from your watch page during or after a service, it appears here and is emailed to your church."
            />
          )
        ) : (
          <List label="Prayer requests">
            {visible.map((row) => (
              <PrayerRequestItem
                key={row.id}
                row={row}
                busy={busyId === row.id}
                onChange={(status) => void changeStatus(row, status)}
              />
            ))}
          </List>
        )}
      </div>
    </section>
  );
}

function PrayerRequestItem({
  row,
  busy,
  onChange,
}: {
  row: PrayerInboxRow;
  busy: boolean;
  onChange: (status: PrayerStatus) => void;
}) {
  const status = STATUS[row.status];
  const meta = [row.when, row.serviceTitle].filter(Boolean).join(" · ");

  return (
    <li className="flex flex-col gap-3 px-3 py-4 sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-foreground">{row.name || "Anonymous"}</p>
          <p className="text-sm text-muted-foreground">{meta}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {row.pastorOnly && <StatusBadge tone="neutral">Pastor only</StatusBadge>}
          {row.wantsContact && <StatusBadge tone="attention">Wants a call back</StatusBadge>}
          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        </div>
      </div>

      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{row.body}</p>

      {(row.email || row.phone) && (
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {row.phone && (
            <a
              href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}
              className="inline-flex min-h-11 items-center gap-2 text-[15px] font-medium text-primary underline-offset-4 hover:underline dark:text-accent"
            >
              <Phone className="size-4" aria-hidden />
              {row.phone}
            </a>
          )}
          {row.email && (
            <a
              href={`mailto:${row.email}`}
              className="inline-flex min-h-11 items-center gap-2 break-all text-[15px] font-medium text-primary underline-offset-4 hover:underline dark:text-accent"
            >
              <Mail className="size-4" aria-hidden />
              {row.email}
            </a>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {row.status === "new" && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange("praying")}>
            <HandHeart aria-hidden />
            Mark praying
          </Button>
        )}
        {(row.status === "new" || row.status === "praying") && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange("followed_up")}>
            <Check aria-hidden />
            Followed up
          </Button>
        )}
        {row.status !== "closed" ? (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onChange("closed")}>
            {row.status === "followed_up" ? <CircleCheck aria-hidden /> : <X aria-hidden />}
            Close
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onChange("new")}>
            <RotateCcw aria-hidden />
            Reopen
          </Button>
        )}
      </div>
    </li>
  );
}
