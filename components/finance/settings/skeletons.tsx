import { Plus } from "lucide-react";

import { GroupLabel, PanelHeader } from "@/components/finance/settings/panel";
import { RoleGuide } from "@/components/finance/settings/people-manager";
import {
  BALANCE_SHEET_COPY,
  BOOKS_FIELDS,
  HISTORY_COPY,
  PANEL_COPY,
  PASTOR_GIVING_COPY,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "@/components/finance/settings/sections";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";

/**
 * Loading states for each settings panel, drawn to the same geometry as the
 * panel: headings, labels and help are real text; only data shimmers.
 */

function StaticButton({ children, variant = "default" }: { children: React.ReactNode; variant?: "default" | "outline" }) {
  return (
    <span aria-hidden className={buttonVariants({ variant, size: "lg" })}>
      {children}
    </span>
  );
}

function RowsSkeleton({ rows, compact = false, avatar = false }: { rows: number; compact?: boolean; avatar?: boolean }) {
  return (
    <ul aria-hidden className="divide-y divide-border rounded-3xl border border-border bg-card p-2 shadow-sm">
      {Array.from({ length: rows }).map((_, i) => (
        <li
          key={i}
          className={
            compact
              ? "flex min-h-[52px] items-center gap-3 px-3 py-2"
              : "flex min-h-[72px] items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4"
          }
        >
          {avatar && <Skeleton className="size-11 shrink-0 rounded-2xl" />}
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={compact ? "h-4 w-36" : "h-5 w-44 max-w-full"} />
            {!compact && <Skeleton className="h-4 w-64 max-w-full" />}
          </div>
          <Skeleton className="h-11 w-24 shrink-0 rounded-[10px]" />
        </li>
      ))}
    </ul>
  );
}

function BooksSkeleton() {
  const fields = [
    BOOKS_FIELDS.fiscal,
    BOOKS_FIELDS.basis,
    BOOKS_FIELDS.denomination,
    BOOKS_FIELDS.reconciled,
    BOOKS_FIELDS.horizon,
    BOOKS_FIELDS.reminder,
  ];
  return (
    <div className="flex flex-col gap-5">
      <PanelHeader title={PANEL_COPY.books.title} description={PANEL_COPY.books.description} />
      <div className="flex flex-col gap-6">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-col gap-6">
            <div className="grid gap-6 sm:grid-cols-2">
              {fields.map((field) => (
                <div key={field.label} className="flex flex-col gap-2">
                  <p className="text-[15px] font-semibold text-foreground">{field.label}</p>
                  <Skeleton className="h-11 w-full rounded-[10px]" />
                  <p className="text-sm text-muted-foreground">{field.help}</p>
                </div>
              ))}
            </div>
            <div className="flex justify-end border-t border-border pt-5">
              <Skeleton className="h-12 w-40 rounded-[10px]" />
            </div>
          </div>
        </Card>
        <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-start gap-4">
            <Skeleton className="size-11 shrink-0 rounded-2xl" />
            <div className="min-w-0 space-y-1">
              <p className="text-base font-semibold text-foreground">{PASTOR_GIVING_COPY.label}</p>
              <p className="text-[15px] text-muted-foreground">{PASTOR_GIVING_COPY.help}</p>
            </div>
          </div>
          <Skeleton className="h-11 w-24 self-end rounded-full sm:self-center" />
        </Card>
      </div>
    </div>
  );
}

function FundsSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <PanelHeader
        title={PANEL_COPY.funds.title}
        description={PANEL_COPY.funds.description}
        action={
          <StaticButton>
            <Plus className="size-5" />
            Add a fund
          </StaticButton>
        }
      />
      <RowsSkeleton rows={3} avatar />
    </div>
  );
}

function CategorySkeleton({ lines }: { lines: number }) {
  return (
    <Card aria-hidden className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-11 w-40 rounded-[10px]" />
      </div>
      <ul className="divide-y divide-border">
        {Array.from({ length: lines }).map((_, i) => (
          <li key={i} className="flex min-h-[52px] items-center gap-3 px-4 py-2 sm:px-5">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="ml-auto h-11 w-20 rounded-[10px]" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function LinesSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title={PANEL_COPY.lines.title}
        description={PANEL_COPY.lines.description}
        action={<StaticButton>Add a category</StaticButton>}
      />
      <div className="flex flex-col gap-3">
        <GroupLabel>Income</GroupLabel>
        <CategorySkeleton lines={3} />
        <CategorySkeleton lines={2} />
      </div>
      <div className="flex flex-col gap-3">
        <GroupLabel>Expenses</GroupLabel>
        <CategorySkeleton lines={4} />
      </div>
      <AdvancedSection title={BALANCE_SHEET_COPY.title} description={BALANCE_SHEET_COPY.description}>
        <span />
      </AdvancedSection>
    </div>
  );
}

function MinistriesSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <PanelHeader title={PANEL_COPY.ministries.title} description={PANEL_COPY.ministries.description} />
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex flex-1 flex-col gap-2">
            <p className="text-[15px] font-semibold text-foreground">New ministry</p>
            <Skeleton className="h-11 w-full rounded-[10px]" />
          </div>
          <Skeleton className="h-12 w-40 rounded-[10px] sm:mt-[30px]" />
        </div>
      </Card>
      <RowsSkeleton rows={3} compact />
    </div>
  );
}

function PeopleSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <PanelHeader title={PANEL_COPY.people.title} description={PANEL_COPY.people.description} />
      <RoleGuide />
      <RowsSkeleton rows={3} avatar />
    </div>
  );
}

function CloseSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <PanelHeader title={PANEL_COPY.close.title} description={PANEL_COPY.close.description} />
      <Card aria-hidden className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex items-start gap-4">
          <Skeleton className="size-11 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-7 w-72 max-w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/5" />
          </div>
        </div>
        <div className="flex gap-3 border-t border-border pt-5">
          <Skeleton className="h-12 w-48 rounded-[10px]" />
        </div>
      </Card>
      <AdvancedSection title={HISTORY_COPY.title} description={HISTORY_COPY.description}>
        <span />
      </AdvancedSection>
    </div>
  );
}

function PanelSkeleton({ section }: { section: SettingsSection }) {
  switch (section) {
    case "funds":
      return <FundsSkeleton />;
    case "lines":
      return <LinesSkeleton />;
    case "ministries":
      return <MinistriesSkeleton />;
    case "people":
      return <PeopleSkeleton />;
    case "close":
      return <CloseSkeleton />;
    default:
      return <BooksSkeleton />;
  }
}

/**
 * One panel's loading state. `bare` drops the status wrapper for use inside
 * a page-level SkeletonContainer (loading.tsx).
 */
export function SectionSkeleton({ section, bare = false }: { section: SettingsSection; bare?: boolean }) {
  if (bare) return <PanelSkeleton section={section} />;
  const label = SETTINGS_SECTIONS.find((s) => s.value === section)?.label ?? "settings";
  return (
    <SkeletonContainer label={`Finance settings: ${label}`}>
      <PanelSkeleton section={section} />
    </SkeletonContainer>
  );
}
