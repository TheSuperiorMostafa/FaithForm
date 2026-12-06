"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Which report, which period, which slice. Every choice lives in the URL, so
 * a report can be bookmarked or shared and the downloads match the screen.
 */

export type ReportControlState = {
  report: string;
  period: string;
  asOf: string; // YYYY-MM
  from: string;
  to: string;
  fund: string;
  ministry: string;
  groupBy: string;
};

type Option = { value: string; label: string };

const AS_OF_LABELS: Record<string, string> = {
  month: "Month",
  quarter: "Quarter that includes",
  ytd: "Through the end of",
  year: "Fiscal year that includes",
  custom: "Month",
};

export function ReportControls({
  state,
  reports,
  presets,
  groups,
  months,
  funds,
  ministries,
  children,
}: {
  state: ReportControlState;
  reports: Option[];
  presets: Option[];
  groups: Option[];
  months: Option[];
  funds: Option[];
  ministries: Option[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = React.useTransition();
  const [from, setFrom] = React.useState(state.from);
  const [to, setTo] = React.useState(state.to);
  const id = React.useId();

  React.useEffect(() => {
    setFrom(state.from);
    setTo(state.to);
  }, [state.from, state.to]);

  function go(change: Partial<ReportControlState>) {
    const next = { ...state, ...change };
    const params = new URLSearchParams();
    params.set("report", next.report);
    params.set("asOf", next.asOf);
    if (next.report !== "balance-sheet") params.set("period", next.period);
    if (next.report !== "balance-sheet" && next.period === "custom" && next.from && next.to) {
      params.set("from", next.from);
      params.set("to", next.to);
    }
    if (next.report === "income-expense") {
      if (next.fund) params.set("fund", next.fund);
      if (next.ministry) params.set("ministry", next.ministry);
    }
    if (next.report === "expense-detail") params.set("groupBy", next.groupBy);
    startTransition(() => router.replace(`${pathname}?${params.toString()}`, { scroll: false }));
  }

  const isBalance = state.report === "balance-sheet";
  const isCustom = !isBalance && state.period === "custom";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6 dark:shadow-none">
        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold text-foreground">Report</span>
          <SegmentedControl
            label="Report"
            value={state.report}
            options={reports}
            onChange={(report) => go({ report })}
          />
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-5">
          {!isBalance && (
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">Period</span>
              <SegmentedControl
                label="Period"
                value={state.period}
                options={presets}
                onChange={(period) => go({ period })}
              />
            </div>
          )}

          {isCustom ? (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (from && to) go({ from, to });
              }}
            >
              <div className="flex flex-col gap-2">
                <label htmlFor={`${id}-from`} className="text-[15px] font-semibold text-foreground">
                  From
                </label>
                <Input
                  id={`${id}-from`}
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="w-auto"
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor={`${id}-to`} className="text-[15px] font-semibold text-foreground">
                  To
                </label>
                <Input
                  id={`${id}-to`}
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="w-auto"
                  required
                />
              </div>
              <Button type="submit" variant="outline">
                Show this range
              </Button>
            </form>
          ) : (
            <div className="flex min-w-[12rem] flex-col gap-2">
              <label htmlFor={`${id}-month`} className="text-[15px] font-semibold text-foreground">
                {isBalance ? "As of the end of" : AS_OF_LABELS[state.period] ?? "Month"}
              </label>
              <Select id={`${id}-month`} value={state.asOf} onChange={(e) => go({ asOf: e.target.value })}>
                {months.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {state.report === "income-expense" && funds.length > 1 && (
            <div className="flex min-w-[12rem] flex-col gap-2">
              <label htmlFor={`${id}-fund`} className="text-[15px] font-semibold text-foreground">
                Fund
              </label>
              <Select id={`${id}-fund`} value={state.fund} onChange={(e) => go({ fund: e.target.value })}>
                <option value="">All funds</option>
                {funds.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {state.report === "income-expense" && ministries.length > 0 && (
            <div className="flex min-w-[12rem] flex-col gap-2">
              <label htmlFor={`${id}-ministry`} className="text-[15px] font-semibold text-foreground">
                Ministry
              </label>
              <Select
                id={`${id}-ministry`}
                value={state.ministry}
                onChange={(e) => go({ ministry: e.target.value })}
              >
                <option value="">All ministries</option>
                {ministries.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {state.report === "expense-detail" && (
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">Group by</span>
              <SegmentedControl
                label="Group by"
                value={state.groupBy}
                options={groups}
                onChange={(groupBy) => go({ groupBy })}
              />
            </div>
          )}
        </div>
      </div>

      <div
        aria-busy={pending}
        className={cn("transition-opacity motion-reduce:transition-none", pending && "opacity-60")}
      >
        {children}
      </div>
    </div>
  );
}
