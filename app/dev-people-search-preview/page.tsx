import { notFound } from "next/navigation";
import { Toaster } from "sonner";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { PeopleManager } from "@/components/people/people-manager";
import { FEATURE_KEYS } from "@/lib/features/catalog";
import type { ChurchMember } from "@/lib/queries/members";

export const dynamic = "force-dynamic";

/** Made-up people only. Nothing here reads a database. */
const SAMPLE_PEOPLE: ChurchMember[] = [
  ["Anna", "Baker", "+15025550101", "anna@gmail.com", "1990-06-02", "member"],
  ["Ben", "Carter", "+19085550102", null, "2017-03-14", "member"],
  ["Cara", "Diaz", null, "cara@example.org", "1958-12-20", "regular_attender"],
  ["David", "Evans", "+15025550104", "david@yahoo.com", null, "visitor"],
  ["Esther", "Fox", "+17325550105", null, "2011-12-01", "newcomer"],
].map(([first, last, phone, email, birthdate, status], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index + 1}`,
  first_name: first as string,
  last_name: last as string,
  phone: phone as string | null,
  email: email as string | null,
  photo_url: null,
  is_active: true,
  membership_status: status as ChurchMember["membership_status"],
  address: "12 Main St, Somerset, NJ 08873",
  gender: null,
  birthdate: birthdate as string | null,
  attendance_count: index * 3,
  last_attended: index % 2 === 0 ? "2026-08-30" : null,
  source: "dashboard",
}));

/**
 * Local preview of the People search box, its suggestions and states, with no
 * sign-in or database. Choosing a suggestion asks the server, which refuses
 * here without a church, so the preview shows the error state for it.
 */
export default function DevPeopleSearchPreview() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <>
      <DashboardShell
        userEmail="pastor@example.org"
        churchName="Grace Community Church"
        role="admin"
        allowedFeatures={[...FEATURE_KEYS]}
      >
        <PeopleManager initialMembers={SAMPLE_PEOPLE} isAdmin canEdit />
      </DashboardShell>
      <Toaster richColors position="top-center" />
    </>
  );
}
