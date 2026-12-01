"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Globe,
  HandCoins,
  HeartHandshake,
  MessageCircle,
  PhoneCall,
  Rocket,
  Route,
  Search,
  Settings,
  Smartphone,
  Users,
  Video,
} from "lucide-react";

import {
  searchHelpArticles,
  type HelpArticle,
  type HelpSection,
} from "@/app/dashboard/support/help-content";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/page-header";
import {
  HELP_CATEGORIES_HEADING,
  HELP_SEARCH_HEADING,
  HELP_SEARCH_PLACEHOLDER,
} from "@/components/support/help-copy";
import type { HelpTourLink } from "@/components/support/help-tours";
import { isHelpTopic, type HelpTopic } from "@/lib/support/help-topics";
import { cn } from "@/lib/utils";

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

/** Point the address bar at the open section without a navigation. */
function syncTopicInUrl(topic: HelpTopic | null) {
  try {
    const url = new URL(window.location.href);
    if (topic) url.searchParams.set("topic", topic);
    else url.searchParams.delete("topic");
    url.hash = topic ?? "";
    window.history.replaceState(window.history.state, "", url);
  } catch {
    // The address bar is a convenience; the page works without it.
  }
}

function scrollToSection(id: string, smooth: boolean) {
  const element = document.getElementById(id);
  if (!element) return;
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ block: "start", behavior: smooth && !reduceMotion ? "smooth" : "auto" });
}

/**
 * The searchable part of Help: a search box, the categories, and the answers
 * for the open category. Categories are linkable (`?topic=<id>#<id>`, see
 * `helpHref`) so each feature's "Get help" opens its own section.
 */
export function HelpCenter({
  sections,
  initialTopic,
  tours = [],
}: {
  sections: HelpSection[];
  initialTopic: HelpTopic | null;
  /** "Take a tour" links; an open section offers the one for its topic. */
  tours?: HelpTourLink[];
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [openTopic, setOpenTopic] = useState<HelpTopic | null>(() =>
    initialTopic && sections.some((section) => section.id === initialTopic) ? initialTopic : null,
  );

  const trimmed = query.trim();
  const results = useMemo(() => searchHelpArticles(sections, trimmed), [sections, trimmed]);
  const openSection = sections.find((section) => section.id === openTopic) ?? null;

  // Arriving from a feature's "Get help": bring its section into view once.
  // Later opens scroll from `chooseTopic`.
  const arrivalTopic = useRef(openTopic);
  useEffect(() => {
    const topic = arrivalTopic.current;
    if (!topic) return;
    const frame = window.requestAnimationFrame(() => scrollToSection(topic, false));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const chooseTopic = useCallback(
    (topic: HelpTopic | null, scroll = true) => {
      setOpenTopic(topic);
      setQuery("");
      syncTopicInUrl(topic);
      if (topic && scroll) {
        window.requestAnimationFrame(() => scrollToSection(topic, true));
      }
    },
    [],
  );

  // Same-page links such as "#live-streaming" open that section too.
  useEffect(() => {
    const onHashChange = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      if (isHelpTopic(hash) && sections.some((section) => section.id === hash)) {
        chooseTopic(hash);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [chooseTopic, sections]);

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
        <>
          <section aria-labelledby={`${searchId}-categories`} className="flex flex-col gap-4">
            <SectionHeader id={`${searchId}-categories`} title={HELP_CATEGORIES_HEADING} />
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {sections.map((section) => {
                const Icon = HELP_TOPIC_ICONS[section.id];
                const open = section.id === openTopic;
                return (
                  <li key={section.id} className="min-w-0">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={open ? section.id : undefined}
                      onClick={() => chooseTopic(open ? null : section.id)}
                      className={cn(
                        "flex min-h-[88px] w-full items-center gap-4 rounded-2xl border bg-card p-4 text-left text-card-foreground shadow-sm transition-colors hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none",
                        open ? "border-accent ring-1 ring-accent" : "border-border",
                      )}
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
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {openSection && (
            <section
              id={openSection.id}
              aria-labelledby={`${searchId}-${openSection.id}`}
              className="flex scroll-mt-24 flex-col gap-4"
            >
              <SectionHeader
                id={`${searchId}-${openSection.id}`}
                title={openSection.label}
                description="Quick answers to what churches ask most."
                action={
                  <Button variant="ghost" onClick={() => chooseTopic(null, false)}>
                    Close
                  </Button>
                }
              />
              {(() => {
                const tour = tours.find((entry) => entry.topic === openSection.id);
                return tour ? (
                  <Link href={tour.href} className={cn(buttonVariants({ size: "lg" }), "self-start")}>
                    <Route aria-hidden />
                    Show me around: {tour.title}
                  </Link>
                ) : null;
              })()}
              <div className="grid gap-4 md:grid-cols-2">
                {openSection.articles.map((article) => (
                  <HelpArticleCard key={article.id} article={article} />
                ))}
              </div>
              <p className="text-[15px] text-muted-foreground">
                Still stuck?{" "}
                <Link
                  href="#contact"
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 dark:text-accent"
                >
                  Text, call, email or message us
                </Link>
                .
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function HelpArticleCard({ article, sectionLabel }: { article: HelpArticle; sectionLabel?: string }) {
  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-3 p-6">
        {sectionLabel && (
          <p className="text-sm font-semibold text-muted-foreground">{sectionLabel}</p>
        )}
        <h3 className="font-heading text-lg font-bold text-foreground">{article.question}</h3>
        <p className="flex-1 text-[15px] leading-relaxed text-muted-foreground">{article.answer}</p>
        {article.href && article.linkLabel ? (
          <Link
            href={article.href}
            className={buttonVariants({ variant: "outline", className: "self-start whitespace-normal text-left" })}
          >
            {article.linkLabel}
            <ArrowRight aria-hidden />
          </Link>
        ) : (
          <Link
            href="#message"
            className={buttonVariants({ variant: "outline", className: "self-start whitespace-normal text-left" })}
          >
            Send us a message
            <ArrowRight aria-hidden />
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
