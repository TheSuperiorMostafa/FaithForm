"use client";

import { useEffect, useState } from "react";

import type { NavBadgeCounts } from "@/lib/dashboard/nav-badges";

/** How often an open dashboard re-checks for something new waiting. */
export const NAV_BADGE_REFRESH_MS = 60_000;

/**
 * The sidebar's "waiting" counts. Read on load, on every move between pages
 * (approving the last request should clear the badge), when the tab comes back
 * into view, and once a minute while it is open. A failed read keeps the last
 * counts rather than flashing them away.
 */
export function useNavBadges(pathname: string | null): NavBadgeCounts {
  const [counts, setCounts] = useState<NavBadgeCounts>({});

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const refresh = async () => {
      if (document.visibilityState === "hidden" || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch("/api/dashboard/nav-badges", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const body = (await response.json()) as { counts?: NavBadgeCounts };
          setCounts(body.counts ?? {});
        } else if (response.status === 401) {
          setCounts({});
        }
      } catch {
        /* Keep the last counts through a dropped connection. */
      } finally {
        inFlight = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), NAV_BADGE_REFRESH_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pathname]);

  return counts;
}
