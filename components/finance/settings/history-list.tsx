import { History } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import type { HistoryEntry } from "@/lib/finance/settings-queries";

/** The latest changes to the books, newest first, timed in the church's time zone. */
export function HistoryList({ entries, timeZone }: { entries: HistoryEntry[]; timeZone: string }) {
  if (entries.length === 0) {
    return (
      <EmptyState
        compact
        icon={History}
        title="No changes yet"
        description="Every change to the books and these settings is listed here, with who made it and when."
      />
    );
  }
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <ul className="divide-y divide-border" aria-label="Changes to the books">
      {entries.map((entry) => {
        const who = entry.actorName && entry.actorEmail ? `${entry.actorName} (${entry.actorEmail})` : (entry.actorName ?? entry.actorEmail);
        return (
          <li key={entry.id} className="flex min-h-[52px] flex-col justify-center gap-0.5 py-3">
            <p className="text-[15px] font-medium text-foreground">{entry.sentence}</p>
            <p className="text-sm text-muted-foreground">
              {who ? `${who} · ` : ""}
              <time dateTime={entry.at}>{format.format(new Date(entry.at))}</time>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
