"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import {
  DuplicateIndex,
  IMPORT_BATCH_SIZE,
  normalizeImportPerson,
  type ExistingPerson,
  type ImportPerson,
  type ImportPersonInput,
} from "@/lib/people/import-members";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Importing a church's member spreadsheet into People, one batch at a time.
 *
 * The browser reads the file, the church matches columns and reviews every
 * row, and the reviewed rows arrive here in batches. Nothing from the browser
 * is trusted: each row is normalized again with the same rules the preview
 * used, every read and write is pinned to the caller's own church, and ids are
 * minted here.
 *
 * Admin-only. It is a church-wide write, and it creates families, which only
 * admins can do elsewhere.
 */

export type ImportDuplicateMode = "skip" | "fill";

export type ImportBatchResult =
  | {
      ok: true;
      added: number;
      updated: number;
      skipped: number;
      familiesCreated: number;
      addedToFamilies: number;
      failed: { row: number; error: string }[];
      /** Fields this database cannot store yet (a migration not applied). */
      unavailable: string[];
    }
  | { ok: false; error: string };

type Admin = ReturnType<typeof createAdminClient>;

type ExistingRow = ExistingPerson & {
  address?: string | null;
  gender?: string | null;
  membership_status?: string | null;
  birthdate?: string | null;
  anniversary?: string | null;
  notes?: string | null;
};

const OPTIONAL_COLUMNS = ["notes", "birthdate", "anniversary", "address", "gender", "membership_status"] as const;
type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

function missingColumn(error: { message?: string } | null): OptionalColumn | null {
  const message = error?.message ?? "";
  return OPTIONAL_COLUMNS.find((column) => new RegExp(`\\b${column}\\b`).test(message)) ?? null;
}

function text(value: unknown, max = 5000): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function sanitize(raw: unknown): ImportPersonInput | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  return {
    row: typeof value.row === "number" && Number.isInteger(value.row) ? value.row : 0,
    firstName: text(value.firstName, 300),
    lastName: text(value.lastName, 300),
    email: text(value.email, 500),
    phone: text(value.phone, 200),
    address: text(value.address, 1000),
    birthdate: text(value.birthdate, 100),
    anniversary: text(value.anniversary, 100),
    gender: text(value.gender, 100),
    status: text(value.status, 200),
    family: text(value.family, 300),
    familyRole: text(value.familyRole, 200),
    notes: text(value.notes, 20_000),
  };
}

async function loadExisting(
  admin: Admin,
  churchId: string,
  unavailable: Set<OptionalColumn>,
): Promise<ExistingRow[]> {
  const base = "id, first_name, last_name, email, phone";
  for (;;) {
    const optional = OPTIONAL_COLUMNS.filter((column) => !unavailable.has(column));
    const columns = [base, ...optional].join(", ");
    const rows: ExistingRow[] = [];
    let failedColumn: OptionalColumn | null = null;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from("members")
        .select(columns)
        .eq("church_id", churchId)
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) {
        failedColumn = missingColumn(error);
        if (!failedColumn) throw new Error(toUserError(error, "We couldn't check who is already in People."));
        break;
      }
      rows.push(...((data ?? []) as unknown as ExistingRow[]));
      if ((data ?? []).length < 1000) break;
    }
    if (!failedColumn) return rows;
    unavailable.add(failedColumn);
  }
}

function memberFields(person: ImportPerson): Record<string, string | null> {
  return {
    first_name: person.firstName,
    last_name: person.lastName,
    email: person.email,
    phone: person.phone,
    address: person.address,
    gender: person.gender,
    birthdate: person.birthdate,
    anniversary: person.anniversary,
    notes: person.notes,
    ...(person.status ? { membership_status: person.status } : {}),
  };
}

function withoutUnavailable<T extends Record<string, unknown>>(row: T, unavailable: Set<OptionalColumn>): T {
  const copy: Record<string, unknown> = { ...row };
  for (const column of unavailable) delete copy[column];
  return copy as T;
}

/** Only the blanks: an import never overwrites what staff already entered. */
function fillPatch(existing: ExistingRow, person: ImportPerson, unavailable: Set<OptionalColumn>) {
  const patch: Record<string, string> = {};
  const blank = (value: string | null | undefined) => !value || !value.trim();
  if (blank(existing.email) && person.email) patch.email = person.email;
  if (blank(existing.phone) && person.phone) patch.phone = person.phone;
  if (blank(existing.last_name) && person.lastName) patch.last_name = person.lastName;
  if (!unavailable.has("address") && blank(existing.address) && person.address) patch.address = person.address;
  if (!unavailable.has("gender") && blank(existing.gender) && person.gender) patch.gender = person.gender;
  if (!unavailable.has("birthdate") && blank(existing.birthdate) && person.birthdate) patch.birthdate = person.birthdate;
  if (!unavailable.has("anniversary") && blank(existing.anniversary) && person.anniversary) patch.anniversary = person.anniversary;
  if (!unavailable.has("notes") && blank(existing.notes) && person.notes) patch.notes = person.notes;
  if (
    !unavailable.has("membership_status") &&
    (blank(existing.membership_status) || existing.membership_status === "unknown") &&
    person.status
  ) {
    patch.membership_status = person.status;
  }
  return patch;
}

async function inParallel<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await run(items[next++]);
    }),
  );
}

export async function importMembersBatch(input: {
  people: unknown[];
  duplicates: ImportDuplicateMode;
}): Promise<ImportBatchResult> {
  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "You must be signed in." };
  const featureError = await featureActionError("people");
  if (featureError) return { ok: false, error: featureError };
  if (!auth.isAdmin) return { ok: false, error: "Only church admins can import people." };
  if (!auth.churchId) return { ok: false, error: "Your account isn't connected to a church yet." };

  if (!Array.isArray(input?.people) || input.people.length === 0) {
    return { ok: false, error: "There's no one to import in this batch." };
  }
  if (input.people.length > IMPORT_BATCH_SIZE) {
    return { ok: false, error: `Send at most ${IMPORT_BATCH_SIZE} people at a time.` };
  }
  const mode: ImportDuplicateMode = input.duplicates === "fill" ? "fill" : "skip";

  const churchId = auth.churchId;
  const admin = createAdminClient();
  const unavailable = new Set<OptionalColumn>();
  const failed: { row: number; error: string }[] = [];

  let existing: ExistingRow[];
  try {
    existing = await loadExisting(admin, churchId, unavailable);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "We couldn't check who is already in People." };
  }
  const index = new DuplicateIndex<ExistingRow>(existing);

  const inserts: { id: string; person: ImportPerson }[] = [];
  const updates: { id: string; row: number; patch: Record<string, string> }[] = [];
  /** Everyone in this batch who should end up in a named family. */
  const familyLinks: { memberId: string; person: ImportPerson }[] = [];
  let skipped = 0;
  const insertedIds = new Set<string>();

  for (const raw of input.people) {
    const sanitized = sanitize(raw);
    if (!sanitized) continue;
    const normalized = normalizeImportPerson(sanitized);
    if (!normalized.ok) {
      failed.push({ row: sanitized.row, error: normalized.error });
      continue;
    }
    const person = normalized.person;
    const match = index.find(person);
    if (match) {
      if (insertedIds.has(match.id)) {
        // The same person twice in one sheet.
        skipped++;
        continue;
      }
      if (mode === "fill") {
        const patch = fillPatch(match, person, unavailable);
        if (Object.keys(patch).length > 0) updates.push({ id: match.id, row: person.row, patch });
        else skipped++;
        if (person.family) familyLinks.push({ memberId: match.id, person });
      } else {
        skipped++;
      }
      continue;
    }
    const id = randomUUID();
    inserts.push({ id, person });
    insertedIds.add(id);
    index.add({ id, first_name: person.firstName, last_name: person.lastName, email: person.email, phone: person.phone });
    if (person.family) familyLinks.push({ memberId: id, person });
  }

  // --- New people -----------------------------------------------------------
  const added = new Set<string>();
  const rowFor = ({ id, person }: { id: string; person: ImportPerson }) =>
    withoutUnavailable(
      { id, church_id: churchId, is_active: true, ...memberFields(person) },
      unavailable,
    );
  if (inserts.length > 0) {
    let { error } = await admin.from("members").insert(inserts.map(rowFor));
    let column = missingColumn(error);
    while (error && column && !unavailable.has(column)) {
      unavailable.add(column);
      ({ error } = await admin.from("members").insert(inserts.map(rowFor)));
      column = missingColumn(error);
    }
    if (!error) {
      for (const { id } of inserts) added.add(id);
    } else {
      // One bad row fails the whole statement; find it by saving one by one.
      await inParallel(inserts, 8, async (item) => {
        const { error: rowError } = await admin.from("members").insert(rowFor(item));
        if (rowError) failed.push({ row: item.person.row, error: toUserError(rowError, "We couldn't add this person.") });
        else added.add(item.id);
      });
    }
  }

  // --- People already here: fill in what they are missing ------------------
  let updated = 0;
  await inParallel(updates, 8, async ({ id, row, patch }) => {
    const { error } = await admin.from("members").update(patch).eq("id", id).eq("church_id", churchId);
    if (error) failed.push({ row, error: toUserError(error, "We couldn't update someone already in People.") });
    else updated++;
  });

  // --- Families ---------------------------------------------------------------
  let familiesCreated = 0;
  let addedToFamilies = 0;
  const links = familyLinks.filter((link) => added.has(link.memberId) || !insertedIds.has(link.memberId));
  if (links.length > 0) {
    const familyResult = await linkFamilies(admin, churchId, auth.userId, links);
    familiesCreated = familyResult.created;
    addedToFamilies = familyResult.linked;
    if (familyResult.error) failed.push({ row: 0, error: familyResult.error });
  }

  if (added.size > 0 || updated > 0 || addedToFamilies > 0) {
    revalidatePath("/dashboard/people");
    revalidatePath("/dashboard/people/households");
    revalidatePath("/dashboard/attendance");
    revalidatePath("/dashboard/checkin");
  }

  return {
    ok: true,
    added: added.size,
    updated,
    skipped,
    familiesCreated,
    addedToFamilies,
    failed: failed.sort((a, b) => a.row - b.row),
    unavailable: [...unavailable],
  };
}

/**
 * Same family name in the sheet → one family. An existing family with that
 * name is reused, so a sheet imported in batches (or twice) lands in one
 * place. Someone already in a family stays where they are: a person belongs to
 * one family at a time.
 */
async function linkFamilies(
  admin: Admin,
  churchId: string,
  userId: string,
  links: { memberId: string; person: ImportPerson }[],
): Promise<{ created: number; linked: number; error?: string }> {
  const { data: households, error: householdsError } = await admin
    .from("households")
    .select("id, name")
    .eq("church_id", churchId)
    .limit(10_000);
  if (householdsError) {
    return { created: 0, linked: 0, error: toUserError(householdsError, "We couldn't set up families.") };
  }
  const byName = new Map<string, string>();
  for (const household of households ?? []) {
    const key = String(household.name).trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, household.id as string);
  }

  const toCreate = new Map<string, { id: string; name: string }>();
  for (const { person } of links) {
    const key = person.family!.toLowerCase();
    if (!byName.has(key) && !toCreate.has(key)) toCreate.set(key, { id: randomUUID(), name: person.family! });
  }
  let created = 0;
  if (toCreate.size > 0) {
    const { error } = await admin.from("households").insert(
      [...toCreate.values()].map(({ id, name }) => ({ id, church_id: churchId, name, created_by: userId })),
    );
    if (error) return { created: 0, linked: 0, error: toUserError(error, "We couldn't create the families.") };
    created = toCreate.size;
    for (const [key, { id }] of toCreate) byName.set(key, id);
  }

  const memberIds = links.map((link) => link.memberId);
  const { data: memberships } = await admin
    .from("household_members")
    .select("member_id")
    .eq("church_id", churchId)
    .in("member_id", memberIds);
  const alreadyInFamily = new Set((memberships ?? []).map((row) => row.member_id as string));

  const rows = links
    .filter((link) => !alreadyInFamily.has(link.memberId))
    .map((link) => ({
      church_id: churchId,
      household_id: byName.get(link.person.family!.toLowerCase())!,
      member_id: link.memberId,
      relationship: link.person.familyRole,
      created_by: userId,
    }));
  if (rows.length === 0) return { created, linked: 0 };

  const { error } = await admin.from("household_members").insert(rows);
  if (!error) return { created, linked: rows.length };

  let linked = 0;
  for (const row of rows) {
    const { error: rowError } = await admin.from("household_members").insert(row);
    if (!rowError) linked++;
  }
  return {
    created,
    linked,
    error: linked < rows.length ? "Some people couldn't be added to their family. You can add them on the Families tab." : undefined,
  };
}
