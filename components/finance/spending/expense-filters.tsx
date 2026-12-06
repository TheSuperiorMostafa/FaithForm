"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";

import { AdvancedSection } from "@/components/ui/advanced-section";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import {
  EXPENSE_RANGES,
  expenseFiltersToQuery,
  type ExpenseFilters as Filters,
  type ExpenseRange,
} from "@/lib/finance/expense-input";
import type { Account, Fund, Ministry, Vendor } from "@/lib/finance/types";

const BASE = "/dashboard/finance/spending";

/**
 * Filters live in the URL, so they survive a refresh and can be shared. Date
 * range and "No receipt yet" are one tap; category, fund, vendor and ministry
 * sit under More filters.
 */
export function ExpenseFilters({
  filters,
  accounts,
  funds,
  vendors,
  ministries,
}: {
  filters: Filters;
  accounts: Pick<Account, "id" | "name" | "type" | "isCategory">[];
  funds: Pick<Fund, "id" | "name" | "isActive">[];
  vendors: Pick<Vendor, "id" | "name" | "isActive">[];
  ministries: Pick<Ministry, "id" | "name" | "isActive">[];
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const id = React.useId();

  const apply = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch, show: undefined };
    const qs = expenseFiltersToQuery(next);
    startTransition(() => router.replace(`${BASE}${qs ? `?${qs}` : ""}#expenses`, { scroll: false }));
  };

  const categories = accounts.filter((a) => a.isCategory && a.type === "expense");
  const moreActive = Boolean(filters.categoryId || filters.fundId || filters.vendorId || filters.ministryId);
  const anyActive = moreActive || filters.range !== "all" || filters.missingReceipt;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl<ExpenseRange>
          label="Dates"
          value={filters.range}
          options={EXPENSE_RANGES}
          onChange={(range) => apply({ range })}
        />
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border bg-card px-4 text-[15px] font-semibold">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={filters.missingReceipt}
            onChange={(e) => apply({ missingReceipt: e.target.checked })}
          />
          No receipt yet
        </label>
        {anyActive && (
          <Button
            variant="ghost"
            onClick={() =>
              apply({ range: "all", categoryId: null, fundId: null, vendorId: null, ministryId: null, missingReceipt: false })
            }
          >
            <X aria-hidden />
            Clear filters
          </Button>
        )}
        {pending && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Updating…
          </span>
        )}
      </div>

      <AdvancedSection title="More filters" description="Category, fund, vendor, ministry" defaultOpen={moreActive}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FilterSelect
            id={`${id}-category`}
            label="Category"
            value={filters.categoryId}
            all="All categories"
            options={categories}
            onChange={(categoryId) => apply({ categoryId })}
          />
          <FilterSelect
            id={`${id}-fund`}
            label="Fund"
            value={filters.fundId}
            all="All funds"
            options={funds.filter((f) => f.isActive || f.id === filters.fundId)}
            onChange={(fundId) => apply({ fundId })}
          />
          <FilterSelect
            id={`${id}-vendor`}
            label="Vendor"
            value={filters.vendorId}
            all="All vendors"
            options={vendors.filter((v) => v.isActive || v.id === filters.vendorId)}
            onChange={(vendorId) => apply({ vendorId })}
          />
          {ministries.length > 0 && (
            <FilterSelect
              id={`${id}-ministry`}
              label="Ministry"
              value={filters.ministryId}
              all="All ministries"
              options={ministries.filter((m) => m.isActive || m.id === filters.ministryId)}
              onChange={(ministryId) => apply({ ministryId })}
            />
          )}
        </div>
      </AdvancedSection>
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  all,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  all: string;
  options: { id: string; name: string }[];
  onChange: (value: string | null) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[15px] font-semibold text-foreground">
        {label}
      </label>
      <Select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
    </div>
  );
}
