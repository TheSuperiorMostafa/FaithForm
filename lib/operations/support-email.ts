import { renderEmail, type EmailBlock } from "@/lib/email/layout";
import { SUPPORT_EMAIL } from "@/lib/email/support-ticket";
import { operationsAlertRecipients } from "@/lib/operations/alerts";

/**
 * Internal email to the FaithForm team, never to a church. Recipients come
 * from SUPPORT_NOTIFY_EMAIL (default support@faithform.io); `technical` uses
 * TECH_SUPPORT_EMAIL when set, so live-stream failures can reach whoever is
 * on call for streaming.
 */
export function technicalSupportRecipients(): string[] {
  const configured = process.env.TECH_SUPPORT_EMAIL?.trim();
  return configured
    ? [...new Set(configured.split(",").map((v) => v.trim()).filter(Boolean))]
    : operationsAlertRecipients();
}

export async function sendInternalSupportEmail(input: {
  subject: string;
  blocks: EmailBlock[];
  /** Resend idempotency key: the same key never sends twice. */
  idempotencyKey: string;
  technical?: boolean;
  fetcher?: typeof fetch;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const to = input.technical ? technicalSupportRecipients() : operationsAlertRecipients();
  if (!apiKey || to.length === 0) return false;
  const content = renderEmail({
    title: input.subject,
    preheader: input.subject,
    heading: input.subject,
    blocks: input.blocks,
    footerNote: "FaithForm operations monitoring",
    permissionNote: "You received this because you receive FaithForm's internal support notifications.",
  });
  try {
    const result = await (input.fetcher ?? fetch)("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from: `FaithForm Support <${process.env.SUPPORT_FROM_EMAIL?.trim() || SUPPORT_EMAIL}>`,
        to,
        subject: input.subject,
        html: content.html,
        text: content.text,
      }),
    });
    return result.ok;
  } catch {
    return false;
  }
}
