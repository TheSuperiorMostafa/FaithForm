import type * as React from "react";

import { Amount } from "@/components/finance/fields";
import { cn } from "@/lib/utils";

/**
 * Statement tables: the one place in the dashboard where a real table is
 * right. Money is right-aligned and tabular, negatives in parentheses. On a
 * phone the table scrolls sideways inside its card and the first column
 * stays put, so a row is always readable.
 */

export function ReportTable({
  caption,
  minWidth = "min-w-[640px]",
  children,
}: {
  caption: string;
  minWidth?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto overscroll-x-contain" role="region" aria-label={caption} tabIndex={0}>
      <table className={cn("w-full border-collapse text-[15px]", minWidth)}>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

/** The sticky first column's shared classes (background matches its row). */
export const FIRST_COL = "sticky left-0 z-[1] min-w-[11rem] max-w-[18rem] bg-card py-2.5 pl-5 pr-3 text-left sm:pl-6";

export function HeadRow({ first, columns }: { first: string; columns: string[] }) {
  return (
    <thead>
      <tr className="border-b border-border text-sm text-muted-foreground">
        <th scope="col" className={cn(FIRST_COL, "py-3 font-semibold")}>
          {first || <span className="sr-only">Line</span>}
        </th>
        {columns.map((label, i) => (
          <th
            key={label}
            scope="col"
            className={cn(
              "whitespace-nowrap px-3 py-3 text-right font-semibold",
              i === columns.length - 1 && "pr-5 sm:pr-6",
            )}
          >
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export type RowTone = "line" | "category" | "subtotal" | "total" | "grand";

const ROW_TONES: Record<RowTone, { row: string; first: string }> = {
  line: { row: "border-b border-border/60", first: "bg-card font-normal" },
  category: { row: "border-b border-border/60 bg-muted", first: "bg-muted font-semibold" },
  subtotal: { row: "border-b border-border font-semibold", first: "bg-card font-semibold" },
  total: { row: "border-t-2 border-foreground/70 font-bold", first: "bg-card font-bold" },
  grand: {
    row: "border-t-2 border-foreground/80 border-b-4 border-double border-b-foreground/80 font-bold",
    first: "bg-card font-bold",
  },
};

export function MoneyRow({
  label,
  cells,
  tone = "line",
  indent = 0,
  struck,
}: {
  label: React.ReactNode;
  cells: React.ReactNode[];
  tone?: RowTone;
  indent?: 0 | 1 | 2;
  struck?: boolean;
}) {
  const t = ROW_TONES[tone];
  return (
    <tr className={cn(t.row, struck && "text-muted-foreground line-through")}>
      <th
        scope="row"
        className={cn(FIRST_COL, t.first, indent === 1 && "pl-8 sm:pl-9", indent === 2 && "pl-11 sm:pl-12")}
      >
        {label}
      </th>
      {cells.map((cell, i) => (
        <td
          key={i}
          className={cn("whitespace-nowrap px-3 py-2.5 text-right tabular-nums", i === cells.length - 1 && "pr-5 sm:pr-6")}
        >
          {cell}
        </td>
      ))}
    </tr>
  );
}

export function Money({ cents, muted }: { cents: number; muted?: boolean }) {
  return <Amount cents={cents} tone={muted ? "muted" : "plain"} />;
}

/** Variance in dollars, coloured by whether it is good news. */
export function VarianceAmount({ cents, favorable }: { cents: number; favorable: boolean }) {
  if (cents === 0) return <Amount cents={0} tone="muted" />;
  return (
    <span className={favorable ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
      <Amount cents={cents} />
      <span className="sr-only">{favorable ? " (better than budget)" : " (worse than budget)"}</span>
    </span>
  );
}

export function VariancePct({ value, favorable }: { value: number | null; favorable: boolean }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const rounded = Math.round(value);
  const text = `${rounded < 0 ? "(" : ""}${Math.abs(rounded)}%${rounded < 0 ? ")" : ""}`;
  if (rounded === 0) return <span className="tabular-nums text-muted-foreground">{text}</span>;
  return (
    <span className={cn("tabular-nums", favorable ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
      {text}
    </span>
  );
}
