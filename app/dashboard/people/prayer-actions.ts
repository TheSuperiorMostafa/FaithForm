"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import {
  canReadPrayerRequests,
  PRAYER_STATUSES,
  updatePrayerStatus,
  type PrayerStatus,
} from "@/lib/watch/prayer";

export type PrayerStatusResult =
  | { ok: true; previous: PrayerStatus }
  | { ok: false; error: string };

const inputSchema = z.object({
  requestId: z.string().uuid(),
  status: z.enum(PRAYER_STATUSES),
});

/**
 * Moves a prayer request along (praying, followed up, closed) and hands back
 * the status it had, so the inbox can offer Undo. The permission is checked
 * on every call: the inbox being on screen proves nothing.
 */
export async function setPrayerRequestStatus(input: unknown): Promise<PrayerStatusResult> {
  const auth = await getChurchAuth();
  if (!auth) return { ok: false, error: "Sign in to update prayer requests." };

  const featureError = await featureActionError("people");
  if (featureError) return { ok: false, error: featureError };
  if (!canReadPrayerRequests(auth)) {
    return { ok: false, error: "Only pastors and church admins can update prayer requests." };
  }

  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Refresh the page and try again." };

  try {
    const previous = await updatePrayerStatus({
      churchId: auth.churchId,
      requestId: parsed.data.requestId,
      status: parsed.data.status,
      userId: auth.userId,
    });
    if (!previous) {
      return { ok: false, error: "That prayer request is no longer here. Refresh the page to see the latest." };
    }
    revalidatePath("/dashboard/people/prayer");
    return { ok: true, previous };
  } catch (error) {
    return { ok: false, error: toUserError(error, "We couldn't update this prayer request.") };
  }
}
