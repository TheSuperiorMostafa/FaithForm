"use client";

import * as React from "react";

import { MoneyInput } from "@/components/finance/fields";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { parsePercent } from "@/lib/finance/budget-builder";
import { parseDollarsToCents } from "@/lib/finance/money";

/**
 * Inputs for the builder. Each commits as soon as what's typed is a usable
 * number, so the surplus at the top moves live; an unusable entry is kept on
 * screen with a plain message, never silently dropped.
 */

function percentText(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}

export function PercentInput({
  value,
  onCommit,
  className,
  inputClassName,
  ...props
}: {
  value: number | undefined;
  onCommit: (value: number | undefined) => void;
  className?: string;
  inputClassName?: string;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "type">) {
  const [text, setText] = React.useState(percentText(value));
  const [invalid, setInvalid] = React.useState(false);
  const focused = React.useRef(false);

  React.useEffect(() => {
    if (!focused.current) {
      setText(percentText(value));
      setInvalid(false);
    }
  }, [value]);

  const errorId = React.useId();
  return (
    <div className={cn("relative", className)}>
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        {...props}
        value={text}
        aria-invalid={invalid || undefined}
        aria-describedby={[props["aria-describedby"], invalid ? errorId : null].filter(Boolean).join(" ") || undefined}
        className={cn("pr-9 text-right tabular-nums", invalid && "border-destructive", inputClassName)}
        onFocus={(e) => {
          focused.current = true;
          props.onFocus?.(e);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          const parsed = parsePercent(next);
          if (parsed !== null) {
            setInvalid(false);
            if (parsed !== value) onCommit(parsed);
          }
        }}
        onBlur={(e) => {
          focused.current = false;
          const parsed = parsePercent(text);
          if (parsed === null) setInvalid(true);
          else setText(percentText(parsed));
          props.onBlur?.(e);
        }}
      />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[15px] text-muted-foreground">
        %
      </span>
      {invalid && (
        <p id={errorId} role="alert" className="mt-1 text-sm font-medium text-destructive">
          Use a number like 4 or -2.5.
        </p>
      )}
    </div>
  );
}

const PLAIN = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function centsText(cents: number): string {
  return PLAIN.format(cents / 100);
}

/** This year's amount for a line. Typing a number fixes it; clearing it goes back to the % rule. */
export function AnnualInput({
  cents,
  onCommit,
  className,
  ...props
}: {
  cents: number;
  onCommit: (cents: number | undefined) => void;
  className?: string;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "inputMode">) {
  const [text, setText] = React.useState(centsText(cents));
  const [invalid, setInvalid] = React.useState(false);
  const focused = React.useRef(false);
  const errorId = React.useId();

  React.useEffect(() => {
    if (!focused.current) {
      setText(centsText(cents));
      setInvalid(false);
    }
  }, [cents]);

  return (
    <div className={className}>
      <MoneyInput
        {...props}
        value={text}
        aria-invalid={invalid || undefined}
        aria-describedby={[props["aria-describedby"], invalid ? errorId : null].filter(Boolean).join(" ") || undefined}
        className={cn("[&_input]:text-right", invalid && "[&_input]:border-destructive")}
        onFocus={(e) => {
          focused.current = true;
          props.onFocus?.(e);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          if (!next.trim()) {
            setInvalid(false);
            onCommit(undefined);
            return;
          }
          const parsed = parseDollarsToCents(next, { allowZero: true });
          if (parsed !== null) {
            setInvalid(false);
            if (parsed !== cents) onCommit(parsed);
          }
        }}
        onBlur={(e) => {
          focused.current = false;
          if (!text.trim()) {
            setText(centsText(cents));
          } else {
            const parsed = parseDollarsToCents(text, { allowZero: true });
            if (parsed === null) setInvalid(true);
            else setText(centsText(parsed));
          }
          props.onBlur?.(e);
        }}
      />
      {invalid && (
        <p id={errorId} role="alert" className="mt-1 text-sm font-medium text-destructive">
          Use an amount like 1,250 or 1250.50.
        </p>
      )}
    </div>
  );
}
