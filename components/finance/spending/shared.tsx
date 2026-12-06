import Link from "next/link";
import { ArrowLeft, Eye } from "lucide-react";

import { READ_ONLY_NOTE } from "@/components/finance/copy";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Account, Fund, Ministry, Vendor } from "@/lib/finance/types";
import type { Ymd } from "@/lib/finance/dates";

export const SPENDING_DESCRIPTION = "Bills coming due, and everything the church has paid for.";
export const EXPENSES_DESCRIPTION = "Newest first. Open one to see the receipt, or to void it.";

/** Everything the expense and bill forms choose from. Plain data, safe to send to the browser. */
export type SpendingOptions = {
  accounts: Account[];
  funds: Fund[];
  ministries: Ministry[];
  vendors: Vendor[];
  /** Bank and card accounts an expense can be paid from. */
  paidFrom: { id: string; name: string }[];
  defaultPaidFromId: string | null;
  generalFundId: string | null;
  /** Money on hand per fund (for the restricted-fund warning). */
  fundCash: Record<string, number>;
  today: Ymd;
};

export function lineName(accounts: Pick<Account, "id" | "name">[], id: string): string {
  return accounts.find((a) => a.id === id)?.name ?? "Unknown line";
}

export function fundName(funds: Pick<Fund, "id" | "name">[], id: string): string {
  return funds.find((f) => f.id === id)?.name ?? "Unknown fund";
}

/** "Kitchen Supplies" or "Split across 3 lines". */
export function linesSummary(accounts: Pick<Account, "id" | "name">[], lines: { accountId: string }[]): string {
  const distinct = Array.from(new Set(lines.map((l) => l.accountId)));
  if (distinct.length === 0) return "No line";
  if (distinct.length === 1) return lineName(accounts, distinct[0]);
  return `Split across ${distinct.length} lines`;
}

/** "General Fund" or "2 funds". */
export function fundsSummary(funds: Pick<Fund, "id" | "name">[], lines: { fundId: string }[]): string {
  const distinct = Array.from(new Set(lines.map((l) => l.fundId)));
  if (distinct.length === 0) return "";
  if (distinct.length === 1) return fundName(funds, distinct[0]);
  return `${distinct.length} funds`;
}

export function ReadOnlyNote({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex items-start gap-3 rounded-2xl border border-border bg-card px-5 py-4 text-[15px] text-muted-foreground",
        className,
      )}
    >
      <Eye className="mt-0.5 size-5 shrink-0" aria-hidden />
      {READ_ONLY_NOTE}
    </p>
  );
}

/** A heading inside a section of the Spending page (one level under the page's SectionHeader). */
export function SubsectionHeader({
  id,
  title,
  description,
  action,
}: {
  id?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h3 id={id} className="font-heading text-lg font-bold text-foreground">
          {title}
        </h3>
        {description && <div className="text-[15px] text-muted-foreground">{description}</div>}
      </div>
      {action}
    </div>
  );
}

export function BackToSpending() {
  return (
    <Link
      href="/dashboard/finance/spending"
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-3 self-start")}
    >
      <ArrowLeft aria-hidden />
      Back to Spending
    </Link>
  );
}

/** Small inline notice for warnings inside forms (amber, never blocking). */
export function WarningNotice({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-[15px] text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/[0.06] px-4 py-3 text-[15px] font-medium text-destructive">
      {message}
    </p>
  );
}
