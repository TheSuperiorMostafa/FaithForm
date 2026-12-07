import { MobileError } from "@/lib/mobile/v1/errors";
import { authenticatedRoute } from "@/lib/mobile/v1/handler";
import { readJsonBody } from "@/lib/mobile/v1/protocol";
import { watchSessionRequestSchema } from "@/lib/mobile/v1/contract";
import { isChurchFeatureEnabled } from "@/lib/features/access";
import { getChurchBySlug } from "@/lib/queries/giving";
import { assertRateLimit } from "@/lib/security/rate-limit";
import { createAppSessionCode } from "@/lib/watch/member";

export const dynamic = "force-dynamic";

/**
 * A one-time address for the app's watch web view.
 *
 * The app's own session proves who this is; the answer is a URL with a
 * single-use, two-minute code that the web view trades for a web session
 * cookie (`/api/watch/app-session`). No access or refresh token ever appears
 * in a URL, a web view history entry or a server log.
 */
export const POST = authenticatedRoute(
  { cache: "private-no-store" },
  async ({ userId, request }) => {
    const parsed = watchSessionRequestSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new MobileError("invalid_request", "Could not open the watch page.");

    const rate = await assertRateLimit(`watch-app-code:${userId}`, { limit: 20, windowMs: 60_000 });
    if (!rate.ok) throw new MobileError("rate_limited", "Please try again in a moment.");

    const church = await getChurchBySlug(parsed.data.churchSlug);
    if (!church || !(await isChurchFeatureEnabled(church.churchId, "live_stream"))) {
      throw new MobileError("not_found", "This church isn't streaming on FaithForm.");
    }

    const { code, expiresAt } = await createAppSessionCode({ userId, churchId: church.churchId });
    const params = new URLSearchParams({ slug: church.slug, code });
    if (parsed.data.tab) params.set("tab", parsed.data.tab);

    return {
      data: {
        // Same origin the app is talking to, so a staging build opens staging.
        url: `${new URL(request.url).origin}/api/watch/app-session?${params.toString()}`,
        expiresAt,
      },
    };
  },
);
