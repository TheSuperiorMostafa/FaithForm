import { isAlreadyRegistered } from "@/app/login/auth-messages";
import { findAuthUserByEmail } from "@/lib/auth/auth-users";
import { isBootstrapSuperAdminEmail } from "@/lib/auth/superadmin-emails";
import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/auth/temp-password";
import {
  FIRST_ADMIN_CHURCH_KEY,
  decideFirstAdminLogin,
  firstAdminChurchId,
  generateFirstAdminTempPassword,
} from "@/lib/onboarding/first-admin-password";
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
