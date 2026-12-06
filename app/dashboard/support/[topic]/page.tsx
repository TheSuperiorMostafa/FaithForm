import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Route } from "lucide-react";

import { helpArticlesFor, helpSectionsFor } from "@/app/dashboard/support/help-content";
import { sanitizeFromPath } from "@/app/dashboard/support/ticket-helpers";
import { HelpArticleCard } from "@/components/support/help-article-card";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { coachStartHref, learnToursFor, type CoachTourId } from "@/lib/onboarding/coach-tours";
import { HELP_PAGE_PATH, helpMessageHref, isHelpTopic } from "@/lib/support/help-topics";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ topic: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * One Help section on its own page (`helpHref(topic)`): the answers about one
 * part of FaithForm, its tour, and a way to reach us. Each feature's "Get
 * help" and the top bar's Help land here, not on the top of Help.
 */
export default async function HelpTopicPage({ params, searchParams }: PageProps) {
  const [{ topic }, query, auth, access] = await Promise.all([
    params,
    searchParams,
    getChurchAuth(),
    getFeatureAccess(),
  ]);
  if (!auth) redirect("/login");
  if (!isHelpTopic(topic)) notFound();

  const allowed = access?.allowed ?? [];
  const section = helpSectionsFor(helpArticlesFor(allowed)).find((entry) => entry.id === topic);
  // A section with no answers for this church's tools: show all of Help instead.
  if (!section) redirect(HELP_PAGE_PATH);

  const tour = learnToursFor(allowed, { isAdmin: auth.isAdmin }).find((entry) => entry.helpTopic === topic);
  const messageHref = helpMessageHref(sanitizeFromPath(first(query.from)));

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link
          href={HELP_PAGE_PATH}
          className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg text-base font-semibold text-muted-foreground transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden />
          All help
        </Link>
        <PageHeader title={section.label} description="Quick answers to what churches ask most." />
      </div>

      {tour && (
        <Link href={coachStartHref(tour.id as CoachTourId)} className={cn(buttonVariants({ size: "lg" }), "self-start")}>
          <Route aria-hidden />
          Show me around: {tour.title}
        </Link>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {section.articles.map((article) => (
          <HelpArticleCard key={article.id} article={article} messageHref={messageHref} />
        ))}
      </div>

      <p className="text-[15px] text-muted-foreground">
        Still stuck?{" "}
        <Link
          href={messageHref.replace(/#message$/, "#contact")}
          className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 dark:text-accent"
        >
          Text, call, email or message us
        </Link>
        .
      </p>
    </div>
  );
}
