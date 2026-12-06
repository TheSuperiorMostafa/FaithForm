"use client";

import * as React from "react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { AccountType } from "@/lib/finance/chart";

/**
 * Shared Finance form fields. Plain church words on the outside: a "line"
 * (account) grouped under its category, a "fund", an amount in dollars.
 */

export type AccountOption = {
  id: string;
  name: string;
  parentId: string | null;
  type: AccountType;
  isCategory: boolean;
  isActive: boolean;
};

export type FundOption = { id: string; name: string; restriction: string; isActive: boolean };

/** A dollar amount. Value is the text the person typed; parse with parseDollarsToCents. */
export function MoneyInput({
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "type" | "inputMode">) {
  return (
    <div className={cn("relative", className)}>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-[15px] text-muted-foreground">
        $
      </span>
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        className="pl-8 tabular-nums"
        {...props}
      />
    </div>
  );
}

/**
 * Category → line picker. Categories are option groups (they can't take an
 * amount); only active lines of the given types are choices.
 */
export function AccountSelect({
  accounts,
  types,
  value,
  onChange,
  placeholder = "Choose a line",
  includeInactiveId,
  ...props
}: {
  accounts: AccountOption[];
  types: AccountType[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  /** Keep a deactivated line visible when it is the current value. */
  includeInactiveId?: string | null;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const groups = React.useMemo(() => {
    const categories = accounts.filter((a) => a.isCategory && types.includes(a.type));
    const visible = (a: AccountOption) =>
      !a.isCategory && types.includes(a.type) && (a.isActive || a.id === includeInactiveId);
    const grouped = categories
      .map((category) => ({
        category,
        lines: accounts.filter((a) => a.parentId === category.id && visible(a)),
      }))
      .filter((group) => group.lines.length > 0);
    const loose = accounts.filter((a) => !a.parentId && visible(a));
    return { grouped, loose };
  }, [accounts, types, includeInactiveId]);

  return (
    <Select value={value} onChange={(event) => onChange(event.target.value)} {...props}>
      <option value="" disabled>
        {placeholder}
      </option>
      {groups.grouped.map(({ category, lines }) => (
        <optgroup key={category.id} label={category.name}>
          {lines.map((line) => (
            <option key={line.id} value={line.id}>
              {line.name}
            </option>
          ))}
        </optgroup>
      ))}
      {groups.loose.map((line) => (
        <option key={line.id} value={line.id}>
          {line.name}
        </option>
      ))}
    </Select>
  );
}

export function FundSelect({
  funds,
  value,
  onChange,
  includeInactiveId,
  ...props
}: {
  funds: FundOption[];
  value: string;
  onChange: (id: string) => void;
  includeInactiveId?: string | null;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  return (
    <Select value={value} onChange={(event) => onChange(event.target.value)} {...props}>
      {funds
        .filter((f) => f.isActive || f.id === includeInactiveId)
        .map((fund) => (
          <option key={fund.id} value={fund.id}>
            {fund.name}
            {fund.restriction === "unrestricted" ? "" : " (set aside)"}
          </option>
        ))}
    </Select>
  );
}

/** A labelled field with optional help and error text, wired for screen readers. */
export function Field({
  label,
  htmlFor,
  help,
  error,
  children,
  className,
}: {
  label: React.ReactNode;
  htmlFor: string;
  help?: React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  const helpId = help ? `${htmlFor}-help` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <label htmlFor={htmlFor} className="text-[15px] font-semibold text-foreground">
        {label}
      </label>
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
            "aria-describedby": [helpId, errorId].filter(Boolean).join(" ") || undefined,
            "aria-invalid": error ? true : undefined,
          })
        : children}
      {help && (
        <p id={helpId} className="text-sm text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Amount text in the statement style: tabular, negative in parentheses. */
export function Amount({
  cents,
  className,
  whole,
  tone = "plain",
}: {
  cents: number;
  className?: string;
  whole?: boolean;
  /** "signed" colours good/bad: positive green, negative red. */
  tone?: "plain" | "signed" | "muted";
}) {
  const abs = Math.abs(cents) / 100;
  const text = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: whole ? 0 : 2,
    minimumFractionDigits: whole ? 0 : 2,
  }).format(abs);
  return (
    <span
      className={cn(
        "tabular-nums",
        tone === "signed" && cents > 0 && "text-emerald-700 dark:text-emerald-400",
        tone === "signed" && cents < 0 && "text-red-700 dark:text-red-400",
        tone === "muted" && "text-muted-foreground",
        className,
      )}
    >
      {cents < 0 ? `(${text})` : text}
    </span>
  );
}
