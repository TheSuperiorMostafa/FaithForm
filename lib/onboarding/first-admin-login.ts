import { isAlreadyRegistered } from "@/app/login/auth-messages";
import { findAuthUserByEmail } from "@/lib/auth/auth-users";
import { sendInviteEmail } from "@/lib/email/invite";
import { isBootstrapSuperAdminEmail } from "@/lib/auth/superadmin-emails";
import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/auth/temp-password";
import {
  FIRST_ADMIN_CHURCH_KEY,
  canRetireFirstAdminLogin,
  decideFirstAdminLogin,
  firstAdminChurchId,
  firstAdminInviteExpiresAt,
  generateFirstAdminTempPassword,
} from "@/lib/onboarding/first-admin-password";
import { inviteNeedsRefresh } from "@/lib/onboarding/validate-invite";
import { createAdminClient, createAdminClientOrNull } from "@/lib/supabase/admin";

/**
 * How a church's first person signs in for the first time, as told in their
 * welcome email:
 *
 * - `temporary_password`: FaithForm made (or re-keyed) their account. The
 *   email carries the address and a temporary password; signing in sends them
 *   to /set-password, and saving their own password there accepts the church
 *   invitation (see `finishFirstAdminSignIn`).
 * - `existing_account`: the address already has a FaithForm login (a member of
 *   the app, say). Its password is theirs and is never changed; they use the
 *   invitation link and sign in with the password they already have.
 * - `link_only`: making the account did not work. The email falls back to the
 *   invitation link, where they choose a password themselves (the old flow).
 */
export type FirstAdminLogin =
  | { kind: "temporary_password"; tempPassword: string }
  | { kind: "existing_account" }
  | { kind: "link_only" };

type Admin = ReturnType<typeof createAdminClient>;

async function hasChurchMembership(admin: Admin, userId: string): Promise<boolean | null> {
  const { data, error } = await admin.from("church_users").select("id").eq("user_id", userId).limit(1);
  if (error) return null;
  return (data ?? []).length > 0;
}

/**
 * Called by the platform-admin actions that send a first invitation (create a
 * church, invite its admin, resend). The temporary password is returned to the
 * caller only to be put in the email; it is never logged or stored by us.
 */
export async function provisionFirstAdminLogin(params: {
  email: string;
  firstName: string;
  lastName: string;
  churchId: string;
}): Promise<FirstAdminLogin> {
  const email = params.email.trim().toLowerCase();
  // A platform administrator's login is never made or re-keyed from here.
  if (isBootstrapSuperAdminEmail(email)) return { kind: "existing_account" };

  const admin = createAdminClientOrNull();
  if (!admin) return { kind: "link_only" };

  let existing: Awaited<ReturnType<typeof findAuthUserByEmail>>;
  try {
    existing = await findAuthUserByEmail(email);
  } catch (error) {
    console.error("[first-admin] account lookup failed:", error instanceof Error ? error.name : "UnknownError");
    return { kind: "link_only" };
  }

  let membership = false;
  if (existing) {
    const linked = await hasChurchMembership(admin, existing.id);
    if (linked === null) return { kind: "existing_account" };
    membership = linked;
  }

  const decision = decideFirstAdminLogin(
    existing ? { appMetadata: existing.appMetadata, hasChurchMembership: membership } : null,
    params.churchId,
  );

  if (decision === "existing") return { kind: "existing_account" };

  const tempPassword = generateFirstAdminTempPassword();

  if (decision === "reissue" && existing) {
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password: tempPassword,
      app_metadata: {
        ...(existing.appMetadata ?? {}),
        [FIRST_ADMIN_CHURCH_KEY]: params.churchId,
        [MUST_CHANGE_PASSWORD_KEY]: true,
      },
    });
    if (error) {
      console.error("[first-admin] account re-key failed:", error.name);
      return { kind: "link_only" };
    }
    return { kind: "temporary_password", tempPassword };
  }

  const { error } = await admin.auth.admin.createUser({
    email,
    password: tempPassword,
    // The password only ever travels to this mailbox, so signing in with it
    // proves the address the same way the invitation link does.
    email_confirm: true,
    user_metadata: {
      first_name: params.firstName,
      last_name: params.lastName,
      [MUST_CHANGE_PASSWORD_KEY]: true,
    },
    app_metadata: {
      [FIRST_ADMIN_CHURCH_KEY]: params.churchId,
      [MUST_CHANGE_PASSWORD_KEY]: true,
    },
  });
  if (error) {
    // Made between our lookup and now (a double submit): somebody's account.
    if (isAlreadyRegistered(error)) return { kind: "existing_account" };
    console.error("[first-admin] account creation failed:", error.name);
    return { kind: "link_only" };
  }
  return { kind: "temporary_password", tempPassword };
}

/**
 * Removes the unused account FaithForm made for an address that is no longer
 * the church's first admin (an email typo the admin has since corrected).
 * Best-effort: a failure leaves an account nobody can use to join the church.
 */
export async function retireUnusedFirstAdminLogin(params: { email: string; churchId: string }): Promise<boolean> {
  const email = params.email.trim().toLowerCase();
  if (!email || isBootstrapSuperAdminEmail(email)) return false;
  const admin = createAdminClientOrNull();
  if (!admin) return false;
  try {
    const existing = await findAuthUserByEmail(email);
    if (!existing) return false;
    const membership = await hasChurchMembership(admin, existing.id);
    if (membership !== false) return false;
    if (
      !canRetireFirstAdminLogin(
        { appMetadata: existing.appMetadata, lastSignInAt: existing.lastSignInAt, hasChurchMembership: false },
        params.churchId,
      )
    ) {
      return false;
    }
    const { error } = await admin.auth.admin.deleteUser(existing.id);
    if (error) {
      console.error("[first-admin] unused account removal failed:", error.name);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[first-admin] unused account check failed:", error instanceof Error ? error.name : "UnknownError");
    return false;
  }
}

export type FinishFirstAdminResult = "completed" | "not_applicable" | "expired" | "already_done" | "failed";

/**
 * Accepts the church invitation for a first admin who signed in with the
 * temporary password from their welcome email and has just chosen their own.
 *
 * Runs only for an account FaithForm made for a church's first admin (the
 * service-role-only `first_admin_church_id` mark), and only for that church's
 * open invitation addressed to this account's email. The same transactional
 * database function as the invitation link does the work, so membership,
 * church completion and invitation acceptance commit together.
 */
export async function finishFirstAdminSignIn(user: {
  id: string;
  email: string | null | undefined;
  appMetadata: Record<string, unknown> | null | undefined;
}): Promise<FinishFirstAdminResult> {
  const churchId = firstAdminChurchId(user.appMetadata);
  const email = user.email?.trim().toLowerCase();
  if (!churchId || !email) return "not_applicable";

  const admin = createAdminClientOrNull();
  if (!admin) return "failed";

  const { data: invites, error } = await admin
    .from("church_invites")
    .select("token, email")
    .eq("church_id", churchId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return "failed";

  const invite = (invites ?? []).find((row) => (row.email as string).trim().toLowerCase() === email);
  if (!invite) return "not_applicable";

  const { data: outcome, error: rpcError } = await admin.rpc("complete_church_onboarding", {
    p_token: invite.token as string,
    p_user_id: user.id,
    p_user_email: email,
  });
  if (rpcError) return "failed";
  if (outcome === "completed") return "completed";
  if (outcome === "expired") return "expired";
  if (outcome === "already_accepted" || outcome === "already_complete") return "already_done";
  return "failed";
}

export type RenewFirstAdminInviteResult =
  | { kind: "sent"; email: string }
  | { kind: "already_sent"; email: string }
  | { kind: "unavailable" };

/**
 * A first admin whose invitation ran out before they signed in: email them a
 * fresh link instead of asking them to phone FaithForm.
 *
 * The new link goes only to the address the church's invitation was for, and
 * this never accepts the invitation itself. So someone holding an old welcome
 * email (forwarded, say) gets nowhere: the fresh link lands in the real
 * owner's inbox. Nothing is renewed when FaithForm has since replaced the
 * address, when the church is already set up, or for any account FaithForm
 * did not make for this church. One open link at a time: while a renewed link
 * is still valid, asking again sends nothing.
 */
export async function renewExpiredFirstAdminInvite(user: {
  email: string | null | undefined;
  appMetadata: Record<string, unknown> | null | undefined;
}): Promise<RenewFirstAdminInviteResult> {
  const churchId = firstAdminChurchId(user.appMetadata);
  const email = user.email?.trim().toLowerCase();
  if (!churchId || !email) return { kind: "unavailable" };
  const admin = createAdminClientOrNull();
  if (!admin) return { kind: "unavailable" };

  const { data: church } = await admin
    .from("churches")
    .select("id, name, onboarding_completed_at")
    .eq("id", churchId)
    .maybeSingle();
  if (!church || church.onboarding_completed_at) return { kind: "unavailable" };

  const { data: invites, error } = await admin
    .from("church_invites")
    .select("id, email, expires_at, admin_first_name, admin_last_name")
    .eq("church_id", churchId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return { kind: "unavailable" };
  const mine = (invites ?? []).filter((row) => String(row.email ?? "").trim().toLowerCase() === email);
  if (mine.length === 0) return { kind: "unavailable" };
  if (mine.some((row) => !inviteNeedsRefresh(String(row.expires_at)))) return { kind: "already_sent", email };

  const latest = mine[0];
  const { data: fresh, error: insertError } = await admin
    .from("church_invites")
    .insert({
      church_id: churchId,
      email,
      admin_first_name: latest.admin_first_name,
      admin_last_name: latest.admin_last_name,
      expires_at: firstAdminInviteExpiresAt(),
    })
    .select("id, token")
    .single();
  if (insertError || !fresh) return { kind: "unavailable" };

  await admin
    .from("church_invites")
    .delete()
    .in("id", mine.map((row) => row.id as string));

  try {
    await sendInviteEmail({
      email,
      churchName: church.name as string,
      token: fresh.token as string,
      adminFirstName: (latest.admin_first_name as string | null) ?? undefined,
      adminLastName: (latest.admin_last_name as string | null) ?? undefined,
      // Their password is their own by now; the link is the way in.
      login: { kind: "existing_account" },
    });
  } catch (sendError) {
    console.error("[first-admin] renewed invitation delivery failed:", sendError instanceof Error ? sendError.name : "UnknownError");
    return { kind: "unavailable" };
  }
  return { kind: "sent", email };
}
