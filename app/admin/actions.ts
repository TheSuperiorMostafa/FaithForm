"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth/superadmin";
import { sendInviteEmail } from "@/lib/email/invite";
import { provisionFirstAdminLogin, retireUnusedFirstAdminLogin } from "@/lib/onboarding/first-admin-login";
import { firstAdminInviteExpiresAt } from "@/lib/onboarding/first-admin-password";
import {
  sendSupportTicketNotification,
  sendSupportTicketReply,
} from "@/lib/email/support-ticket";
import { absoluteAppPath } from "@/lib/site-url";
import { textPastorAfterEmail } from "@/lib/sms/email-follow-up";
import type {
  AdminRole,
  SupportTicketPriority,
  SupportTicketStatus,
} from "@/lib/queries/admin";
import {
  postTicketComment,
  supportStatusLabel,
} from "@/lib/support/comments";
import { recordSupportEmailStatus } from "@/lib/support/email-status";
import { createAdminClient } from "@/lib/supabase/admin";
import { deliverSupportTicketToNotion } from "@/lib/support/notion-delivery";
import { generateChurchSlug } from "@/lib/churches/slug";

function readString(formData: FormData, key: string): string {
  return formData.get(key)?.toString().trim() ?? "";
}

function isRole(value: string): value is AdminRole {
  return value === "admin" || value === "viewer";
}

function isPriority(value: string): value is SupportTicketPriority {
  return value === "low" || value === "normal" || value === "high" || value === "urgent";
}

function isStatus(value: string): value is SupportTicketStatus {
  return value === "open" || value === "in_progress" || value === "resolved";
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CreateChurchResult =
  | {
      ok: true;
      churchId: string;
      email: string | null;
      inviteDelivery:
        | "sent"
        | "unconfirmed"
        | "existing"
        | "invite_failed"
        | "not_requested";
    }
  | { ok: false; error: string };

/**
 * Stands a church up, with or without its first admin.
 *
 * A church usually arrives before its admin does: we agree to onboard them on
 * a call, build out the profile, features and website ourselves, and only find
 * out weeks later which address the pastor actually reads. Requiring an email
 * up front meant inventing one, which then owned the workspace. Leave it out
 * and the church exists for us to work in; `inviteChurchAdmin` hands it over
 * whenever the real address turns up.
 */
export async function createChurch(
  formData: FormData,
): Promise<CreateChurchResult> {
  await requireSuperAdmin();

  const name = readString(formData, "name");
  const timezone = readString(formData, "timezone") || "America/New_York";
  const adminFirstName = readString(formData, "adminFirstName");
  const adminLastName = readString(formData, "adminLastName");
  const adminEmail = readString(formData, "adminEmail").toLowerCase();
  const requestIdInput = readString(formData, "requestId");
  // Older open browser tabs may not have a key yet. Their next submit still
  // works; new tabs retain a key across retries, including concurrent ones.
  if (requestIdInput && !UUID_RE.test(requestIdInput)) {
    return { ok: false, error: "This request couldn't be verified. Refresh the page and try again." };
  }
  const requestId = requestIdInput || crypto.randomUUID();

  if (!name) {
    return { ok: false, error: "Church name is required." };
  }

  // Everything about the admin is optional together: either we know who they
  // are and invite them now, or we set the church up and invite later.
  const invitingAdmin = Boolean(adminEmail || adminFirstName || adminLastName);
  if (invitingAdmin) {
    if (!adminFirstName) {
      return { ok: false, error: "Admin first name is required." };
    }
    if (!adminLastName) {
      return { ok: false, error: "Admin last name is required." };
    }
    if (!isValidEmail(adminEmail)) {
      return { ok: false, error: "A valid admin email is required." };
    }
  }

  const admin = createAdminClient();

  const existingForRequest = await findChurchByCreateRequest(admin, requestId);
  if (existingForRequest.error) {
    return { ok: false, error: "We couldn't check this church request. Please try again." };
  }
  if (existingForRequest.id) {
    return {
      ok: true,
      churchId: existingForRequest.id,
      email: adminEmail || null,
      inviteDelivery: "existing",
    };
  }

  // The same request again — a double click, a retry after a slow response —
  // is answered with the church it already made. Two "Grace Chapel" rows with
  // an open invite each was the result, and whichever link the pastor used,
  // the other church sat in the list for good.
  // Only with an invitee: two different churches may share a name and be set
  // up minutes apart, but not with the same pastor, time zone and open invite.
  const repeat = invitingAdmin
    ? await findRecentlyCreatedChurch(admin, name, adminEmail, timezone)
    : null;
  if (repeat) {
    return { ok: true, churchId: repeat, email: adminEmail, inviteDelivery: "existing" };
  }

  const slug = generateChurchSlug(name);

  const { data: church, error: churchError } = await admin
    .from("churches")
    .insert({ name, timezone, slug, admin_create_request_id: requestId })
    .select("id, name")
    .single();

  if (churchError || !church) {
    if (churchError?.code === "23505") {
      const winner = await findChurchByCreateRequest(admin, requestId);
      if (winner.id) {
        return {
          ok: true,
          churchId: winner.id,
          email: adminEmail || null,
          inviteDelivery: "existing",
        };
      }
    }
    return { ok: false, error: churchError?.message ?? "Could not create church." };
  }

  if (!invitingAdmin) {
    revalidatePath("/admin");
    revalidatePath("/admin/churches");
    return { ok: true, churchId: church.id, email: null, inviteDelivery: "not_requested" };
  }

  const { data: invite, error: inviteError } = await admin
    .from("church_invites")
    .insert({
      church_id: church.id,
      email: adminEmail,
      admin_first_name: adminFirstName,
      admin_last_name: adminLastName,
      expires_at: firstAdminInviteExpiresAt(),
    })
    .select("token")
    .single();

  if (inviteError || !invite) {
    // Keep the workspace addressable. A concurrent retry may already have
    // returned it, and Admin can send the first invite from its Users tab.
    console.error("[admin] first invitation could not be prepared:", inviteError?.code ?? "UnknownError");
    revalidatePath("/admin");
    revalidatePath("/admin/churches");
    return { ok: true, churchId: church.id, email: adminEmail, inviteDelivery: "invite_failed" };
  }

  // The first person's login goes in their welcome email: a temporary
  // password on an account made for them, or their own existing login.
  const login = await provisionFirstAdminLogin({
    email: adminEmail,
    firstName: adminFirstName,
    lastName: adminLastName,
    churchId: church.id,
  });

  try {
    await sendInviteEmail({
      email: adminEmail,
      churchName: church.name,
      token: invite.token,
      adminFirstName,
      adminLastName,
      login,
    });
  } catch (err) {
    // Delivery may have succeeded even when the provider response failed.
    // Keep the church and valid invite so Admin can resend the same link.
    console.error("[admin] first invitation delivery was not confirmed:", err instanceof Error ? err.name : "UnknownError");
    revalidatePath("/admin");
    revalidatePath("/admin/churches");
    return { ok: true, churchId: church.id, email: adminEmail, inviteDelivery: "unconfirmed" };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/churches");
  return { ok: true, churchId: church.id, email: adminEmail, inviteDelivery: "sent" };
}

async function findChurchByCreateRequest(
  admin: ReturnType<typeof createAdminClient>,
  requestId: string,
): Promise<{ id: string | null; error: boolean }> {
  const { data, error } = await admin
    .from("churches")
    .select("id")
    .eq("admin_create_request_id", requestId)
    .maybeSingle();
  return { id: data?.id ?? null, error: Boolean(error) };
}

/** How long a second identical "Add church" counts as the same request. */
const REPEAT_WINDOW_MS = 2 * 60 * 1000;

/**
 * A church with this exact name made in the last few minutes that has no
 * staff yet and — when an admin is being invited — an open invite to the same
 * address. Anything else is a real second church and is created.
 */
async function findRecentlyCreatedChurch(
  admin: ReturnType<typeof createAdminClient>,
  name: string,
  adminEmail: string,
  timezone: string,
): Promise<string | null> {
  const since = new Date(Date.now() - REPEAT_WINDOW_MS).toISOString();
  const { data: candidates } = await admin
    .from("churches")
    .select("id, church_invites(email, accepted_at), church_users(id)")
    .eq("name", name)
    .eq("timezone", timezone)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);

  for (const row of (candidates ?? []) as {
    id: string;
    church_invites: { email: string; accepted_at: string | null }[] | null;
    church_users: { id: string }[] | null;
  }[]) {
    if ((row.church_users ?? []).length > 0) continue;
    if ((row.church_invites ?? []).some((i) => i.email === adminEmail && !i.accepted_at)) {
      return row.id;
    }
  }
  return null;
}

export type InviteChurchAdminResult =
  | { ok: true; email: string; delivery: "sent" | "unconfirmed" | "old_links_active" }
  | { ok: false; error: string };

/**
 * Sends the first admin their invite, for a church that has been waiting
 * without one.
 *
 * A corrected address replaces older invites only after its email has been
 * delivered. A failed send must not revoke the church's working link.
 */
export async function inviteChurchAdmin(
  formData: FormData,
): Promise<InviteChurchAdminResult> {
  await requireSuperAdmin();

  const churchId = readString(formData, "churchId");
  const adminFirstName = readString(formData, "adminFirstName");
  const adminLastName = readString(formData, "adminLastName");
  const adminEmail = readString(formData, "adminEmail").toLowerCase();

  if (!churchId) {
    return { ok: false, error: "Church is required." };
  }
  if (!adminFirstName) {
    return { ok: false, error: "Admin first name is required." };
  }
  if (!adminLastName) {
    return { ok: false, error: "Admin last name is required." };
  }
  if (!isValidEmail(adminEmail)) {
    return { ok: false, error: "A valid admin email is required." };
  }

  const admin = createAdminClient();
  const { data: church } = await admin
    .from("churches")
    .select("id, name, onboarding_completed_at")
    .eq("id", churchId)
    .maybeSingle();

  if (!church) {
    return { ok: false, error: "Church not found." };
  }
  if (church.onboarding_completed_at) {
    return {
      ok: false,
      error:
        "This church has already been set up. Add more people from its own Settings › Team.",
    };
  }

  const { data: invite, error: inviteError } = await admin
    .from("church_invites")
    .insert({
      church_id: churchId,
      email: adminEmail,
      admin_first_name: adminFirstName,
      admin_last_name: adminLastName,
      expires_at: firstAdminInviteExpiresAt(),
    })
    .select("id, token")
    .single();

  if (inviteError || !invite) {
    return {
      ok: false,
      error: inviteError?.message ?? "Could not create invite.",
    };
  }

  const login = await provisionFirstAdminLogin({
    email: adminEmail,
    firstName: adminFirstName,
    lastName: adminLastName,
    churchId,
  });

  try {
    await sendInviteEmail({
      email: adminEmail,
      churchName: church.name as string,
      token: invite.token,
      adminFirstName,
      adminLastName,
      login,
    });
  } catch (err) {
    // A provider can deliver the message but fail to confirm it. Keep both
    // links until a resend confirms delivery, rather than breaking either.
    console.error("[admin] replacement invitation delivery was not confirmed:", err instanceof Error ? err.name : "UnknownError");
    revalidatePath("/admin/churches");
    revalidatePath(`/admin/churches/${churchId}`);
    return { ok: true, email: adminEmail, delivery: "unconfirmed" };
  }

  // Addresses being replaced (a corrected typo), read before their links go.
  const { data: replaced } = await admin
    .from("church_invites")
    .select("email")
    .eq("church_id", churchId)
    .is("accepted_at", null)
    .neq("id", invite.id);
  const { error: oldInviteError } = await admin
    .from("church_invites")
    .delete()
    .eq("church_id", churchId)
    .is("accepted_at", null)
    .neq("id", invite.id);
  if (oldInviteError) {
    console.error("[admin] old church invitations could not be disabled:", oldInviteError.message);
    revalidatePath("/admin/churches");
    revalidatePath(`/admin/churches/${churchId}`);
    return { ok: true, email: adminEmail, delivery: "old_links_active" };
  }

  const oldEmails = new Set(
    (replaced ?? [])
      .map((row) => String(row.email ?? "").trim().toLowerCase())
      .filter((email) => email && email !== adminEmail),
  );
  for (const email of oldEmails) {
    await retireUnusedFirstAdminLogin({ email, churchId });
  }

  revalidatePath("/admin");
  revalidatePath("/admin/churches");
  revalidatePath(`/admin/churches/${churchId}`);
  return { ok: true, email: adminEmail, delivery: "sent" };
}

export async function updateChurchUserRole(formData: FormData) {
  await requireSuperAdmin();

  const churchUserId = readString(formData, "churchUserId");
  const churchId = readString(formData, "churchId");
  const role = readString(formData, "role");

  if (!churchUserId || !churchId || !isRole(role)) {
    throw new Error("Invalid role update.");
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("church_users")
    .update({ role })
    .eq("id", churchUserId)
    .eq("church_id", churchId);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`/admin/churches/${churchId}`);
  revalidatePath("/admin/users");
}

export async function updateChurchPlatformReporting(formData: FormData) {
  await requireSuperAdmin();

  const churchId = readString(formData, "churchId");
  const excluded = readString(formData, "excluded");
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(churchId) ||
    !["true", "false"].includes(excluded)
  ) {
    throw new Error("Invalid platform reporting update.");
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("churches")
    .update({ exclude_from_platform_metrics: excluded === "true" })
    .eq("id", churchId)
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Church not found.");
  }

  revalidatePath("/admin");
  revalidatePath("/admin/analytics");
  revalidatePath("/admin/churches");
  revalidatePath(`/admin/churches/${churchId}`);
}

export async function createSupportTicket(formData: FormData) {
  const user = await requireSuperAdmin();

  const churchId = readString(formData, "churchId") || null;
  const subject = readString(formData, "subject");
  const body = readString(formData, "body") || null;
  const priority = readString(formData, "priority") || "normal";

  if (!subject || !isPriority(priority)) {
    throw new Error("Subject and priority are required.");
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("support_tickets")
    .insert({
      church_id: churchId,
      submitted_by: user.id,
      subject,
      body,
      priority,
      status: "open",
    })
    .select("id, church_id")
    .single();

  if (error) {
    throw new Error(error.message);
  }

  // A ticket raised here is still a ticket: the team is several people, and the
  // one who logs a call is rarely the one who works it. Same doorbell as the
  // church-side path, and just as silent when it fails — the ticket is saved.
  let notificationConfirmed = false;
  try {
    let churchName = "FaithForm";
    if (data.church_id) {
      const { data: churchRow } = await admin
        .from("churches")
        .select("name")
        .eq("id", data.church_id as string)
        .maybeSingle();
      churchName = (churchRow?.name as string | undefined) ?? "A church";
    }

    const notification = await sendSupportTicketNotification({
      churchName,
      subject,
      body,
      submittedByEmail: user.email ?? null,
      priority,
      reviewUrl: absoluteAppPath(`/admin/support/${data.id}`),
    });
    notificationConfirmed = notification.emailed;
  } catch (notifyError) {
    console.error("createSupportTicket notify:", notifyError);
  }
  await recordSupportEmailStatus(admin, "support_tickets", data.id as string, notificationConfirmed);

  after(async () => {
    await deliverSupportTicketToNotion(data.id as string, admin);
  });

  revalidatePath("/admin");
  revalidatePath("/admin/support");
  if (data.church_id) {
    revalidatePath(`/admin/churches/${data.church_id}`);
  }

  redirect(`/admin/support/${data.id}`);
}

export async function updateSupportTicket(formData: FormData) {
  await requireSuperAdmin();

  const ticketId = readString(formData, "ticketId");
  const status = readString(formData, "status");
  const adminNotes = readString(formData, "adminNotes") || null;

  if (!ticketId || !isStatus(status)) {
    throw new Error("Invalid support ticket update.");
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("support_tickets")
    .update({
      status,
      admin_notes: adminNotes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .select("church_id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath("/admin");
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
  if (data?.church_id) {
    revalidatePath(`/admin/churches/${data.church_id}`);
  }
}

/** Record an attended follow-up without representing it as email delivery. */
export async function markSupportEmailReviewed(formData: FormData) {
  const user = await requireSuperAdmin();
  const ticketId = readString(formData, "ticketId");
  const commentId = readString(formData, "commentId");
  const kind = readString(formData, "kind");
  if (!UUID_RE.test(ticketId) || (kind !== "ticket" && kind !== "comment") ||
      (kind === "comment" && !UUID_RE.test(commentId))) {
    throw new Error("Invalid support email review.");
  }

  const admin = createAdminClient();
  const table = kind === "ticket" ? "support_tickets" : "support_ticket_comments";
  let query = admin.from(table)
    .update({
      notification_email_status: "reviewed",
      notification_email_reviewed_at: new Date().toISOString(),
      notification_email_reviewed_by: user.id,
    })
    .eq("id", kind === "ticket" ? ticketId : commentId)
    .in("notification_email_status", ["pending", "unconfirmed"]);
  if (kind === "comment") query = query.eq("ticket_id", ticketId);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("This alert was already handled or could not be found. Refresh the ticket.");

  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
}

/**
 * Our reply on a church's ticket.
 *
 * This is the only channel the church sees. `admin_notes` above stays private
 * — it was written on the understanding that nobody outside the control center
 * would read it, and quietly publishing years of it is not a thing to do by
 * accident. Anything meant for the church is posted here, where it lands on
 * their dashboard. Email delivery is attempted separately and tracked.
 */
export async function postSupportTicketReply(formData: FormData) {
  const user = await requireSuperAdmin();

  const ticketId = readString(formData, "ticketId");
  const body = readString(formData, "body");

  if (!ticketId) {
    throw new Error("Invalid support ticket reply.");
  }

  const admin = createAdminClient();
  const { data: ticket, error: ticketError } = await admin
    .from("support_tickets")
    .select("id, church_id, submitted_by, subject, status")
    .eq("id", ticketId)
    .maybeSingle();

  if (ticketError) throw new Error(ticketError.message);
  if (!ticket) throw new Error("That ticket could not be found.");

  const posted = await postTicketComment(admin, {
    ticketId: ticket.id as string,
    churchId: (ticket.church_id as string | null) ?? null,
    authorRole: "platform",
    authorUserId: user.id,
    authorName: "FaithForm Support",
    body,
  });

  if (posted.error || !posted.id) throw new Error(posted.error ?? "Support reply was not confirmed.");

  await admin
    .from("support_tickets")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", ticket.id);

  // The reply is stored and already on their dashboard. Mail failing after
  // this point must not throw away the post.
  let notificationConfirmed = false;
  try {
    const submittedBy = ticket.submitted_by as string | null;
    // Platform-created tickets record the platform administrator as submitter.
    // Do not email that administrator while presenting the result as a church
    // alert. Only a submitter who belongs to this church is a safe recipient.
    if (submittedBy && ticket.church_id) {
      const { data: churchSubmitter, error: membershipError } = await admin
        .from("church_users")
        .select("id")
        .eq("church_id", ticket.church_id as string)
        .eq("user_id", submittedBy)
        .maybeSingle();
      if (membershipError) throw membershipError;
      if (!churchSubmitter) throw new Error("No verified church recipient for support reply email");
      const { data } = await admin.auth.admin.getUserById(submittedBy);
      const to = data.user?.email;
      if (to) {
        notificationConfirmed = await sendSupportTicketReply({
          to,
          subject: ticket.subject as string,
          message: body.trim(),
          statusLabel: supportStatusLabel(ticket.status as string),
        });
        if (notificationConfirmed) {
          // The pastor's text after our email, when their church has it on.
          await textPastorAfterEmail({
            client: admin,
            churchId: ticket.church_id as string,
            userId: submittedBy,
            what: "our reply to your support request",
            url: absoluteAppPath("/dashboard/support"),
            dedupeKey: `support-reply:${posted.id}`,
          });
        }
      }
    }
  } catch (notifyError) {
    console.error("postSupportTicketReply notify:", notifyError);
  }
  await recordSupportEmailStatus(admin, "support_ticket_comments", posted.id, notificationConfirmed);

  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${ticketId}`);
  revalidatePath("/dashboard/support");
  if (ticket.church_id) {
    revalidatePath(`/admin/churches/${ticket.church_id as string}`);
  }
}
