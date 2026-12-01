"use server";

import { revalidatePath } from "next/cache";

import { submitSupportTicket } from "@/app/dashboard/support/actions";
import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import {
  churchSetupItem,
  isSelfServeKey,
  setupHelpTicket,
} from "@/lib/onboarding/church-setup-checklist";
import { isFirstChurchAdminForAuth } from "@/lib/onboarding/church-setup-data";
import { createAdminClient } from "@/lib/supabase/admin";

export type RequestSetupHelpResult =
  | { ok: true; message: string; warning?: string }
  | { ok: false; error: string };

/**
 * "Do it for me" on a Church Setup row.
 *
 * Remembers the choice (so the row says "Help requested" from now on) and
 * tells FaithForm through the ordinary support ticket, the same path as the
 * Help page. Only the church's first admin can ask from here; the item key is
 * re-checked against the fixed list rather than trusted from the browser.
 */
export async function requestSetupHelp(itemKey: string): Promise<RequestSetupHelpResult> {
  if (!isSelfServeKey(itemKey)) {
    return { ok: false, error: "That setup step isn't one we can take on from here." };
  }

  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "Sign in again to ask for help." };
  if (!(await isFirstChurchAdminForAuth(auth))) {
    return { ok: false, error: "Only the person setting up your church can ask for setup help here. Use Help to send us a message." };
  }

  const item = churchSetupItem(itemKey);
  const admin = createAdminClient();

  // The unique (church, item) row is what stops a double click from sending
  // two tickets: only the request that inserts it goes on to notify us.
  const { data: inserted, error: insertError } = await admin
    .from("church_setup_help_requests")
    .upsert(
      { church_id: auth.churchId, item_key: itemKey, requested_by: auth.userId },
      { onConflict: "church_id,item_key", ignoreDuplicates: true },
    )
    .select("id");

  if (insertError) {
    return { ok: false, error: toUserError(insertError, "We couldn't save your request for help.") };
  }

  if (!inserted || inserted.length === 0) {
    return { ok: true, message: `We already have your request for ${item.title.toLowerCase()}.` };
  }

  const ticket = setupHelpTicket(itemKey, auth.churchName);
  const sent = await submitSupportTicket({
    subject: ticket.subject,
    body: ticket.body,
    fromPath: "/dashboard/church-setup",
  });

  if (sent.error) {
    // Without a ticket nobody at FaithForm knows; undo the marker so the row
    // offers "Do it for me" again instead of claiming help is on its way.
    await admin
      .from("church_setup_help_requests")
      .delete()
      .eq("church_id", auth.churchId)
      .eq("item_key", itemKey);
    return { ok: false, error: sent.error };
  }

  revalidatePath("/dashboard", "layout");

  return {
    ok: true,
    message: `Thanks! We'll take care of ${item.title.toLowerCase()} and contact you to plan it.`,
    warning: sent.warning,
  };
}
