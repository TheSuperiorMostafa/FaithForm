/** Shared with client components: no server imports here. */
export const PLATFORM_ALERT_KINDS = [
  { id: "social_token_expiring", label: "Social connection expiring" },
  { id: "social_post_failed", label: "Post failed" },
  { id: "stripe_payout_problem", label: "Stripe payout problem" },
  { id: "sms_undelivered", label: "Texts not delivered" },
  { id: "calendar_sync_stopped", label: "Calendar sync stopped" },
  { id: "receptionist_error", label: "Receptionist error" },
  { id: "livestream_failed", label: "Live stream failed" },
] as const;

export type PlatformAlertKind = (typeof PLATFORM_ALERT_KINDS)[number]["id"];

export function platformAlertLabel(kind: string): string {
  return PLATFORM_ALERT_KINDS.find((k) => k.id === kind)?.label ?? "Alert";
}

export function isPlatformAlertKind(value: unknown): value is PlatformAlertKind {
  return PLATFORM_ALERT_KINDS.some((k) => k.id === value);
}

export type PlatformAlert = {
  id: string;
  churchId: string | null;
  churchName: string | null;
  kind: PlatformAlertKind;
  title: string;
  detail: string | null;
  href: string | null;
  status: "open" | "resolved";
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
};
