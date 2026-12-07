import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { ensureVisitorAccount } from "@/lib/faithform/account";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { WatchMember } from "@/lib/watch/types";
import { safeWatchReturnPath } from "@/lib/watch/urls";

/**
 * Watch page sign-in. One FaithForm identity: the same Supabase accounts the
 * app and the church's other pages use, so there is never a separate watch
 * account. A sign-in here is a member sign-in, not a staff one: it never
 * opens the dashboard, and the staff callback is not involved.
 */

export async function getWatchMember(): Promise<WatchMember | null> {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const user = data.user;
  const admin = createAdminClient();
  const { data: account } = await admin
    .from("visitor_accounts")
    .select("display_name")
    .eq("user_id", user.id)
    .maybeSingle();
  const metaName =
    typeof user.user_metadata?.full_name === "string"
      ? (user.user_metadata.full_name as string)
      : typeof user.user_metadata?.name === "string"
        ? (user.user_metadata.name as string)
        : null;
  return {
    userId: user.id,
    email: user.email ?? null,
    displayName: (account?.display_name as string | null) ?? metaName ?? null,
  };
}

export { safeWatchReturnPath } from "@/lib/watch/urls";

export function watchCallbackUrl(origin: string, next: string): string {
  return `${origin}/api/watch/auth/callback?next=${encodeURIComponent(safeWatchReturnPath(next))}`;
}

/** Google and Apple are offered only once they are switched on for the project. */
export function enabledOAuthProviders(): ("google" | "apple")[] {
  const raw = process.env.NEXT_PUBLIC_WATCH_OAUTH_PROVIDERS ?? "";
  return raw
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is "google" | "apple" => value === "google" || value === "apple");
}

/** Makes sure a member who signed in on the web has their FaithForm account. */
export async function finishMemberSignIn(userId: string): Promise<void> {
  try {
    await ensureVisitorAccount(userId);
  } catch {
    // The session is valid either way; the account is created again on the
    // next request that needs it.
    console.warn("[watch] could not prepare the member account after sign-in");
  }
}

// ---------------------------------------------------------------------------
// App to web view hand-off
// ---------------------------------------------------------------------------

/** Long enough for a web view to load; short enough that a leaked link is dead. */
export const APP_SESSION_CODE_TTL_MS = 2 * 60_000;

function hashCode(code: string): string {
  return createHash("sha256").update(code, "utf8").digest("hex");
}

/**
 * Issues a one-time code for a signed-in app member. The app opens
 * `/api/watch/app-session?code=…`, which trades it for a web session cookie.
 * Only the hash is stored; the code itself exists in this response and the
 * web view's first request, never in a token-bearing URL.
 */
export async function createAppSessionCode(input: {
  userId: string;
  churchId: string;
}): Promise<{ code: string; expiresAt: string }> {
  const code = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + APP_SESSION_CODE_TTL_MS).toISOString();
  const { error } = await createAdminClient().from("watch_session_codes").insert({
    code_hash: hashCode(code),
    user_id: input.userId,
    church_id: input.churchId,
    expires_at: expiresAt,
  });
  if (error) throw new Error("session_code_failed");
  return { code, expiresAt };
}

/**
 * Trades a code for a web session in the current request's cookies. Returns
 * the church the code was issued for, or null when the code is unknown, used
 * or expired.
 */
export async function redeemAppSessionCode(code: string): Promise<{ churchId: string } | null> {
  if (!/^[\w-]{20,100}$/.test(code)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("consume_watch_session_code", {
    p_code_hash: hashCode(code),
  });
  const row = (data as { user_id: string; church_id: string }[] | null)?.[0];
  if (error || !row) return null;

  const { data: userData } = await admin.auth.admin.getUserById(row.user_id);
  const email = userData.user?.email;
  if (!email) return null;

  // A magic link minted and verified on the server, never emailed: the
  // standard way to start a cookie session for a user we have already
  // authenticated by other means (the app's bearer token).
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) return null;

  const supabase = createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: tokenHash,
  });
  if (verifyError) return null;

  await finishMemberSignIn(row.user_id);
  return { churchId: row.church_id };
}
