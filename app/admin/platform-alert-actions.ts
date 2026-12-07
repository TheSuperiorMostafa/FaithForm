"use server";

import { revalidatePath } from "next/cache";

import { requireSuperAdmin } from "@/lib/auth/superadmin";
import { resolvePlatformAlert } from "@/lib/operations/platform-alerts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolvePlatformAlertAction(
  alertId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireSuperAdmin();
  if (typeof alertId !== "string" || !UUID.test(alertId)) {
    return { ok: false, error: "We couldn't find that alert." };
  }
  try {
    await resolvePlatformAlert(alertId, user.id);
  } catch {
    return { ok: false, error: "We couldn't mark that alert resolved. Try again." };
  }
  revalidatePath("/admin/support");
  revalidatePath("/admin/churches/[id]", "page");
  return { ok: true };
}
