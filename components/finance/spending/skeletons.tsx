import { ArrowLeft, CalendarClock, ChevronDown, ChevronRight, Plus, Store } from "lucide-react";

import {
  EXPENSES_DESCRIPTION,
  SPENDING_DESCRIPTION,
  SubsectionHeader,
} from "@/components/finance/spending/shared";
import { buttonVariants } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";
import { EXPENSE_RANGES } from "@/lib/finance/expense-input";
import { cn } from "@/lib/utils";

/**
 * Loading states for Spending. Static text and buttons render as real
 * content (as non-interactive look-alikes); only data shimmers. Geometry
 * matches the resolved pages: same section gaps, list cards and row heights.
 */

function StaticButton({
  children,
  variant = "outline",
  size = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: "default" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  className?: string;
}) {
  return (
    <span aria-hidden className={cn(buttonVariants({ variant, size }), "pointer-events-none", className)}>
      {children}
    </span>
  );
}

function ListShell({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-border rounded-3xl border border-border bg-card p-2 shadow-sm">{children}</div>;
}

function BillRowSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-56 max-w-full" />
        <Skeleton className="mt-1 h-7 w-28 rounded-full" />
      </div>
      <Skeleton className="h-5 w-24" />
      <div className="flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-[10px] sm:w-[72px] sm:flex-none" />
        <Skeleton className="h-11 flex-1 rounded-[10px] sm:w-[136px] sm:flex-none" />
      </div>
    </div>
  );
}

export function ExpenseRowSkeleton({ badge = false }: { badge?: boolean }) {
  return (
    <div className="flex min-h-[72px] items-center gap-3 rounded-2xl px-3 py-3 sm:gap-4 sm:px-4">
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-5 w-44 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
        {badge && <Skeleton className="mt-1 h-7 w-24 rounded-full" />}
      </div>
      <Skeleton className="h-5 w-20" />
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground/50" />
    </div>
  );
}

export function SpendingSkeleton() {
  return (
    <SkeletonContainer label="Spending" className="flex w-full flex-col gap-8">
      <SectionHeader
        title="Spending"
        description={SPENDING_DESCRIPTION}
        action={
          <StaticButton variant="default" size="lg">
            <Plus aria-hidden />
            Add expense
          </StaticButton>
        }
      />

      <section className="flex flex-col gap-4">
        <SubsectionHeader
          title="Bills coming up"
          description={<Skeleton className="my-0.5 h-4 w-72 max-w-full" />}
          action={
            <StaticButton>
              <CalendarClock aria-hidden />
              All bills
            </StaticButton>
          }
        />
        <ListShell>
          <BillRowSkeleton />
          <BillRowSkeleton />
        </ListShell>
      </section>

      <section className="flex flex-col gap-4">
        <SubsectionHeader
          title="Expenses"
          description={EXPENSES_DESCRIPTION}
          action={
            <StaticButton>
              <Store aria-hidden />
              Vendors
            </StaticButton>
          }
        />
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div aria-hidden className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
              {EXPENSE_RANGES.map((range) => (
                <span
                  key={range.value}
                  className={cn(
                    "flex min-h-11 items-center rounded-lg px-4 text-[15px] font-semibold",
                    range.value === "all" ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  {range.label}
                </span>
              ))}
            </div>
            <span
              aria-hidden
              className="flex min-h-11 items-center gap-3 rounded-xl border border-border bg-card px-4 text-[15px] font-semibold"
            >
              <span className="size-5 rounded border-[1.5px] border-border" />
              No receipt yet
            </span>
          </div>
          <div aria-hidden className="rounded-2xl border border-border bg-card/50">
            <div className="flex min-h-12 items-center justify-between gap-3 px-5 py-3">
              <span className="space-y-0.5">
                <span className="block text-[15px] font-semibold text-foreground">More filters</span>
                <span className="block text-sm text-muted-foreground">Category, fund, vendor, ministry</span>
              </span>
              <ChevronDown className="size-5 shrink-0 text-muted-foreground" />
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="my-0.5 h-5 w-48" />
          <ListShell>
            {Array.from({ length: 6 }).map((_, i) => (
              <ExpenseRowSkeleton key={i} badge={i === 1} />
            ))}
          </ListShell>
        </div>
      </section>
    </SkeletonContainer>
  );
}

function BackStatic() {
  return (
    <StaticButton variant="ghost" size="sm" className="-ml-3 self-start">
      <ArrowLeft aria-hidden />
      Back to Spending
    </StaticButton>
  );
}

function ManagerRowSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-5 w-44 max-w-full" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="h-5 w-24" />
      <div className="flex gap-2">
        <Skeleton className="h-11 flex-1 rounded-[10px] sm:w-[76px] sm:flex-none" />
        <Skeleton className="h-11 flex-1 rounded-[10px] sm:w-[148px] sm:flex-none" />
      </div>
    </div>
  );
}

export const BILLS_DESCRIPTION =
  "Regular bills like electric, insurance and the mortgage. FaithForm reminds you before each one is due.";
export const VENDORS_DESCRIPTION = "The people and companies the church pays. Vendors are added for you when you record an expense.";

export function ManagerSkeleton({ kind }: { kind: "bills" | "vendors" }) {
  return (
    <SkeletonContainer label={kind === "bills" ? "Bills" : "Vendors"} className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-4">
        <BackStatic />
        <SectionHeader
          title={kind === "bills" ? "Bills" : "Vendors"}
          description={kind === "bills" ? BILLS_DESCRIPTION : VENDORS_DESCRIPTION}
          action={
            <StaticButton variant="default" size="lg">
              <Plus aria-hidden />
              {kind === "bills" ? "Add a bill" : "Add vendor"}
            </StaticButton>
          }
        />
      </div>
      <ListShell>
        {Array.from({ length: 5 }).map((_, i) => (
          <ManagerRowSkeleton key={i} />
        ))}
      </ListShell>
    </SkeletonContainer>
  );
}

export function ExpenseDetailSkeleton() {
  return (
    <SkeletonContainer label="Expense" className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-4">
        <BackStatic />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-5 w-40" />
          </div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="flex flex-col gap-6">
          <div className="rounded-2xl border border-border bg-card p-6 shadow-card dark:shadow-none">
            <h3 className="font-heading text-lg font-semibold">Where it went</h3>
            <div className="mt-4 divide-y divide-border">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-4 py-3">
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                  <Skeleton className="h-5 w-20" />
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-6 shadow-card dark:shadow-none">
            <h3 className="font-heading text-lg font-semibold">Details</h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-5 w-36" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-6 shadow-card dark:shadow-none">
          <h3 className="font-heading text-lg font-semibold">Receipt</h3>
          <Skeleton className="mt-4 h-12 w-full rounded-2xl" />
        </div>
      </div>
    </SkeletonContainer>
  );
}
