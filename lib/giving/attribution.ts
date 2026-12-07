import { z } from "zod";

/**
 * Optional "where was this gift made" from the browser. Only the watch page
 * sends it. It labels the gift and nothing else: amount, fund, account and
 * donor are all decided on the server exactly as for any other gift.
 */
export const giftAttributionSchema = z
  .object({
    source: z.literal("watch"),
    streamEventId: z.string().uuid().nullable().optional(),
    recordingId: z.string().uuid().nullable().optional(),
  })
  .nullable()
  .optional();
