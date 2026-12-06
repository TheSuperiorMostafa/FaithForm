import { Eye } from "lucide-react";

import { READ_ONLY_NOTE } from "@/components/finance/copy";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";
import type { BudgetStatus } from "@/lib/finance/types";

/** Plain words for each budget state (never the raw status). */
export const BUDGET_STATUS: Record<BudgetStatus, { label: string; tone: StatusTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  proposed: { label: "Proposed", tone: "ready" },
  adopted: { label: "Adopted", tone: "done" },
  archived: { label: "Archived", tone: "neutral" },
};

export const BUDGETS_DESCRIPTION = "Plan the year, then see how the real numbers compare.";

export const HOUSING_DISCLAIMER =
  "FaithForm records the board's designation and reminds you each year. We don't give tax advice; your accountant can help with the amount.";

export function BudgetStatusBadge({ status, className }: { status: BudgetStatus; className?: string }) {
  const s = BUDGET_STATUS[status];
  return (
    <StatusBadge tone={s.tone} className={className}>
      {s.label}
    </StatusBadge>
  );
}

export function ReadOnlyNote({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-[15px] text-muted-foreground",
        className,
      )}
    >
      <Eye aria-hidden className="size-5 shrink-0" />
      {READ_ONLY_NOTE}
    </p>
  );
}
