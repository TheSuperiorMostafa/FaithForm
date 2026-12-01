"use server";

import {
  MUST_CHANGE_PASSWORD_KEY,
  validateNewPassword,
} from "@/lib/auth/temp-password";
import { finishFirstAdminSignIn, renewExpiredFirstAdminInvite } from "@/lib/onboarding/first-admin-login";
import { createAdminClientOrNull } from "@/lib/supabase/admin";
import { SUPPORT_PHONE_DISPLAY } from "@/lib/support/contact";
import { createClient } from "@/lib/supabase/server";

export type SetPasswordState = {
  ok: boolean;
  error?: string;
  /** Where to go next; the dashboard when absent. */
  redirectTo?: string;
  /** Saved, but something needs saying before moving on (shown instead of redirecting). */
  notice?: string;
};

export async function setOwnPassword(
  _prev: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const password = formData.get("password")?.toString() ?? "";
  const confirmation = formData.get("confirm_password")?.toString() ?? "";

  const invalid = validateNewPassword(password, confirmation);
  if (invalid) return { ok: false, error: invalid };

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { ok: false, error: "Your session expired. Sign in again." };

  const { error } = await supabase.auth.updateUser({ password });

  if (error) {
    // Supabase phrases reuse rejection as an "AuthApiError" the invitee cannot
    // act on; say the actual thing instead.
    if (/different from the old password/i.test(error.message)) {
      return {
        ok: false,
        error: "Choose a password you haven't used here before.",
      };
    }
    console.error("setOwnPassword:", error.message);
    return { ok: false, error: "We couldn't save that password. Please try again." };
  }

  // A church's first person, changing the temporary password from their
  // welcome email: now that the password is their own, accept their church's
  // invitation and start them on Church Setup. Only on that first change:
  // after it, joining needs the link from their inbox, so an old welcome email
  // in the wrong hands cannot be used to finish joining later.
  const wasTemporary = user.app_metadata?.[MUST_CHANGE_PASSWORD_KEY] === true;
  const firstAdmin = wasTemporary
    ? await finishFirstAdminSignIn({ id: user.id, email: user.email, appMetadata: user.app_metadata })
    : "not_applicable";

  // Clearing the flag needs the service role — a user cannot edit their own
  // app-controlled metadata. Without the key the password change still stands;
  // they would simply be asked again, which is the safe way to fail. A
  // first-admin join that failed for a passing reason keeps the flag too, so
  // signing in again retries it.
  const admin = createAdminClientOrNull();
  if (admin && firstAdmin !== "failed") {
    const { error: metadataError } = await admin.auth.admin.updateUserById(
      user.id,
      {
        app_metadata: {
          ...(user.app_metadata ?? {}),
          [MUST_CHANGE_PASSWORD_KEY]: false,
        },
        user_metadata: {
          ...(user.user_metadata ?? {}),
          [MUST_CHANGE_PASSWORD_KEY]: false,
        },
      },
    );
    if (metadataError) {
      console.error("setOwnPassword metadata:", metadataError.message);
    } else {
      // The flag is read from the signed session token, which still carries
      // the old value until it is reissued; without this the next page sent
      // them straight back here.
      await supabase.auth.refreshSession();
    }
  }

  if (firstAdmin === "completed" || firstAdmin === "already_done") {
    return { ok: true, redirectTo: "/dashboard/church-setup" };
  }
  if (firstAdmin === "expired") {
    // No phone call needed: a fresh link goes to the invited address.
    const renewed = await renewExpiredFirstAdminInvite({ email: user.email, appMetadata: user.app_metadata });
    return {
      ok: true,
      notice:
        renewed.kind === "unavailable"
          ? `Your password is saved, but the invitation for your church has expired. Call or text FaithForm at ${SUPPORT_PHONE_DISPLAY} and we'll send a new one right away.`
          : `Your password is saved. Your church's invitation had expired, so we've emailed a fresh link to ${renewed.email}. Open it and sign in with the password you just chose to finish.`,
    };
  }
  if (firstAdmin === "failed") {
    return {
      ok: true,
      notice: `Your password is saved, but we couldn't finish connecting you to your church. Sign out and sign in again in a minute to try again, or call or text FaithForm at ${SUPPORT_PHONE_DISPLAY}.`,
    };
  }

  return { ok: true };
}
