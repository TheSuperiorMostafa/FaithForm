import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { auditSentence, shortActorName } from "@/lib/finance/audit-labels";
import type { FinanceRole } from "@/lib/finance/types";
import { parseFeatureKeys } from "@/lib/features/catalog";

/**
 * Server reads for Finance settings. Callers have already checked the
 * person's finance role for `churchId` (getFinanceContext); these use the
 * service role, so every query is scoped to that church here.
 */

export type PersonLabel = { name: string | null; email: string | null };

function displayName(metadata: Record<string, unknown> | null | undefined): string | null {
  for (const key of ["full_name", "name", "display_name"]) {
    const value = metadata?.[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 80);
  }
  return null;
}

/** Names and emails for staff accounts (they live in auth.users, not readable under RLS). */
export async function lookupPeople(admin: SupabaseClient, userIds: string[]): Promise<Map<string, PersonLabel>> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const entries = await Promise.all(
    unique.map(async (id) => {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error || !data.user) return null;
      const metadata = (data.user.user_metadata ?? null) as Record<string, unknown> | null;
      return [id, { name: displayName(metadata), email: data.user.email ?? null }] as const;
    }),
  );
  return new Map(entries.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
}

export type FinancePerson = {
  userId: string;
  name: string | null;
  email: string | null;
  /** Church admins are always treasurers; their role can't be changed here. */
  isChurchAdmin: boolean;
  role: FinanceRole;
};

/**
 * Everyone on the church team who can open Finance: church admins (always
 * treasurers) and team members holding the `finance` grant (their
 * finance_members role, or board by default). No donor data.
 */
export async function loadFinancePeople(admin: SupabaseClient, churchId: string): Promise<FinancePerson[]> {
  const [{ data: staff, error: staffError }, { data: members, error: membersError }] = await Promise.all([
    admin
      .from("church_users")
      .select("user_id, role, feature_permissions, created_at")
      .eq("church_id", churchId)
      .order("created_at")
      .limit(500),
    admin.from("finance_members").select("user_id, role").eq("church_id", churchId),
  ]);
  if (staffError) throw staffError;
  if (membersError) throw membersError;

  const roles = new Map((members ?? []).map((row) => [row.user_id as string, row.role as FinanceRole]));
  const withAccess = (staff ?? []).filter(
    (row) => row.role === "admin" || parseFeatureKeys(row.feature_permissions).includes("finance"),
  );
  const labels = await lookupPeople(
    admin,
    withAccess.map((row) => row.user_id as string),
  );

  const people = withAccess.map((row) => {
    const userId = row.user_id as string;
    const isChurchAdmin = row.role === "admin";
    const label = labels.get(userId);
    return {
      userId,
      name: label?.name ?? null,
      email: label?.email ?? null,
      isChurchAdmin,
      role: isChurchAdmin ? "treasurer" : (roles.get(userId) ?? "board"),
    } satisfies FinancePerson;
  });
  // Church admins first, then by name.
  return people.sort(
    (a, b) =>
      Number(b.isChurchAdmin) - Number(a.isChurchAdmin) ||
      (a.name ?? a.email ?? "").localeCompare(b.name ?? b.email ?? ""),
  );
}

export type HistoryEntry = {
  id: string;
  at: string;
  sentence: string;
  actorName: string | null;
  actorEmail: string | null;
};

/** The latest changes to the books, in plain words. Treasurers only (checked by the caller). */
export async function loadFinanceHistory(
  admin: SupabaseClient,
  churchId: string,
  limit = 100,
): Promise<HistoryEntry[]> {
  const { data, error } = await admin
    .from("finance_audit_log")
    .select("id, actor_id, action, entity_type, entity_id, before, after, at")
    .eq("church_id", churchId)
    .order("at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = data ?? [];

  const transactionIds = rows
    .filter((row) => row.entity_type === "transaction" && row.entity_id)
    .map((row) => row.entity_id as string);
  const sources = new Map<string, string>();
  if (transactionIds.length) {
    const { data: txns, error: txnError } = await admin
      .from("finance_ledger_transactions")
      .select("id, source")
      .eq("church_id", churchId)
      .in("id", Array.from(new Set(transactionIds)));
    if (txnError) throw txnError;
    for (const txn of txns ?? []) sources.set(txn.id as string, txn.source as string);
  }

  const people = await lookupPeople(
    admin,
    rows.map((row) => row.actor_id as string | null).filter((id): id is string => Boolean(id)),
  );

  return rows.map((row) => {
    const person = row.actor_id ? people.get(row.actor_id as string) : undefined;
    const sentence = auditSentence(
      {
        action: row.action as string,
        entityType: row.entity_type as string,
        before: row.before,
        after: row.after,
        transactionSource: row.entity_id ? (sources.get(row.entity_id as string) ?? null) : null,
      },
      shortActorName(person?.name ?? null, person?.email ?? null),
    );
    return {
      id: row.id as string,
      at: row.at as string,
      sentence,
      actorName: person?.name ?? null,
      actorEmail: person?.email ?? null,
    };
  });
}
