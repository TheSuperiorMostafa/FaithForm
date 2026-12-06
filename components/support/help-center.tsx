"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Globe,
  HandCoins,
  HeartHandshake,
  MessageCircle,
  PhoneCall,
  Rocket,
  Search,
  Settings,
  Smartphone,
  Users,
  Video,
} from "lucide-react";

import { searchHelpArticles, type HelpSection } from "@/app/dashboard/support/help-content";
import { HelpArticleCard } from "@/components/support/help-article-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/page-header";
import {
  HELP_CATEGORIES_HEADING,
  HELP_SEARCH_HEADING,
  HELP_SEARCH_PLACEHOLDER,
} from "@/components/support/help-copy";
import { helpHref, isHelpTopic, type HelpTopic } from "@/lib/support/help-topics";

const HELP_TOPIC_ICONS: Record<HelpTopic, LucideIcon> = {
  "getting-started": Rocket,
  people: Users,
  events: CalendarDays,
  communications: MessageCircle,
  attendance: ClipboardCheck,
  "volunteers-groups": HeartHandshake,
  "church-website": Globe,
  "church-app": Smartphone,
  "live-streaming": Video,
  "online-giving": HandCoins,
  "services-sermons": BookOpen,
  "phone-assistant": PhoneCall,
  "account-settings": Settings,
};

function answerCount(count: number): string {
  return count === 1 ? "1 answer" : `${count} answers`;
}

/**
 * The searchable part of Help: a search box and the categories. Each
 * category is its own page (`helpHref(topic)`), which is also where each
 * feature's "Get help" goes.
 */
export function HelpCenter({ sections }: { sections: HelpSection[] }) {
  const searchId = useId();
  const router = useRouter();
  const [query, setQuery] = useState("");

  const trimmed = query.trim();
  const results = useMemo(() => searchHelpArticles(sections, trimmed), [sections, trimmed]);

  // Older links such as "/dashboard/support#live-streaming" open that section's page.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (isHelpTopic(hash) && sections.some((section) => section.id === hash)) {
      router.replace(helpHref(hash));
    }
  }, [router, sections]);

  return (
    <div className="flex flex-col gap-8">
      <section
        aria-labelledby={`${searchId}-heading`}
        className="flex flex-col items-center gap-5 rounded-3xl bg-primary px-5 py-8 text-center text-primary-foreground shadow-sm sm:px-10 sm:py-10 dark:border dark:border-accent/40 dark:bg-accent/15 dark:text-foreground"
      >
        <h2 id={`${searchId}-heading`} className="font-heading text-[26px] font-bold leading-tight sm:text-[32px]">
          {HELP_SEARCH_HEADING}
        </h2>
        <div className="relative w-full lg:w-2/3">
          <label htmlFor={searchId} className="sr-only">
            Search help
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={HELP_SEARCH_PLACEHOLDER}
            autoComplete="off"
            className="min-h-12 pl-12 text-base text-foreground"
          />
        </div>
      </section>

      <p className="sr-only" aria-live="polite">
        {trimmed ? (results.length ? `${answerCount(results.length)} found` : "No answers found") : ""}
      </p>

      {trimmed ? (
        <section aria-labelledby={`${searchId}-results`} className="flex flex-col gap-4">
          <SectionHeader
            id={`${searchId}-results`}
            title={`Answers for “${trimmed}”`}
            description={results.length ? answerCount(results.length) : undefined}
            action={
              results.length ? (
                <Button variant="outline" onClick={() => setQuery("")}>
                  Clear search
                </Button>
              ) : null
            }
          />
          {results.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {results.map(({ article, sectionLabel }) => (
                <HelpArticleCard key={article.id} article={article} sectionLabel={sectionLabel} />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon={Search}
              title={`No answers for “${trimmed}”`}
              description="Try a different word, or ask us. A real person at FaithForm will help."
              action={
                <>
                  <Button variant="outline" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                  <Link href="#message" className={buttonVariants()}>
                    Send us a message
                  </Link>
                </>
              }
            />
          )}
        </section>
      ) : (
        <section aria-labelledby={`${searchId}-categories`} className="flex flex-col gap-4">
          <SectionHeader id={`${searchId}-categories`} title={HELP_CATEGORIES_HEADING} />
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sections.map((section) => {
              const Icon = HELP_TOPIC_ICONS[section.id];
              return (
                <li key={section.id} className="min-w-0">
                  <Link
                    href={helpHref(section.id)}
                    className="flex min-h-[88px] w-full items-center gap-4 rounded-2xl border border-border bg-card p-4 text-left text-card-foreground shadow-sm transition-colors hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none"
                  >
                    <span
                      aria-hidden
                      className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/[0.06] text-primary dark:bg-accent/15 dark:text-accent"
                    >
                      <Icon className="size-6" strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-heading text-base font-bold leading-snug">
                        {section.label}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {answerCount(section.articles.length)}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
