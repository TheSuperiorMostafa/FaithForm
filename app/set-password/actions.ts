"use server";

import {
  MUST_CHANGE_PASSWORD_KEY,
  validateNewPassword,
} from "@/lib/auth/temp-password";
import { finishFirstAdminSignIn } from "@/lib/onboarding/first-admin-login";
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

  // Clearing the flag needs the service role — a user cannot edit their own
  // app-controlled metadata. Without the key the password change still stands;
  // they would simply be asked again, which is the safe way to fail.
  const admin = createAdminClientOrNull();
  if (admin) {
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

  // A church's first person, signing in with the temporary password from
  // their welcome email: now that the password is their own, accept their
  // church's invitation and start them on Church Setup.
  const firstAdmin = await finishFirstAdminSignIn({
    id: user.id,
    email: user.email,
    appMetadata: user.app_metadata,
  });
  if (firstAdmin === "completed" || firstAdmin === "already_done") {
    return { ok: true, redirectTo: "/dashboard/church-setup" };
  }
  if (firstAdmin === "expired" || firstAdmin === "failed") {
    return {
      ok: true,
      notice:
        firstAdmin === "expired"
          ? `Your password is saved, but the invitation for your church has expired. Call or text FaithForm at ${SUPPORT_PHONE_DISPLAY} and we'll send a new one right away.`
          : `Your password is saved, but we couldn't finish connecting you to your church. Please try signing in again in a minute, or call or text FaithForm at ${SUPPORT_PHONE_DISPLAY}.`,
    };
  }

  return { ok: true };
}
