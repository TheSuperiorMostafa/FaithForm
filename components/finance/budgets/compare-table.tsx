"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { cn } from "@/lib/utils";
import { formatSignedCents } from "@/lib/finance/money";
import type { CompareGroup } from "@/lib/finance/budget-builder";

export type CompareRowGroup = CompareGroup & { lineNames: Record<string, string> };

/** Two budgets by category: A, B and the difference (B − A); each category opens to its lines. */
export function CompareTable({
  groups,
  aName,
  bName,
}: {
  groups: CompareRowGroup[];
  aName: string;
  bName: string;
}) {
  const [open, setOpen] = React.useState<Set<string>>(() => new Set());
  const toggle = (key: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const sections: { type: "income" | "expense"; title: string }[] = [
    { type: "income", title: "Income" },
    { type: "expense", title: "Expenses" },
  ];

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-card dark:shadow-none">
      <table className="w-full min-w-[34rem] border-separate border-spacing-0 text-[15px]">
        <caption className="sr-only">
          {aName} compared with {bName}
        </caption>
        <thead>
          <tr>
            <th scope="col" className="border-b border-border px-4 py-3 text-left text-sm font-semibold text-muted-foreground">
              Category
            </th>
            <th scope="col" className="w-36 border-b border-border px-4 py-3 text-right text-sm font-semibold text-muted-foreground">
              {aName}
            </th>
            <th scope="col" className="w-36 border-b border-border px-4 py-3 text-right text-sm font-semibold text-muted-foreground">
              {bName}
            </th>
            <th scope="col" className="w-32 border-b border-border px-4 py-3 text-right text-sm font-semibold text-muted-foreground">
              Difference
            </th>
          </tr>
        </thead>
        {sections.map((section) => {
          const rows = groups.filter((g) => g.type === section.type);
          if (!rows.length) return null;
          return (
            <tbody key={section.type}>
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={4}
                  className="bg-muted/40 px-4 py-2 text-left font-heading text-base font-bold text-foreground"
                >
                  {section.title}
                </th>
              </tr>
              {rows.map((group) => {
                const key = `${group.type}:${group.categoryId ?? "none"}`;
                const expanded = open.has(key);
                return (
                  <React.Fragment key={key}>
                    <tr>
                      <th scope="row" className="border-t border-border px-2 py-1.5 text-left font-normal">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => toggle(key)}
                          className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left font-semibold text-foreground transition-colors hover:bg-accent/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ChevronDown
                            aria-hidden
                            className={cn("size-5 shrink-0 text-muted-foreground transition-transform", !expanded && "-rotate-90")}
                          />
                          {group.name}
                          <span className="sr-only">{expanded ? ", hide lines" : ", show lines"}</span>
                        </button>
                      </th>
                      <td className="border-t border-border px-4 py-3 text-right">
                        <Amount cents={group.aCents} whole />
                      </td>
                      <td className="border-t border-border px-4 py-3 text-right">
                        <Amount cents={group.bCents} whole />
                      </td>
                      <td className="border-t border-border px-4 py-3 text-right font-semibold tabular-nums">
                        <Difference cents={group.diffCents} />
                      </td>
                    </tr>
                    {expanded &&
                      group.lines.map((line) => (
                        <tr key={line.key} className="text-muted-foreground">
                          <th scope="row" className="border-t border-border/60 py-2.5 pl-12 pr-4 text-left font-normal">
                            {group.lineNames[line.key] ?? "Line"}
                          </th>
                          <td className="border-t border-border/60 px-4 py-2.5 text-right">
                            <Amount cents={line.aCents} whole />
                          </td>
                          <td className="border-t border-border/60 px-4 py-2.5 text-right">
                            <Amount cents={line.bCents} whole />
                          </td>
                          <td className="border-t border-border/60 px-4 py-2.5 text-right tabular-nums">
                            <Difference cents={line.diffCents} />
                          </td>
                        </tr>
                      ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function Difference({ cents }: { cents: number }) {
  if (!cents) return <span className="text-muted-foreground">Same</span>;
  return <span>{formatSignedCents(cents, { whole: true })}</span>;
}
