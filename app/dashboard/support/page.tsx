import { redirect } from "next/navigation";

import {
  HELP_PAGE_DESCRIPTION,
  HELP_PAGE_TITLE,
  SUPPORT_RESPONSE_TIME,
  sanitizeFromPath,
} from "@/app/dashboard/support/ticket-helpers";
import { helpArticlesFor, helpSectionsFor } from "@/app/dashboard/support/help-content";
import { HelpCenter } from "@/components/support/help-center";
import { HelpContactCards } from "@/components/support/help-contact-cards";
import { HelpTours, type HelpTourLink } from "@/components/support/help-tours";
import { SupportTicketForm } from "@/components/support/support-ticket-form";
import { SupportTicketsList } from "@/components/support/support-tickets-list";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { getChurchAuth } from "@/lib/auth/church";
import { getFeatureAccess } from "@/lib/features/access";
import { getChurchSupportTickets } from "@/lib/queries/support";
import { coachStartHref, learnToursFor, type CoachTourId } from "@/lib/onboarding/coach-tours";
import { isHelpTopic } from "@/lib/support/help-topics";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ from?: string | string[]; topic?: string | string[] }>;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Help: search and categories first (each category linkable with
 * `helpHref(topic)`), then the ways to reach us, the message form, and the
 * church's earlier messages.
 */
export default async function SupportPage({ searchParams }: PageProps) {
  const [query, auth, access] = await Promise.all([
    searchParams,
    getChurchAuth(),
    getFeatureAccess(),
  ]);
  if (!auth) redirect("/login");

  const fromPath = sanitizeFromPath(first(query.from));
  const rawTopic = first(query.topic);
  const initialTopic = isHelpTopic(rawTopic) ? rawTopic : null;
  const sections = helpSectionsFor(helpArticlesFor(access?.allowed ?? []));
  const tours: HelpTourLink[] = learnToursFor(access?.allowed ?? [], { isAdmin: auth.isAdmin }).map((tour) => ({
    id: tour.id,
    title: tour.title,
    summary: tour.summary,
    topic: tour.helpTopic ?? null,
    href: coachStartHref(tour.id as CoachTourId),
    steps: tour.steps.length,
  }));

  let tickets: Awaited<ReturnType<typeof getChurchSupportTickets>> | null = null;
  try {
    tickets = await getChurchSupportTickets(auth.churchId);
  } catch (error) {
    console.error("[help] tickets failed to load:", error);
  }

  return (
    <div className="flex w-full flex-col gap-8">
      <PageHeader title={HELP_PAGE_TITLE} description={HELP_PAGE_DESCRIPTION} />

      {/* Keyed so following another section's link while on Help reopens it. */}
      <HelpCenter key={initialTopic ?? "all"} sections={sections} initialTopic={initialTopic} tours={tours} />

      <HelpTours tours={tours} />

      <HelpContactCards />

      <section id="message" aria-labelledby="message-heading" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeader
          id="message-heading"
          title="Send us a message"
          description={`Tell us what you need. We reply by email ${SUPPORT_RESPONSE_TIME}.`}
        />
        <Card>
          <CardContent className="p-6">
            <SupportTicketForm fromPath={fromPath} />
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="tickets-heading" className="flex flex-col gap-4">
        <SectionHeader
          id="tickets-heading"
          title="Your messages"
          description="Everything your church has sent us, and our replies."
        />
        {tickets ? (
          <SupportTicketsList tickets={tickets} />
        ) : (
          <ErrorState
            compact
            title="Your messages didn't load"
            description="Nothing was lost. Refresh the page to try again."
          />
        )}
      </section>
    </div>
  );
}
