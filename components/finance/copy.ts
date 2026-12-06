import type { SectionLinkTab } from "@/components/dashboard/section-link-tabs";

export const FINANCE_TITLE = "Finance";
export const FINANCE_DESCRIPTION =
  "Your church's money in one place: what came in, what went out, and what's set aside.";

/** Four links at most (dashboard UX checklist). Funds and Settings live in the header. */
export const FINANCE_TABS: SectionLinkTab[] = [
  { label: "Overview", href: "/dashboard/finance", match: "exact" },
  { label: "Spending", href: "/dashboard/finance/spending" },
  { label: "Budgets", href: "/dashboard/finance/budgets" },
  { label: "Reports", href: "/dashboard/finance/reports" },
];

/** Shown in onboarding and Settings, and part of the terms (spec §7). */
export const FINANCE_LIABILITY_NOTE =
  "FaithForm keeps your records and builds your reports. Your treasurer and accountant remain responsible for filings.";

export const READ_ONLY_NOTE = "You can view everything here. Only your treasurer can make changes.";
