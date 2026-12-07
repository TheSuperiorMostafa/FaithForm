"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type Hls from "hls.js";

import {
  attachHlsErrorRecovery,
  attachLiveEdgeSync,
  createLiveHlsPlayer,
  LIVE_EDGE_TARGET_OFFSET_SEC,
  seekVideoToLiveEdge,
} from "@/lib/stream/hls-player";

export type MediaSource =
  | { kind: "live"; url: string }
  | { kind: "replay"; type: "hls" | "progressive"; url: string };

export type QualityLevel = { index: number; label: string };

export type MediaSourceState = {
  /** hls.js renditions; empty for native HLS, progressive files and single-rendition streams. */
  levels: QualityLevel[];
  /** -1 is automatic. */
  level: number;
  setLevel: (index: number) => void;
  /** Seconds behind the live edge (live only), in whole seconds. */
  secondsBehind: number;
  jumpToLive: () => void;
  error: string | null;
};

function levelLabel(height: number | undefined, bitrate: number): string {
  if (height) return `${height}p`;
  return `${Math.round(bitrate / 1000)} kbps`;
}

/**
 * Attaches a live or recorded source to a <video>: hls.js where it is
 * supported, the browser's own HLS on Safari, a plain file otherwise.
 */
export function useMediaSource(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  source: MediaSource | null,
): MediaSourceState {
  const hlsRef = useRef<Hls | null>(null);
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [level, setLevelState] = useState(-1);
  const [secondsBehind, setSecondsBehind] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const kind = source?.kind ?? null;
  const url = source?.url ?? null;
  const type = source?.kind === "replay" ? source.type : null;

  useEffect(() => {
    const video = videoRef.current;
    setLevels([]);
    setLevelState(-1);
    setSecondsBehind(0);
    setError(null);
    if (!video || !kind || !url) return;

    let cancelled = false;
    let stopLiveSync: (() => void) | null = null;
    let stopRecovery: (() => void) | null = null;
    const nativeHls = Boolean(video.canPlayType("application/vnd.apple.mpegurl"));

    const failMessage =
      kind === "live"
        ? "The live stream isn't loading. Check your connection; it will keep trying."
        : "This video couldn't load. Check your connection and reload the page.";

    const attachNative = () => {
      video.src = url;
      if (kind === "live") {
        video.addEventListener(
          "loadedmetadata",
          () => {
            seekVideoToLiveEdge(video, LIVE_EDGE_TARGET_OFFSET_SEC);
            void video.play().catch(() => null);
          },
          { once: true },
        );
      }
    };

    if (type === "progressive") {
      video.src = url;
    } else {
      void (async () => {
        const { default: HlsCtor } = await import("hls.js");
        if (cancelled) return;
        if (HlsCtor.isSupported()) {
          const instance =
            kind === "live"
              ? createLiveHlsPlayer(HlsCtor)
              : new HlsCtor({ enableWorker: true, maxBufferLength: 30 });
          if (kind === "live") {
            stopRecovery = attachHlsErrorRecovery(instance, HlsCtor, () => {
              if (!cancelled) setError(failMessage);
            });
          } else {
            instance.on(HlsCtor.Events.ERROR, (_event, data) => {
              if (!data.fatal) return;
              if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) instance.startLoad();
              else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) instance.recoverMediaError();
              else if (!cancelled) setError(failMessage);
            });
          }
          instance.on(HlsCtor.Events.MANIFEST_PARSED, (_event, data) => {
            if (cancelled) return;
            setError(null);
            const parsed = data.levels.map((entry, index) => ({
              index,
              height: entry.height,
              label: levelLabel(entry.height, entry.bitrate),
            }));
            // Highest first, one entry per height.
            const seen = new Set<string>();
            setLevels(
              parsed
                .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
                .filter((entry) => (seen.has(entry.label) ? false : (seen.add(entry.label), true)))
                .map(({ index, label }) => ({ index, label })),
            );
            if (kind === "live") void video.play().catch(() => null);
          });
          instance.loadSource(url);
          instance.attachMedia(video);
          hlsRef.current = instance;
        } else if (nativeHls) {
          attachNative();
        } else {
          setError(failMessage);
        }
        if (kind === "live" && !cancelled) {
          stopLiveSync = attachLiveEdgeSync(video, (drift) => {
            if (!cancelled) setSecondsBehind(Math.max(0, Math.round(drift)));
          });
        }
      })();
    }

    const onError = () => {
      if (!hlsRef.current && !cancelled) setError(failMessage);
    };
    video.addEventListener("error", onError);

    return () => {
      cancelled = true;
      video.removeEventListener("error", onError);
      stopLiveSync?.();
      stopRecovery?.();
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
  }, [videoRef, kind, url, type]);

  const setLevel = useCallback((index: number) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = index;
    setLevelState(index);
  }, []);

  const jumpToLive = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    seekVideoToLiveEdge(video, LIVE_EDGE_TARGET_OFFSET_SEC);
    void video.play().catch(() => null);
  }, [videoRef]);

  return { levels, level, setLevel, secondsBehind, jumpToLive, error };
}
