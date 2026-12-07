import type { SupabaseClient } from "@supabase/supabase-js";

import { getFaithFormSmsSender, type ChurchSmsSender } from "@/lib/sms/church-sender";
import { toE164 } from "@/lib/sms/phone";
import { sendSms, type SendSmsResult } from "@/lib/sms/send-sms";
import { createAdminClientOrNull } from "@/lib/supabase/admin";

/**
 * "Text a link after we email someone" (Settings → Notifications).
 *
 * When a church turns this on and FaithForm emails a person for that church,
 * FaithForm's own number also texts them a short note with the same link.
 * Off by default (migration 0191).
 *
 * Each follow-up claims a row in `email_text_followups` before sending, keyed
 * by a stable `dedupeKey` for the email, so a retried email never sends a
 * second text. SMS has no idempotency key: a send whose outcome is uncertain
 * is recorded as failed and never retried. Phone numbers and message bodies
 * are never stored or logged.
 */

export type EmailTextOutcome = "sent" | "off" | "no_phone" | "no_sender" | "duplicate" | "failed";

type SendFn = (sender: ChurchSmsSender, phone: string, message: string) => Promise<SendSmsResult>;

export type TextAfterEmailInput = {
  churchId: string;
  churchName: string;
  firstName?: string | null;
  phone: string | null | undefined;
  /** What the email held, read after "We just emailed you", e.g. "the plan for Sunday, Dec 14". */
  what: string;
  url: string;
  /** Stable per email, e.g. `plan-share:<shareId>:<version>`. */
  dedupeKey: string;
  client?: SupabaseClient;
  /** Tests only: the sender and send function. */
  sender?: ChurchSmsSender | null;
  send?: SendFn;
};

const SETTINGS_TABLE = "church_email_text_settings";
const FOLLOWUPS_TABLE = "email_text_followups";

function clip(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max).trimEnd() : clean;
}

/** The text itself. Kept short: about 160 characters before the link. */
export function emailFollowUpText(input: { churchName: string; firstName?: string | null; what: string; url: string }): string {
  const name = clip(input.firstName ?? "", 30);
  const church = clip(input.churchName, 50) || "your church";
  const what = clip(input.what, 70) || "something";
  return `Hi ${name || "there"}, it's ${church} via FaithForm. We just emailed you ${what}: ${input.url}`;
}

async function readEnabled(client: SupabaseClient, churchId: string): Promise<boolean> {
  const { data, error } = await client.from(SETTINGS_TABLE).select("enabled").eq("church_id", churchId).maybeSingle();
  // A database without migration 0191 simply has the option off.
  if (error) return false;
  return data?.enabled === true;
}

async function recordStatus(client: SupabaseClient, churchId: string, dedupeKey: string, status: "sent" | "failed"): Promise<void> {
  try {
    const { error } = await client
      .from(FOLLOWUPS_TABLE)
      .update({ status })
      .eq("church_id", churchId)
      .eq("dedupe_key", dedupeKey)
      .eq("status", "sending");
    if (error) console.error("[email follow-up] Could not record the text's result.", { code: error.code });
  } catch {
    console.error("[email follow-up] Could not record the text's result.");
  }
}

/**
 * Texts a person a short note after FaithForm emailed them, when their church
 * has the option on. Never throws: an email's own result must not depend on it.
 */
export async function textAfterEmail(input: TextAfterEmailInput): Promise<EmailTextOutcome> {
  try {
    const dedupeKey = input.dedupeKey.trim().slice(0, 200);
    if (!dedupeKey) return "failed";
    const client = input.client ?? createAdminClientOrNull();
    if (!client) return "failed";

    if (!(await readEnabled(client, input.churchId))) return "off";
    if (!toE164(input.phone)) return "no_phone";
    const sender = input.sender !== undefined ? input.sender : getFaithFormSmsSender();
    if (!sender) return "no_sender";

    // Claim first: a retried email finds the row and never texts twice.
    const claim = await client.from(FOLLOWUPS_TABLE).insert({ church_id: input.churchId, dedupe_key: dedupeKey, status: "sending" });
    if (claim.error) {
      if (claim.error.code === "23505") return "duplicate";
      console.error("[email follow-up] Could not claim the text.", { code: claim.error.code });
      return "failed";
    }

    const body = emailFollowUpText(input);
    let outcome: "sent" | "failed";
    try {
      const result = await (input.send ?? sendSms)(sender, input.phone as string, body);
      outcome = result.ok ? "sent" : "failed";
    } catch {
      outcome = "failed";
    }
    await recordStatus(client, input.churchId, dedupeKey, outcome);
    return outcome;
  } catch {
    console.error("[email follow-up] Text after email failed.");
    return "failed";
  }
}

export async function getEmailTextSetting(churchId: string, client?: SupabaseClient): Promise<boolean> {
  const admin = client ?? createAdminClientOrNull();
  if (!admin) return false;
  const { data, error } = await admin.from(SETTINGS_TABLE).select("enabled").eq("church_id", churchId).maybeSingle();
  if (error) throw new Error("email_text_setting_unavailable");
  return data?.enabled === true;
}

export async function setEmailTextSetting(
  churchId: string,
  enabled: boolean,
  userId: string | null,
  client?: SupabaseClient,
): Promise<void> {
  const admin = client ?? createAdminClientOrNull();
  if (!admin) throw new Error("email_text_setting_unavailable");
  const { error } = await admin
    .from(SETTINGS_TABLE)
    .upsert(
      { church_id: churchId, enabled, updated_at: new Date().toISOString(), updated_by: userId },
      { onConflict: "church_id" },
    );
  if (error) throw new Error("email_text_setting_unavailable");
}
