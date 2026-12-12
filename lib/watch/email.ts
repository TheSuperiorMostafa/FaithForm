import "server-only";

import { Resend } from "resend";

import { renderEmail, type EmailBlock, type EmailBrand } from "@/lib/email/layout";
import { isSandboxSender, resolveFromAddress } from "@/lib/email/sender";

/**
 * Watch page email: prayer requests to the church, notes to a member, and
 * service reminders.
 *
 * Prayer requests go out from `prayer@faithform.io` (override with
 * PRAYER_FROM_EMAIL) under the church's name. faithform.io is the domain our
 * mail provider already signs, so any address on it is authenticated; a
 * blank or sandbox override falls back to the normal sender.
 *
 * Nothing here logs a request's or a note's text: errors log the failure
 * only.
 */

const DEFAULT_PRAYER_FROM = "prayer@faithform.io";

export function resolvePrayerFromAddress(): string {
  const configured = process.env.PRAYER_FROM_EMAIL?.trim();
  if (configured && !isSandboxSender(configured) && configured.includes("@")) return configured;
  const base = resolveFromAddress();
  // Same domain as our normal sender, so the prayer mailbox is signed too.
  return base.endsWith("@faithform.io") ? DEFAULT_PRAYER_FROM : base;
}

/** Display names cannot carry quotes or angle brackets in a From header. */
function displayName(value: string): string {
  return value.replace(/["<>\r\n]/g, "").trim().slice(0, 80) || "FaithForm";
}

async function send(input: {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  text: string;
  label: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log(`[watch] ${input.label} not emailed (no RESEND_API_KEY)`);
    return false;
  }
  try {
    const { error } = await new Resend(apiKey).emails.send({
      from: input.from,
      to: input.to,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      subject: input.subject,
      html: input.html,
      text: input.text,
    });
    if (error) {
      console.error(`[watch] ${input.label} email was refused by the provider`);
      return false;
    }
    return true;
  } catch {
    console.error(`[watch] ${input.label} email failed to send`);
    return false;
  }
}

export type PrayerEmailInput = {
  churchName: string;
  brand: EmailBrand;
  recipient: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  body: string;
  visibility: "prayer_team" | "pastor_only";
  wantsContact: boolean;
  serviceLabel: string;
  inboxUrl: string;
};

export function prayerSubject(name: string | null, serviceLabel: string): string {
  const first = name?.trim().split(/\s+/)[0] || "Anonymous";
  return `[Prayer Request] ${first} · ${serviceLabel}`;
}

export async function sendPrayerRequestEmail(input: PrayerEmailInput): Promise<boolean> {
  const details: EmailBlock[] = [
    { kind: "detail", label: "From", value: input.name?.trim() || "Anonymous" },
  ];
  if (input.email) details.push({ kind: "detail", label: "Email", value: input.email });
  if (input.phone) details.push({ kind: "detail", label: "Phone", value: input.phone });
  details.push({
    kind: "detail",
    label: "Share with",
    value: input.visibility === "pastor_only" ? "Pastor only" : "Prayer team",
  });
  details.push({
    kind: "detail",
    label: "Contact",
    value: input.wantsContact ? "Would like someone to get in touch" : "No contact requested",
  });

  const content = renderEmail({
    title: `Prayer request: ${input.churchName}`,
    preheader: "Someone sent a prayer request from your online service.",
    heading: "New prayer request",
    brand: input.brand,
    blocks: [
      { kind: "paragraph", text: `Sent during ${input.serviceLabel} from your watch page.` },
      ...details,
      { kind: "subheading", text: "Request" },
      { kind: "quote", text: input.body },
      { kind: "button", label: "Open prayer requests", url: input.inboxUrl },
      {
        kind: "muted",
        text: input.email
          ? "Reply to this email to answer them directly."
          : "They did not leave an email address.",
      },
    ],
    footerNote: "Sent by FaithForm from your watch page.",
    permissionNote: `You received this because you receive prayer requests for ${input.churchName}.`,
  });

  return send({
    from: `${displayName(`${input.churchName} Prayer`)} <${resolvePrayerFromAddress()}>`,
    to: input.recipient,
    replyTo: input.email,
    subject: prayerSubject(input.name, input.serviceLabel),
    html: content.html,
    text: content.text,
    label: "prayer request",
  });
}

export async function sendNotesEmail(input: {
  churchName: string;
  brand: EmailBrand;
  to: string;
  title: string;
  dateLabel: string | null;
  text: string;
  /** Passages the member highlighted, listed above the notes. */
  highlights?: string[];
  notesUrl: string;
}): Promise<boolean> {
  const highlights = (input.highlights ?? []).filter((item) => item.trim());
  const paragraphs = input.text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 400)
    .map((text): EmailBlock => ({ kind: "paragraph", text }));

  const content = renderEmail({
    title: `Your notes: ${input.title}`,
    preheader: `Your sermon notes from ${input.churchName}.`,
    heading: input.title,
    brand: input.brand,
    blocks: [
      ...(input.dateLabel ? [{ kind: "muted", text: input.dateLabel } as EmailBlock] : []),
      ...(highlights.length
        ? ([
            { kind: "subheading", text: "Your highlights" },
            { kind: "list", items: highlights },
            { kind: "subheading", text: "Your notes" },
          ] as EmailBlock[])
        : []),
      ...paragraphs,
      { kind: "button", label: "Open your notes", url: input.notesUrl },
    ],
    footerNote: `Sent from ${input.churchName}'s watch page.`,
    permissionNote: "You received this because you asked for a copy of your notes.",
  });

  return send({
    from: `${displayName(input.churchName)} <${resolveFromAddress()}>`,
    to: input.to,
    subject: `Your notes: ${input.title}`,
    html: content.html,
    text: content.text,
    label: "notes",
  });
}

export async function sendServiceReminderEmail(input: {
  churchName: string;
  brand: EmailBrand;
  to: string;
  serviceTitle: string;
  whenLabel: string;
  watchUrl: string;
}): Promise<boolean> {
  const content = renderEmail({
    title: `Starting soon: ${input.serviceTitle}`,
    preheader: `${input.serviceTitle} starts ${input.whenLabel}.`,
    heading: "Your service is starting soon",
    brand: input.brand,
    blocks: [
      { kind: "paragraph", text: `${input.serviceTitle} at ${input.churchName} starts ${input.whenLabel}.` },
      { kind: "button", label: "Watch now", url: input.watchUrl },
    ],
    footerNote: `Sent by ${input.churchName}.`,
    permissionNote: "You received this because you asked to be reminded about this service.",
  });

  return send({
    from: `${displayName(input.churchName)} <${resolveFromAddress()}>`,
    to: input.to,
    subject: `Starting soon: ${input.serviceTitle}`,
    html: content.html,
    text: content.text,
    label: "service reminder",
  });
}
