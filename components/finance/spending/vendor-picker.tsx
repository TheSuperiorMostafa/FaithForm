"use client";

import * as React from "react";
import { Check, Plus } from "lucide-react";

import { Input } from "@/components/ui/input";
import { findVendorByName, vendorKey } from "@/lib/finance/expense-input";
import { cn } from "@/lib/utils";
import type { Vendor } from "@/lib/finance/types";

/** The vendor on a form: an existing one (id), a new name to add on save, or none. */
export type VendorChoice = { vendorId: string | null; name: string };

/**
 * Vendor typeahead. Matches appear under the field as you type; a name that
 * isn't in the list is offered as "Add “X” as a new vendor", and is created
 * when the form is saved. Typing a name that exactly matches a vendor picks it.
 */
export function VendorPicker({
  id,
  vendors,
  value,
  onChange,
  disabled,
  ...aria
}: {
  id: string;
  vendors: Vendor[];
  value: VendorChoice;
  /** `vendor` is the picked existing vendor, for vendor memory. */
  onChange: (choice: VendorChoice, vendor: Vendor | null) => void;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const listId = `${id}-options`;
  const query = value.name.trim();
  const key = vendorKey(query);

  const matches = React.useMemo(() => {
    const candidates = vendors.filter((v) => v.isActive || v.id === value.vendorId);
    if (!key) return candidates.slice(0, 6);
    const starts = candidates.filter((v) => vendorKey(v.name).startsWith(key));
    const contains = candidates.filter((v) => !vendorKey(v.name).startsWith(key) && vendorKey(v.name).includes(key));
    return [...starts, ...contains].slice(0, 6);
  }, [vendors, key, value.vendorId]);

  const exact = key ? findVendorByName(vendors, query) : null;
  const offerNew = Boolean(key) && !exact;
  const options: ({ kind: "vendor"; vendor: Vendor } | { kind: "new" })[] = [
    ...matches.map((vendor) => ({ kind: "vendor" as const, vendor })),
    ...(offerNew ? [{ kind: "new" as const }] : []),
  ];
  const showList = open && !disabled && options.length > 0 && !(value.vendorId && exact?.id === value.vendorId);

  const pick = (option: (typeof options)[number]) => {
    if (option.kind === "vendor") onChange({ vendorId: option.vendor.id, name: option.vendor.name }, option.vendor);
    else onChange({ vendorId: null, name: query }, null);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter" && showList) {
      event.preventDefault();
      const option = options[active];
      if (option) pick(option);
    } else if (event.key === "Escape" && showList) {
      // Close the list, not the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder="Who was paid? e.g. Walmart"
        value={value.name}
        disabled={disabled}
        maxLength={120}
        onChange={(event) => {
          const name = event.target.value;
          const match = findVendorByName(vendors, name);
          onChange(match ? { vendorId: match.id, name } : { vendorId: null, name }, match);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        {...aria}
      />
      {showList && (
        <ul id={listId} role="listbox" aria-label="Vendors" className="rounded-2xl border border-border bg-card p-1 shadow-sm">
          {options.map((option, index) => (
            <li
              key={option.kind === "vendor" ? option.vendor.id : "new"}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(option)}
              onMouseEnter={() => setActive(index)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-[15px]",
                index === active ? "bg-accent/10 text-foreground" : "text-foreground",
              )}
            >
              {option.kind === "vendor" ? (
                <>
                  <span className="min-w-0 flex-1 truncate">{option.vendor.name}</span>
                  {option.vendor.id === value.vendorId && <Check className="size-4 text-primary dark:text-accent" aria-hidden />}
                </>
              ) : (
                <>
                  <Plus className="size-4 shrink-0 text-primary dark:text-accent" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    Add <span className="font-semibold">“{query}”</span> as a new vendor
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!showList && value.name.trim() && !value.vendorId && (
        <p className="text-sm text-muted-foreground">New vendor. It will be added to your list when you save.</p>
      )}
    </div>
  );
}
