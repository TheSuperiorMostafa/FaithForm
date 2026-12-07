import type { SupabaseClient } from "@supabase/supabase-js";

import type { EmailBlock } from "@/lib/email/layout";
import { sendInternalSupportEmail } from "@/lib/operations/support-email";
import { absoluteAppPath } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";

type OpenTicketRow = {
  id: string;
  subject: string | null;
  status: string | null;
  priority: string | null;
  created_at: string | null;
  churches: { name: string | null } | { name: string | null }[] | null;
};

export type SupportDigestResult =
  | { sent: false; reason: "none_open"; openTickets: 0 }
  | { sent: boolean; reason: "sent" | "send_failed"; openTickets: number };

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const MAX_LISTED = 25;

function daysOpen(createdAt: string | null, now: Date): string {
  if (!createdAt) return "";
  const days = Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000);
  return days <= 0 ? "opened today" : days === 1 ? "open 1 day" : `open ${days} days`;
}

/**
 * Once a day: if any support requests are still open or in progress, email
 * the support inbox a list of them. Nothing is sent on a day with none. The
 * idempotency key is the UTC date, so a retried or doubled cron run sends once.
 */
export async function sendDailySupportDigest(input: {
  client?: SupabaseClient;
  now?: Date;
  sender?: typeof sendInternalSupportEmail;
} = {}): Promise<SupportDigestResult> {
  const admin = input.client ?? createAdminClient({ signal: AbortSignal.timeout(20_000) });
  const now = input.now ?? new Date();
  const { data, error, count } = await admin
    .from("support_tickets")
    .select("id, subject, status, priority, created_at, churches(name)", { count: "exact" })
    .in("status", ["open", "in_progress"])
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error("support_digest_unavailable");

  const rows = (data ?? []) as unknown as OpenTicketRow[];
  const total = count ?? rows.length;
  if (total === 0) return { sent: false, reason: "none_open", openTickets: 0 };

  rows.sort((a, b) =>
    (PRIORITY_ORDER[a.priority ?? "normal"] ?? 2) - (PRIORITY_ORDER[b.priority ?? "normal"] ?? 2));
  const urgent = rows.filter((r) => r.priority === "urgent" || r.priority === "high").length;
  const inProgress = rows.filter((r) => r.status === "in_progress").length;

  const items = rows.slice(0, MAX_LISTED).map((row) => {
    const church = Array.isArray(row.churches) ? row.churches[0] : row.churches;
    const priority = row.priority && row.priority !== "normal" ? ` [${row.priority}]` : "";
    const status = row.status === "in_progress" ? "in progress" : "open";
    return `${church?.name ?? "No church"}: ${(row.subject ?? "No subject").slice(0, 120)}${priority} (${status}, ${daysOpen(row.created_at, now)}) ${absoluteAppPath(`/admin/support/${row.id}`)}`;
  });

  const summary = `${total} support ${total === 1 ? "request is" : "requests are"} still open`;
  const blocks: EmailBlock[] = [
    { kind: "paragraph", text: `${summary}${inProgress ? `, ${inProgress} in progress` : ""}.` },
    ...(urgent ? [{ kind: "paragraph" as const, text: `${urgent} ${urgent === 1 ? "is" : "are"} marked high or urgent.` }] : []),
    { kind: "list", items },
    ...(total > MAX_LISTED ? [{ kind: "muted" as const, text: `And ${total - MAX_LISTED} more.` }] : []),
    { kind: "button", label: "Open the Support queue", url: absoluteAppPath("/admin/support") },
  ];

  const day = now.toISOString().slice(0, 10);
  const sent = await (input.sender ?? sendInternalSupportEmail)({
    subject: `FaithForm support: ${summary}`,
    blocks,
    idempotencyKey: `support-daily-digest/${day}`,
  });
  return { sent, reason: sent ? "sent" : "send_failed", openTickets: total };
}
