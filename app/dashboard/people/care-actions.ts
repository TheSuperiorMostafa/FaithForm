"use server";

import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import {
  listHouseholds,
  listLocations,
  listMemberFiles,
} from "@/lib/queries/checkin";
import { createAdminClient, createAdminClientOrNull } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  ChurchLocation,
  HouseholdRelationship,
  HouseholdSummary,
  MemberFile,
} from "@/types/checkin";
import { isChurchLocation } from "@/lib/checkin/owned-location";

/** The one household a person belongs to, if any. */
export type MemberHouseholdLink = {
  membershipId: string;
  id: string;
  name: string;
  relationship: HouseholdRelationship;
  relationshipLabel: string | null;
};

export type MemberCareDetails = {
  medicalNotes: string | null;
  /** General notes about the person, e.g. kept from an imported spreadsheet. */
  notes: string | null;
  /** False before migration 0184. */
  notesAvailable: boolean;
  defaultLocationId: string | null;
  locations: ChurchLocation[];
  files: MemberFile[];
  household: MemberHouseholdLink | null;
  /** Every household in the church, for putting this person into one. */
  households: HouseholdSummary[];
  /** False on a database that has not had migration 0071 applied. */
  available: boolean;
};

export type CareResult<T> = { ok: true; data: T } | { ok: false; error: string };

type HouseholdMembershipRow = {
  id: string;
  household_id: string;
  relationship: HouseholdRelationship;
  relationship_label: string | null;
  households: { id: string; name: string } | { id: string; name: string }[] | null;
};

/**
 * Everything the People panel shows below the name and phone number.
 *
 * Fetched on demand rather than with the directory. A church with two thousand
 * members would otherwise pay for two thousand medical notes and file lists to
 * render a list that shows neither, and one of those columns is the most
 * sensitive thing in the table.
 */
export async function getMemberCareDetails(
  memberId: string,
): Promise<CareResult<MemberCareDetails>> {
  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "You must be signed in." };

  const featureError = await featureActionError("people");
  if (featureError) return { ok: false, error: featureError };

  const supabase = createClient();

  // `medical_notes` has no direct authenticated SELECT grant. The People gate
  // above authorizes this narrow server read, while file visibility still
  // comes from the user's own RLS-scoped client below.
  // General `notes` (0184) are server-only for the same reason.
  const reader = createAdminClientOrNull() ?? supabase;
  const load = (columns: string) =>
    reader
      .from("members")
      .select(columns)
      .eq("id", memberId)
      .eq("church_id", auth.churchId)
      .maybeSingle();
  let notesAvailable = true;
  let { data: rawMember, error } = await load("id, medical_notes, default_location_id, notes");
  if (error && /\bnotes\b/.test(error.message) && !/medical_notes/.test(error.message)) {
    notesAvailable = false;
    ({ data: rawMember, error } = await load("id, medical_notes, default_location_id"));
  }
  const member = rawMember as unknown as {
    medical_notes: string | null;
    default_location_id: string | null;
    notes?: string | null;
  } | null;

  // Before 0071 these columns do not exist. The panel then renders as "not set
  // up yet" instead of showing an error on a page that otherwise works.
  if (error && /medical_notes|default_location_id/i.test(error.message)) {
    return {
      ok: true,
      data: {
        medicalNotes: null,
        notes: null,
        notesAvailable: false,
        defaultLocationId: null,
        locations: [],
        files: [],
        household: null,
        households: [],
        available: false,
      },
    };
  }

  if (error) {
    return { ok: false, error: toUserError(error, "We couldn't load this person's care notes.") };
  }
  if (!member) return { ok: false, error: "That person could not be found." };

  const [locations, files, households, { data: membership }] = await Promise.all([
    listLocations(auth.churchId, {}, supabase),
    // Read through the user's own client so the admin-only visibility policy on
    // `member_files` decides what comes back, rather than this function.
    listMemberFiles(memberId, supabase),
    listHouseholds(auth.churchId, supabase),
    supabase
      .from("household_members")
      .select("id, household_id, relationship, relationship_label, households(id, name)")
      .eq("member_id", memberId)
      .eq("church_id", auth.churchId)
      .maybeSingle(),
  ]);

  const row = (membership as HouseholdMembershipRow | null) ?? null;
  const householdRow = Array.isArray(row?.households)
    ? (row?.households[0] ?? null)
    : (row?.households ?? null);

  return {
    ok: true,
    data: {
      medicalNotes: (member.medical_notes as string | null) ?? null,
      notes: member.notes ?? null,
      notesAvailable,
      defaultLocationId: (member.default_location_id as string | null) ?? null,
      locations,
      files,
      household:
        row && householdRow
          ? {
              membershipId: row.id,
              id: householdRow.id,
              name: householdRow.name,
              relationship: row.relationship,
              relationshipLabel: row.relationship_label ?? null,
            }
          : null,
      households,
      available: true,
    },
  };
}

export async function saveMemberCareDetails(input: {
  memberId: string;
  medicalNotes: string;
  defaultLocationId: string;
  /** Omitted on a database without the notes column. */
  notes?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "You must be signed in." };

  const featureError = await featureActionError("people");
  if (featureError) return { ok: false, error: featureError };

  if (!auth.isAdmin) {
    return { ok: false, error: "Only church admins can edit people." };
  }

  const admin = createAdminClient();
  if (input.defaultLocationId && !(await isChurchLocation(admin, auth.churchId, input.defaultLocationId))) {
    return { ok: false, error: "That room could not be found. Refresh the page and try again." };
  }

  // `.select` so a person who is not in this church (or no longer exists)
  // is reported instead of answered with "saved".
  const notes = typeof input.notes === "string" ? input.notes.trim().slice(0, 4000) || null : undefined;
  const { data: saved, error } = await admin
    .from("members")
    .update({
      medical_notes: input.medicalNotes.trim() || null,
      default_location_id: input.defaultLocationId || null,
      ...(notes !== undefined ? { notes } : {}),
    })
    .eq("id", input.memberId)
    .eq("church_id", auth.churchId)
    .select("id");

  if (error) {
    return {
      ok: false,
      error: /medical_notes|default_location_id/i.test(error.message)
        ? "Kids check-in isn't turned on for your church yet. Contact FaithForm support to turn it on."
        : toUserError(error, "We couldn't save the care notes."),
    };
  }
  if ((saved ?? []).length === 0) {
    return { ok: false, error: "That person could not be found. Refresh the page and try again." };
  }

  return { ok: true };
}
