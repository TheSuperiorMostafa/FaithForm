import { Compass, Route } from "lucide-react";

import { HELP_TOURS_DESCRIPTION, HELP_TOURS_HEADING } from "@/components/support/help-copy";
import { ActionCard } from "@/components/ui/action-card";
import { SectionHeader } from "@/components/ui/page-header";
import type { HelpTopic } from "@/lib/support/help-topics";

/** One tour as the Help page lists it. */
export type HelpTourLink = {
  id: string;
  title: string;
  summary: string;
  topic: HelpTopic | null;
  href: string;
  steps: number;
};

/**
 * "Take a tour": every walk-through this person can take, the welcome tour
 * first. Settings links here (`#tours`) too.
 */
export function HelpTours({ tours }: { tours: HelpTourLink[] }) {
  if (tours.length === 0) return null;
  return (
    <section id="tours" aria-labelledby="tours-heading" className="flex scroll-mt-24 flex-col gap-4">
      <SectionHeader id="tours-heading" title={HELP_TOURS_HEADING} description={HELP_TOURS_DESCRIPTION} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tours.map((tour, index) => (
          <ActionCard
            key={tour.id}
            href={tour.href}
            icon={index === 0 ? Compass : Route}
            tone={index === 0 ? "primary" : "default"}
            title={tour.title}
            description={`${tour.summary} ${tour.steps} steps.`}
          />
        ))}
      </div>
    </section>
  );
}
