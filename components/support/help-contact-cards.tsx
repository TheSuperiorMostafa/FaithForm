import { Mail, MessageSquareText, Phone, Send } from "lucide-react";

import { HELP_CONTACT_DESCRIPTION, HELP_CONTACT_HEADING } from "@/components/support/help-copy";
import { ActionCard, ActionGrid } from "@/components/ui/action-card";
import { SectionHeader } from "@/components/ui/page-header";
import { SUPPORT_EMAIL, SUPPORT_PHONE, SUPPORT_PHONE_DISPLAY } from "@/lib/support/contact";

/**
 * Text, call, email or message FaithForm. Static, so the loading skeleton
 * renders exactly this too. "Send a message" jumps to the form below it.
 */
export function HelpContactCards() {
  return (
    <section id="contact" aria-labelledby="contact-heading" className="flex scroll-mt-24 flex-col gap-4">
      <SectionHeader id="contact-heading" title={HELP_CONTACT_HEADING} description={HELP_CONTACT_DESCRIPTION} />
      <ActionGrid>
        <ActionCard
          href={`sms:${SUPPORT_PHONE}`}
          icon={MessageSquareText}
          title="Text us"
          description={SUPPORT_PHONE_DISPLAY}
          tone="primary"
        />
        <ActionCard
          href={`tel:${SUPPORT_PHONE}`}
          icon={Phone}
          title="Call us"
          description={SUPPORT_PHONE_DISPLAY}
          tone="primary"
        />
        <ActionCard href={`mailto:${SUPPORT_EMAIL}`} icon={Mail} title="Email us" description={SUPPORT_EMAIL} />
        <ActionCard
          href="#message"
          icon={Send}
          title="Send a message"
          description="Write to us here and follow our reply below."
        />
      </ActionGrid>
    </section>
  );
}
