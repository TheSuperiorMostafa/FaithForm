"use client";

import * as React from "react";
import { ChevronDown, Trash2 } from "lucide-react";

import { Amount } from "@/components/finance/fields";
import { AnnualInput, PercentInput } from "@/components/finance/budgets/inputs";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { ruleLabel, type LineGroup } from "@/lib/finance/budget-builder";
import type { BuiltLine } from "@/lib/finance/budget-math";
import type { Account, BudgetAssumptions } from "@/lib/finance/types";

/**
 * The builder's lines: the one real table in Finance, because treasurers
 * compare columns. Wide screens get a semantic table with a sticky header;
 * at phone width each line stacks as its own card (same DOM, grid layout).
 */

export type LinesTableProps = {
  groups: LineGroup[];
  accounts: Map<string, Account>;
  assumptions: BudgetAssumptions;
  /** The fund's name, or null for the General fund. */
  fundLabel: (fundId: string) => string | null;
  editable: boolean;
  view: "year" | "months";
  monthLabels: string[];
  yearLabel: string;
  collapsed: Set<string>;
  onToggleGroup: (groupKey: string) => void;
  onCategoryPct: (categoryId: string, value: number | undefined) => void;
  onLinePct: (key: string, value: number | undefined) => void;
  onLineAmount: (key: string, value: number | undefined) => void;
  onToggleLock: (key: string) => void;
  onRemove: (line: BuiltLine) => void;
  /** Height of the sticky summary bar, so the header sits under it. */
  stickyTop: number;
};

export function groupKey(group: Pick<LineGroup, "type" | "categoryId">): string {
  return `${group.type}:${group.categoryId ?? "none"}`;
}

const CELL = "md:border-t md:border-border md:px-4 md:py-3 md:align-middle";
const NUM = "md:text-right";

function MobileLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1 block text-sm text-muted-foreground md:hidden">{children}</span>;
}

export function BudgetLinesTable(props: LinesTableProps) {
  const { groups, editable, yearLabel, stickyTop } = props;
  const columns = editable
    ? [
        { label: "Line", className: "text-left" },
        { label: "Last year", className: "text-right w-36" },
        { label: "Change", className: "text-right w-32" },
        { label: "This year", className: "text-right w-48" },
        { label: "Lock", className: "text-left w-32" },
        { label: "", className: "w-32" },
      ]
    : [
        { label: "Line", className: "text-left" },
        { label: "Last year", className: "text-right w-40" },
        { label: "This year", className: "text-right w-40" },
      ];

  return (
    <div className="md:rounded-2xl md:border md:border-border md:bg-card md:shadow-card md:dark:shadow-none">
      <table className="block w-full md:table md:border-separate md:border-spacing-0">
        <caption className="sr-only">Budget lines for {yearLabel}</caption>
        <thead className="hidden md:table-header-group">
          <tr>
            {columns.map((column, i) => (
              <th
                key={column.label || `col-${i}`}
                scope="col"
                style={{ top: stickyTop }}
                className={cn(
                  "sticky z-10 border-b border-border bg-card px-4 py-3 text-sm font-semibold text-muted-foreground first:rounded-tl-2xl last:rounded-tr-2xl",
                  column.className,
                )}
              >
                {column.label || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => (
          <GroupRows key={groupKey(group)} group={group} columnCount={columns.length} {...props} />
        ))}
      </table>
    </div>
  );
}

function GroupRows({ group, columnCount, ...props }: LinesTableProps & { group: LineGroup; columnCount: number }) {
  const key = groupKey(group);
  const collapsed = props.collapsed.has(key);
  const contentId = `budget-group-${key.replace(/[^a-z0-9-]/gi, "-")}`;
  const categoryPct = group.categoryId ? props.assumptions.categoryPct?.[group.categoryId] : undefined;
  const globalPct = (group.type === "income" ? props.assumptions.incomePct : props.assumptions.expensePct) ?? 0;
  return (
    <tbody id={contentId} className="mt-6 grid gap-3 first-of-type:mt-0 md:mt-0 md:table-row-group">
      <tr className="grid grid-cols-2 items-end gap-x-3 gap-y-2 md:table-row">
        <th scope="rowgroup" className={cn("col-span-2 text-left md:bg-muted/40 md:px-2 md:py-1.5", CELL)}>
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-controls={contentId}
            onClick={() => props.onToggleGroup(key)}
            className="flex min-h-11 w-full items-center gap-2 rounded-xl px-2 text-left transition-colors hover:bg-accent/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown aria-hidden className={cn("size-5 shrink-0 text-muted-foreground transition-transform", collapsed && "-rotate-90")} />
            <span className="font-heading text-base font-bold text-foreground">{group.name}</span>
            <span className="text-sm font-normal text-muted-foreground">
              {group.lines.length} {group.lines.length === 1 ? "line" : "lines"}
            </span>
          </button>
        </th>
        <td className={cn("order-1 md:bg-muted/40", CELL, NUM)}>
          <MobileLabel>Last year</MobileLabel>
          <Amount cents={group.baseCents} whole tone="muted" />
        </td>
        {props.editable && (
          <td className={cn("order-3 col-span-2 md:bg-muted/40", CELL, NUM)}>
            {group.categoryId && (
              <>
                <MobileLabel>Change for this category</MobileLabel>
                <PercentInput
                  value={categoryPct}
                  placeholder={String(globalPct)}
                  aria-label={`Change for all ${group.name} lines, in percent`}
                  onCommit={(value) => props.onCategoryPct(group.categoryId!, value)}
                  className="md:ml-auto md:w-24"
                />
              </>
            )}
          </td>
        )}
        <td className={cn("order-2 font-semibold md:bg-muted/40", CELL, NUM)}>
          <MobileLabel>This year</MobileLabel>
          <Amount cents={group.annualCents} whole />
        </td>
        {props.editable && <td colSpan={2} aria-hidden className={cn("hidden md:table-cell md:bg-muted/40", CELL)} />}
      </tr>
      {!collapsed &&
        group.lines.map((line) => (
          <LineRows key={line.key} line={line} group={group} columnCount={columnCount} {...props} />
        ))}
    </tbody>
  );
}

function LineRows({
  line,
  group,
  columnCount,
  ...props
}: LinesTableProps & { line: BuiltLine; group: LineGroup; columnCount: number }) {
  const account = props.accounts.get(line.accountId);
  const name = account?.name ?? "Removed line";
  const fund = props.fundLabel(line.fundId);
  const fullName = fund ? `${name} (${fund})` : name;
  const rule = ruleLabel(line, props.accounts, props.assumptions);
  const locked = (props.assumptions.locked ?? []).includes(line.key);
  const linePct = props.assumptions.linePct?.[line.key];
  const inherited =
    (group.categoryId ? props.assumptions.categoryPct?.[group.categoryId] : undefined) ??
    (group.type === "income" ? props.assumptions.incomePct : props.assumptions.expensePct) ??
    0;
  const fixedOrLocked = line.rule === "fixed" || line.rule === "locked";

  const months = (
    <ol className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-12" aria-label={`${fullName} by month`}>
      {line.months.map((cents, i) => (
        <li key={i} className="rounded-lg bg-muted/50 px-2 py-1.5 text-right">
          <span className="block text-xs text-muted-foreground">{props.monthLabels[i]}</span>
          <Amount cents={cents} whole className="text-sm" />
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <tr className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-2xl border border-border bg-card p-4 md:table-row md:rounded-none md:border-0 md:bg-transparent md:p-0">
        <th scope="row" className={cn("col-span-2 text-left font-normal md:pl-10", CELL)}>
          <span className="block text-[15px] font-semibold text-foreground">{name}</span>
          {fund && <span className="block text-sm text-muted-foreground">{fund}</span>}
          <span className="block text-sm text-muted-foreground">{rule}</span>
        </th>
        <td className={cn("order-1", CELL, NUM)}>
          <MobileLabel>Last year</MobileLabel>
          <Amount cents={line.baseCents} tone="muted" />
        </td>
        {props.editable ? (
          <>
            <td className={cn("order-3", CELL)}>
              <MobileLabel>Change</MobileLabel>
              <PercentInput
                value={linePct}
                placeholder={fixedOrLocked ? "–" : String(inherited)}
                disabled={fixedOrLocked}
                aria-label={`Change for ${fullName}, in percent`}
                onCommit={(value) => props.onLinePct(line.key, value)}
                className="md:ml-auto md:w-24"
              />
            </td>
            <td className={cn("order-2", CELL)}>
              <MobileLabel>This year</MobileLabel>
              <AnnualInput
                cents={line.annualCents}
                aria-label={`This year's amount for ${fullName}`}
                onCommit={(value) => props.onLineAmount(line.key, value)}
                className="md:ml-auto md:w-44"
              />
              {line.rule === "fixed" && (
                <Button
                  type="button"
                  variant="link"
                  className="mt-1 min-h-11 text-sm md:ml-auto md:flex"
                  onClick={() => props.onLineAmount(line.key, undefined)}
                >
                  Use the % instead
                </Button>
              )}
            </td>
            <td className={cn("order-4", CELL)}>
              <MobileLabel>Lock</MobileLabel>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
                <Switch
                  checked={locked}
                  onCheckedChange={() => props.onToggleLock(line.key)}
                  aria-label={`Lock ${fullName}: keep last year's amount, the % changes won't touch it`}
                />
                <span aria-hidden>Locked</span>
              </label>
            </td>
            <td className={cn("order-5 col-span-2 md:text-right", CELL)}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove ${fullName}`}
                onClick={() => props.onRemove(line)}
                className="w-full justify-center sm:w-auto"
              >
                <Trash2 aria-hidden />
                Remove
              </Button>
            </td>
          </>
        ) : (
          <td className={cn("order-2 font-semibold", CELL, NUM)}>
            <MobileLabel>This year</MobileLabel>
            <Amount cents={line.annualCents} />
          </td>
        )}
        {props.view === "months" && <td className="order-6 col-span-2 md:hidden">{months}</td>}
      </tr>
      {props.view === "months" && (
        <tr className="hidden md:table-row">
          <td colSpan={columnCount} className="px-4 pb-4 md:pl-10">
            {months}
          </td>
        </tr>
      )}
    </>
  );
}
