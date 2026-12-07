"use client";

import { useEffect, useState } from "react";

export type LiveStatus = {
  status: "countdown" | "offline" | "live" | "ended";
  playbackUrl: string | null;
  streamEventId: string | null;
  eventTitle: string | null;
  startsAt: string | null;
  speaker: string | null;
};

function sameStatus(a: LiveStatus, b: LiveStatus): boolean {
  return (
    a.status === b.status &&
    a.playbackUrl === b.playbackUrl &&
    a.streamEventId === b.streamEventId &&
    a.eventTitle === b.eventTitle &&
    a.startsAt === b.startsAt &&
    a.speaker === b.speaker
  );
}

/**
 * Polls the public live status: every 5s while the tab is visible, 30s while
 * hidden, backing off while the endpoint fails. Same cadence as the embed.
 */
export function useLiveStatus(slug: string): LiveStatus | null {
  const [status, setStatus] = useState<LiveStatus | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let timer: number | null = null;
    let failures = 0;

    const poll = async () => {
      try {
        const res = await fetch(`/api/stream/public-status?slug=${encodeURIComponent(slug)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (cancelled) return;
        if (!res.ok) {
          failures += 1;
          return;
        }
        const raw = (await res.json()) as Partial<LiveStatus>;
        if (cancelled) return;
        failures = 0;
        const next: LiveStatus = {
          status: raw.status ?? "offline",
          playbackUrl: raw.playbackUrl ?? null,
          streamEventId: raw.streamEventId ?? null,
          eventTitle: raw.eventTitle ?? null,
          startsAt: raw.startsAt ?? null,
          speaker: raw.speaker ?? null,
        };
        setStatus((prev) => (prev && sameStatus(prev, next) ? prev : next));
      } catch {
        if (!cancelled) failures += 1;
      }
    };

    const schedule = () => {
      if (cancelled) return;
      const base = document.hidden ? 30_000 : 5_000;
      const delay = Math.min(base * 2 ** Math.min(failures, 4), 60_000);
      timer = window.setTimeout(() => {
        void poll().then(schedule);
      }, delay);
    };

    void poll().then(schedule);

    const onVisibilityChange = () => {
      if (!document.hidden && !cancelled) void poll();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [slug]);

  return status;
}

/**
 * The current time, refreshed every `intervalMs`. Null until mounted, so a
 * countdown never renders a server time that disagrees with the browser's.
 */
export function useNow(intervalMs = 15_000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
