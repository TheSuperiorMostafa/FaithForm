import { randomInt } from "node:crypto";

import { MUST_CHANGE_PASSWORD_KEY } from "@/lib/auth/temp-password";

/**
 * The church's first person gets their login in the welcome email: their
 * email address and a temporary password, replaced on first sign-in.
 *
 * Pure rules only (the password and the "create, reissue or leave alone"
 * decision), so they are tested without Supabase.
 */

/**
 * Written to `app_metadata` (service role only) on an account FaithForm made
 * for a church's first admin. It names the church whose invitation that
 * account may accept after its first password change, and it is what allows a
 * resend to issue a new temporary password, never for anyone else's account.
 */
export const FIRST_ADMIN_CHURCH_KEY = "first_admin_church_id";

// No 0/O, 1/l/I or o: the password is often read off a phone and typed by hand.
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const DIGITS = "23456789";
const ALPHABET = UPPER + LOWER + DIGITS;

/**
 * How long a first admin's invitation (and so their temporary password's way
 * into the church) lasts. Long enough to reach a setup meeting a week or two
 * out; short enough that an old welcome email stops opening the church.
 */
export const FIRST_ADMIN_INVITE_DAYS = 14;

export function firstAdminInviteExpiresAt(now = new Date()): string {
  return new Date(now.getTime() + FIRST_ADMIN_INVITE_DAYS * 86_400_000).toISOString();
}

export const FIRST_ADMIN_PASSWORD_GROUPS = 4;
export const FIRST_ADMIN_PASSWORD_GROUP_LENGTH = 4;

/**
 * 16 random characters from a 56-character alphabet (about 93 bits), from
 * the operating system's CSPRNG with no modulo bias (`crypto.randomInt`),
 * shown in groups of four: `Kp7w-Rz3m-Hq9t-Xa4n`. Always mixes upper case,
 * lower case and digits, and the hyphens, so any password policy is met.
 * Never logged and never stored by FaithForm; only Supabase Auth keeps its hash.
 */
export function generateFirstAdminTempPassword(random: (max: number) => number = randomInt): string {
  for (;;) {
    const chars = Array.from(
      { length: FIRST_ADMIN_PASSWORD_GROUPS * FIRST_ADMIN_PASSWORD_GROUP_LENGTH },
      () => ALPHABET[random(ALPHABET.length)],
    );
    const body = chars.join("");
    if (/[A-Z]/.test(body) && /[a-z]/.test(body) && /[2-9]/.test(body)) {
      const groups: string[] = [];
      for (let i = 0; i < chars.length; i += FIRST_ADMIN_PASSWORD_GROUP_LENGTH) {
        groups.push(chars.slice(i, i + FIRST_ADMIN_PASSWORD_GROUP_LENGTH).join(""));
      }
      return groups.join("-");
    }
  }
}

export type FirstAdminLoginDecision =
  /** No account for this email: make one with a temporary password. */
  | "create"
  /** FaithForm's own unclaimed account for this church: issue a new temporary password. */
  | "reissue"
  /** Someone's existing account: never touch its password. */
  | "existing";

/**
 * Whether FaithForm may set a password on the account for this email.
 *
 * Only an account FaithForm itself created for *this* church's first admin,
 * that has never replaced its temporary password and belongs to no church yet,
 * may be given a new one (a resend, or an email that never arrived). Any other
 * account is somebody's real login and keeps its password: that person signs
 * in with what they already use and accepts the invitation from the link.
 */
export function decideFirstAdminLogin(
  existing: { appMetadata: Record<string, unknown> | null; hasChurchMembership: boolean } | null,
  churchId: string,
): FirstAdminLoginDecision {
  if (!existing) return "create";
  const meta = existing.appMetadata ?? {};
  if (
    meta[FIRST_ADMIN_CHURCH_KEY] === churchId &&
    meta[MUST_CHANGE_PASSWORD_KEY] === true &&
    !existing.hasChurchMembership
  ) {
    return "reissue";
  }
  return "existing";
}

/** The church a FaithForm-made first-admin account was made for, if any. */
export function firstAdminChurchId(appMetadata: Record<string, unknown> | null | undefined): string | null {
  const value = appMetadata?.[FIRST_ADMIN_CHURCH_KEY];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * After an admin corrects a first admin's email, the account FaithForm made
 * for the old address has no way in: its invitation is gone. It is removed
 * only when nobody ever used it: made by FaithForm for this very church,
 * still on its temporary password, never signed into, and in no church.
 * Anything a person may have touched is left alone.
 */
export function canRetireFirstAdminLogin(
  existing: {
    appMetadata: Record<string, unknown> | null;
    lastSignInAt: string | null;
    hasChurchMembership: boolean;
  },
  churchId: string,
): boolean {
  const meta = existing.appMetadata ?? {};
  return (
    meta[FIRST_ADMIN_CHURCH_KEY] === churchId &&
    meta[MUST_CHANGE_PASSWORD_KEY] === true &&
    !existing.lastSignInAt &&
    !existing.hasChurchMembership
  );
}
