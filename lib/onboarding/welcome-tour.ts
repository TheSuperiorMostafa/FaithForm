import { CHURCH_SETUP_LAUNCH } from "@/lib/onboarding/church-setup-checklist";

/**
 * The welcome walkthrough a new teammate is offered the first time they sign
 * in. Offered once: starting it or choosing "Not now" both record it in the
 * person's own account (`user_metadata`), so it never comes back on another
 * device. The tours themselves stay in Help for good.
 */
export const WELCOME_TOUR_SEEN_KEY = "welcome_tour_seen_at";

/** Offered during someone's first month on the team. */
export const WELCOME_TOUR_WINDOW_DAYS = 30;

export function shouldOfferWelcomeTour(input: {
  /** When they joined the church's team. */
  joinedAt: string | null | undefined;
  userMetadata: Record<string, unknown> | null | undefined;
  impersonating: boolean;
  /** A new church's first admin has Church Setup instead. */
  isFirstAdmin: boolean;
  now?: Date;
}): boolean {
  if (input.impersonating || input.isFirstAdmin) return false;
  if (input.userMetadata?.[WELCOME_TOUR_SEEN_KEY]) return false;
  const joined = input.joinedAt ? Date.parse(input.joinedAt) : NaN;
  // People on the team before tours existed already know their way around.
  if (!Number.isFinite(joined) || joined < Date.parse(CHURCH_SETUP_LAUNCH)) return false;
  const now = (input.now ?? new Date()).getTime();
  return now - joined <= WELCOME_TOUR_WINDOW_DAYS * 86_400_000;
}
