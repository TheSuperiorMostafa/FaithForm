import "server-only";

import { churchSlugForHost, isPlatformSiteHost } from "@/lib/sites/tenant";

/**
 * Which church a watch request belongs to. On a church's own domain or
 * FaithForm subdomain the host decides, so a forged slug cannot send a prayer
 * request or a note to another church; on the platform host the request
 * names the church.
 */
export async function resolveWatchSlug(
  request: Request,
  provided: string | null | undefined,
): Promise<string | null> {
  const host = request.headers.get("host") ?? "";
  if (!isPlatformSiteHost(host)) return churchSlugForHost(host);
  const slug = provided?.trim();
  return slug && /^[a-z0-9-]{1,100}$/i.test(slug) ? slug : null;
}

/** The address the visitor used, for sign-in and calendar links. */
export function requestOrigin(request: Request): string {
  return new URL(request.url).origin;
}
