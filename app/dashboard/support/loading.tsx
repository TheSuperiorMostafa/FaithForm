import { Search } from "lucide-react";

import {
  HELP_PAGE_DESCRIPTION,
  HELP_PAGE_TITLE,
  SUPPORT_RESPONSE_TIME,
  SUPPORT_TICKET_BODY_MAX,
} from "@/app/dashboard/support/ticket-helpers";
import {
  HELP_CATEGORIES_HEADING,
  HELP_SEARCH_HEADING,
  HELP_SEARCH_PLACEHOLDER,
  HELP_TOURS_DESCRIPTION,
  HELP_TOURS_HEADING,
} from "@/components/support/help-copy";
import { HelpContactCards } from "@/components/support/help-contact-cards";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";

/**
 * Mirrors the Help page: the header, search banner, every heading and the
 * contact cards render as real text; only the categories (which depend on
 * your church's tools) and your own messages shimmer.
 */
export default function SupportLoading() {
  return (
    <SkeletonContainer className="flex w-full flex-col gap-8" label="help">
      <PageHeader title={HELP_PAGE_TITLE} description={HELP_PAGE_DESCRIPTION} />

      <div className="flex flex-col gap-8">
        <section className="flex flex-col items-center gap-5 rounded-3xl bg-primary px-5 py-8 text-center text-primary-foreground shadow-sm sm:px-10 sm:py-10 dark:border dark:border-accent/40 dark:bg-accent/15 dark:text-foreground">
          <h2 className="font-heading text-[26px] font-bold leading-tight sm:text-[32px]">{HELP_SEARCH_HEADING}</h2>
          <div aria-hidden className="relative w-full lg:w-2/3">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <div className="flex min-h-12 w-full items-center rounded-[10px] border-[1.5px] border-border bg-background py-3 pl-12 pr-4 text-left text-base text-muted-foreground shadow-sm">
              {HELP_SEARCH_PLACEHOLDER}
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <SectionHeader title={HELP_CATEGORIES_HEADING} />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 9 }).map((_, index) => (
              <li
                key={index}
                className="flex min-h-[88px] min-w-0 items-center gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
              >
                <Skeleton className="size-12 shrink-0 rounded-2xl" />
                <span className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-5 w-40 max-w-full" />
                  <Skeleton className="h-4 w-20" />
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Which tours someone sees depends on their church's tools: shimmer the cards. */}
      <section className="flex flex-col gap-4">
        <SectionHeader title={HELP_TOURS_HEADING} description={HELP_TOURS_DESCRIPTION} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div
              key={index}
              className="flex min-h-[152px] flex-col justify-between gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
            >
              <Skeleton className="size-14 rounded-2xl" />
              <span className="space-y-2">
                <Skeleton className="h-5 w-40 max-w-full" />
                <Skeleton className="h-4 w-full" />
              </span>
            </div>
          ))}
        </div>
      </section>

      <HelpContactCards />

      <section className="flex flex-col gap-4">
        <SectionHeader
          title="Send us a message"
          description={`Tell us what you need. We reply by email ${SUPPORT_RESPONSE_TIME}.`}
        />
        <Card>
          <CardContent className="flex flex-col gap-5 p-6">
            <div className="flex flex-col gap-2">
              <p className="text-base font-semibold leading-none">Message</p>
              <Skeleton className="h-[195px] w-full rounded-[10px]" />
              <p className="text-xs text-muted-foreground">
                Up to {SUPPORT_TICKET_BODY_MAX.toLocaleString()} characters.
              </p>
            </div>
            <div className="flex min-h-12 items-center rounded-2xl border border-border bg-card/50 px-5 py-3">
              <span className="space-y-0.5">
                <span className="block text-[15px] font-semibold">Add a subject line</span>
                <span className="block text-sm text-muted-foreground">
                  Optional. If you skip it, we use the first line of your message.
                </span>
              </span>
            </div>
            <div>
              <span className="inline-flex min-h-12 items-center rounded-[10px] bg-accent px-7 text-base font-semibold text-accent-foreground">
                Send message
              </span>
            </div>
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeader
          title="Your messages"
          description="Everything your church has sent us, and our replies."
        />
        <ul className="divide-y divide-border rounded-3xl border border-border bg-card shadow-sm">
          {Array.from({ length: 2 }).map((_, index) => (
            <li key={index} className="flex min-h-[72px] items-center gap-4 px-5 py-4">
              <span className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-5 w-64 max-w-full" />
                <Skeleton className="h-4 w-40" />
              </span>
              <Skeleton className="h-8 w-28 rounded-full" />
            </li>
          ))}
        </ul>
      </section>
    </SkeletonContainer>
  );
}
