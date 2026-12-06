"use client";

import { useId, useMemo, useState } from "react";

import { formatCents } from "@/lib/finance/money";
import { formatMonth, formatShortMonth, type Ymd } from "@/lib/finance/dates";

type Point = { month: Ymd; incomeCents: number; expenseCents: number };

/**
 * Twelve months of money in vs money out. Two series, one axis, 2px lines,
 * a legend plus end labels (identity is never colour alone), a crosshair
 * tooltip, and a table view for screen readers and anyone who wants numbers.
 * Colours were checked with the dataviz validator against both surfaces.
 */
const SERIES = [
  { key: "incomeCents" as const, label: "Money in", className: "stroke-[#1F5FA8] dark:stroke-[#4F8FDB]", dot: "fill-[#1F5FA8] dark:fill-[#4F8FDB]", swatch: "bg-[#1F5FA8] dark:bg-[#4F8FDB]" },
  { key: "expenseCents" as const, label: "Money out", className: "stroke-[#C27A12] dark:stroke-[#D08A1C]", dot: "fill-[#C27A12] dark:fill-[#D08A1C]", swatch: "bg-[#C27A12] dark:bg-[#D08A1C]" },
];

function niceMax(value: number): number {
  if (value <= 0) return 100_00;
  const dollars = value / 100;
  const magnitude = 10 ** Math.floor(Math.log10(dollars));
  // Each step splits into four even, round ticks.
  const steps = [1, 2, 4, 6, 8, 10];
  const step = steps.find((s) => s * magnitude >= dollars) ?? 10;
  return step * magnitude * 100;
}

function shortMoney(cents: number): string {
  const dollars = cents / 100;
  if (dollars >= 1_000_000) return `$${(dollars / 1_000_000).toFixed(dollars % 1_000_000 ? 1 : 0)}M`;
  if (dollars >= 1_000) return `$${Math.round(dollars / 1_000)}k`;
  return `$${Math.round(dollars)}`;
}

export function TrendChart({ points }: { points: Point[] }) {
  const titleId = useId();
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const width = 720;
  const height = 280;
  const pad = { top: 16, right: 104, bottom: 36, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const max = useMemo(
    () => niceMax(Math.max(...points.flatMap((p) => [p.incomeCents, p.expenseCents]), 0)),
    [points],
  );
  const x = (i: number) => pad.left + (points.length <= 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const y = (cents: number) => pad.top + (1 - Math.max(0, cents) / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t));
  const empty = points.every((p) => !p.incomeCents && !p.expenseCents);

  if (empty) {
    return (
      <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-border px-6 text-center text-[15px] text-muted-foreground">
        As gifts come in and expenses are recorded, the last twelve months show here.
      </div>
    );
  }

  const last = points.length - 1;
  // End labels: keep them at least one line apart when the lines finish close together.
  const ends = SERIES.map((s) => y(points[last][s.key]) + 4);
  const gap = 16;
  if (Math.abs(ends[0] - ends[1]) < gap) {
    const mid = (ends[0] + ends[1]) / 2;
    const upper = ends[0] <= ends[1] ? 0 : 1;
    ends[upper] = mid - gap / 2;
    ends[1 - upper] = mid + gap / 2;
  }
  const hovered = hover === null ? null : points[hover];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-muted-foreground" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span aria-hidden className={`h-0.5 w-5 rounded-full ${s.swatch}`} />
              {s.label}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="min-h-11 rounded-lg px-3 text-sm font-semibold text-primary hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-accent"
          aria-expanded={showTable}
        >
          {showTable ? "Show chart" : "Show as table"}
        </button>
      </div>

      {showTable ? (
        <TrendTable points={points} />
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full"
            role="img"
            aria-labelledby={titleId}
            onMouseLeave={() => setHover(null)}
          >
            <title id={titleId}>
              {`Money in and money out by month: ${points
                .map((p) => `${formatMonth(p.month)} in ${formatCents(p.incomeCents, { whole: true })}, out ${formatCents(p.expenseCents, { whole: true })}`)
                .join("; ")}`}
            </title>
            {ticks.map((value) => (
              <g key={value}>
                <line
                  x1={pad.left}
                  x2={pad.left + plotW}
                  y1={y(value)}
                  y2={y(value)}
                  stroke="var(--border)"
                  strokeDasharray={value === 0 ? undefined : "3 4"}
                />
                <text x={pad.left - 10} y={y(value) + 4} textAnchor="end" className="fill-muted-foreground text-[13px]">
                  {shortMoney(value)}
                </text>
              </g>
            ))}
            {points.map((p, i) => (
              <text key={p.month} x={x(i)} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[13px]">
                {formatShortMonth(p.month)}
              </text>
            ))}
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} stroke="var(--muted-foreground)" strokeOpacity={0.35} />
            )}
            {SERIES.map((s, si) => (
              <g key={s.key}>
                <path
                  d={points.map((p, i) => `${i ? "L" : "M"} ${x(i)} ${y(p[s.key])}`).join(" ")}
                  fill="none"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className={s.className}
                />
                {hover !== null && (
                  <circle cx={x(hover)} cy={y(points[hover][s.key])} r={4.5} strokeWidth={2} className={`${s.dot} stroke-card`} />
                )}
                <text
                  x={x(last) + 10}
                  y={ends[si]}
                  className="fill-foreground text-[13px] font-semibold"
                >
                  {s.label}
                </text>
              </g>
            ))}
            {points.map((p, i) => (
              <rect
                key={`hit-${p.month}`}
                x={x(i) - plotW / Math.max(1, points.length - 1) / 2}
                y={pad.top}
                width={plotW / Math.max(1, points.length - 1)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
              />
            ))}
          </svg>
          {hovered && hover !== null && (
            <div
              role="status"
              className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-xl border border-border bg-card px-3 py-2 text-sm shadow-card-hover"
              style={{
                left: `${(x(hover) / width) * 100}%`,
                transform: hover > points.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
              }}
            >
              <p className="font-semibold text-foreground">{formatMonth(hovered.month)}</p>
              {SERIES.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4 text-muted-foreground">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className={`size-2 rounded-full ${s.swatch}`} />
                    {s.label}
                  </span>
                  <span className="tabular-nums font-semibold text-foreground">{formatCents(hovered[s.key], { whole: true })}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TrendTable({ points }: { points: Point[] }) {
  return (
    <div className="max-h-72 overflow-auto rounded-xl border border-border">
      <table className="w-full text-[15px]">
        <thead className="sticky top-0 bg-muted text-left text-sm text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 font-semibold">Month</th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">Money in</th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">Money out</th>
            <th scope="col" className="px-4 py-2 text-right font-semibold">Difference</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {points.map((p) => (
            <tr key={p.month}>
              <th scope="row" className="px-4 py-2 text-left font-medium">{formatMonth(p.month)}</th>
              <td className="px-4 py-2 text-right tabular-nums">{formatCents(p.incomeCents)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatCents(p.expenseCents)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatCents(p.incomeCents - p.expenseCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
