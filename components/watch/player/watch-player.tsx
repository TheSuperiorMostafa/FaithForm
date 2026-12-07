"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  Maximize,
  Minimize,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  Settings2,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";

import type { WatchServiceItem } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

import { countdownLabel, formatClock } from "../format";
import { useNow } from "../hooks";
import { WatchMenu } from "../menu";
import { useMediaSource, type MediaSource } from "./use-media-source";

export type StageContent =
  | { kind: "video"; source: MediaSource; posterUrl: string | null }
  | { kind: "youtube"; embedUrl: string }
  /** A live service that stopped sending video. */
  | { kind: "paused-live"; ended: boolean }
  | { kind: "nothing" };

export type WatchPlayerHandle = {
  video: HTMLVideoElement | null;
  togglePlay: () => void;
  toggleMute: () => void;
};

type WatchPlayerProps = {
  ref?: React.Ref<WatchPlayerHandle>;
  content: StageContent;
  title: string;
  churchName: string;
  logoUrl: string | null;
  nextService: WatchServiceItem | null;
  pastMessagesHref: string;
  theater: boolean;
  fullscreen: boolean;
  /** Theater is a wide-screen layout; the button only shows there. */
  canTheater: boolean;
  panelOpen: boolean;
  onToggleTheater: () => void;
  onToggleFullscreen: () => void;
  onTogglePanel: () => void;
  onShowSchedule: () => void;
  onFirstPlay: () => void;
};

const controlButton =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none";

type PipVideo = HTMLVideoElement & { disablePictureInPicture?: boolean };

/**
 * The video stage. Custom controls over a <video> for FaithForm streams and
 * recordings; YouTube's own player for a church that streams there; a calm
 * card with the next service when nothing is playing.
 */
export function WatchPlayer({
  ref,
  content,
  title,
  churchName,
  logoUrl,
  nextService,
  pastMessagesHref,
  theater,
  fullscreen,
  canTheater,
  panelOpen,
  onToggleTheater,
  onToggleFullscreen,
  onTogglePanel,
  onShowSchedule,
  onFirstPlay,
}: WatchPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<number | null>(null);
  const started = useRef(false);
  const source = content.kind === "video" ? content.source : null;
  const isLive = source?.kind === "live";
  const media = useMediaSource(videoRef, source);
  const now = useNow(30_000);

  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(isLive);
  const [volume, setVolume] = useState(1);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [controlsShown, setControlsShown] = useState(true);
  const [pipSupported, setPipSupported] = useState(false);
  const [inPip, setInPip] = useState(false);

  useEffect(() => {
    const video = videoRef.current as PipVideo | null;
    setPipSupported(
      typeof document !== "undefined" &&
        Boolean(document.pictureInPictureEnabled) &&
        Boolean(video) &&
        !video?.disablePictureInPicture,
    );
  }, [content.kind]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const enter = () => setInPip(true);
    const leave = () => setInPip(false);
    video.addEventListener("enterpictureinpicture", enter);
    video.addEventListener("leavepictureinpicture", leave);
    return () => {
      video.removeEventListener("enterpictureinpicture", enter);
      video.removeEventListener("leavepictureinpicture", leave);
    };
  }, [content.kind]);

  // Live starts muted so browsers allow it to play on its own.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isLive;
    setMuted(isLive);
    started.current = false;
    setHasPlayed(false);
  }, [isLive, source?.url]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => null);
    else video.pause();
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const next = !video.muted;
    video.muted = next;
    if (!next && video.volume === 0) video.volume = 0.6;
    setMuted(next);
    if (!next) void video.play().catch(() => null);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      get video() {
        return videoRef.current;
      },
      togglePlay,
      toggleMute,
    }),
    [togglePlay, toggleMute],
  );

  const poke = useCallback(() => {
    setControlsShown(true);
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (video && !video.paused) setControlsShown(false);
    }, 3000);
  }, []);

  useEffect(() => {
    if (!playing) setControlsShown(true);
    else poke();
  }, [playing, poke]);

  useEffect(
    () => () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    },
    [],
  );

  const togglePip = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      // Refused by the browser; nothing to undo.
    }
  };

  const nextChip =
    nextService && now !== null && Date.parse(nextService.startsAt) > now
      ? `Next service in ${countdownLabel(nextService.startsAt, now)}`
      : null;

  // ---- Nothing to play -------------------------------------------------------
  if (content.kind === "nothing" || content.kind === "paused-live") {
    const paused = content.kind === "paused-live";
    return (
      <div className="relative flex size-full items-center justify-center overflow-hidden bg-[#0B0D12] p-6 text-white">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="size-14 rounded-2xl bg-white/5 object-contain p-1.5" />
          ) : null}
          {paused ? (
            <>
              <h2 className="font-heading text-xl font-semibold sm:text-2xl">
                {content.ended ? "This service has ended" : "The stream will be back in a moment"}
              </h2>
              <p className="text-sm leading-relaxed text-white/70">
                {content.ended
                  ? `Thank you for worshipping with ${churchName}.`
                  : "We're reconnecting. You don't need to refresh."}
              </p>
              {content.ended ? (
                <Link
                  href={pastMessagesHref}
                  className="inline-flex min-h-11 items-center rounded-full bg-white/10 px-5 text-sm font-semibold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Past messages
                </Link>
              ) : null}
            </>
          ) : nextService ? (
            <>
              <p className="text-sm text-white/70">Next service</p>
              <h2 className="-mt-2 font-heading text-xl font-semibold sm:text-2xl">{nextService.title}</h2>
              <p className="text-base text-white/85">
                {now === null ? " " : nextChip ? `Starts in ${countdownLabel(nextService.startsAt, now)}` : "Starting soon"}
              </p>
              <button
                type="button"
                onClick={onShowSchedule}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/10 px-5 text-sm font-semibold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <CalendarDays className="size-4" aria-hidden />
                See the schedule
              </button>
            </>
          ) : (
            <>
              <h2 className="font-heading text-xl font-semibold sm:text-2xl">Nothing is streaming right now</h2>
              <p className="text-sm leading-relaxed text-white/70">
                Catch up on a recent message while you wait for the next service.
              </p>
              <Link
                href={pastMessagesHref}
                className="inline-flex min-h-11 items-center rounded-full bg-white/10 px-5 text-sm font-semibold hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Past messages
              </Link>
            </>
          )}
        </div>
      </div>
    );
  }

  // ---- YouTube ---------------------------------------------------------------
  if (content.kind === "youtube") {
    return (
      <div className="relative size-full bg-black">
        <iframe
          src={content.embedUrl}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          className="absolute inset-0 size-full border-0"
        />
      </div>
    );
  }

  // ---- FaithForm video -------------------------------------------------------
  const behind = isLive && media.secondsBehind > 5;
  const fill = (value: number) => ({ "--fill": `${Math.round(value * 100)}%` }) as React.CSSProperties;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const showBigPlay = !isLive && !hasPlayed && !playing;

  return (
    <div
      className={cn("group/player relative size-full overflow-hidden bg-black", !controlsShown && "cursor-none")}
      onPointerMove={poke}
      onPointerDown={poke}
      onFocusCapture={poke}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 size-full bg-black object-contain"
        playsInline
        muted={isLive}
        autoPlay={isLive}
        preload={isLive ? "auto" : "metadata"}
        poster={content.posterUrl ?? undefined}
        aria-label={title}
        onClick={(event) => {
          // Mouse clicks play and pause; a tap only brings the controls back.
          if ((event.nativeEvent as PointerEvent).pointerType === "touch") return;
          togglePlay();
        }}
        onDoubleClick={onToggleFullscreen}
        onPlay={() => {
          setPlaying(true);
          setHasPlayed(true);
          if (!started.current) {
            started.current = true;
            onFirstPlay();
          }
        }}
        onPause={() => setPlaying(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value : 0);
        }}
        onVolumeChange={(event) => {
          setMuted(event.currentTarget.muted);
          setVolume(event.currentTarget.volume);
        }}
      />

      {/* Top: what's playing (theater and full screen hide the title bar) and the next-service chip. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3 transition-opacity duration-300 motion-reduce:transition-none sm:p-4",
          (theater || fullscreen) && "bg-gradient-to-b from-black/60 to-transparent pb-10",
          !controlsShown && (theater || fullscreen) && "opacity-0",
        )}
      >
        {theater || fullscreen ? (
          <p className="truncate font-heading text-base font-semibold text-white">{title}</p>
        ) : (
          <span />
        )}
        {!isLive && nextChip ? (
          <span className="shrink-0 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
            {nextChip}
          </span>
        ) : null}
      </div>

      {showBigPlay ? (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={`Play ${title}`}
          className="absolute left-1/2 top-1/2 flex size-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--watch-accent)] text-[var(--watch-accent-fg)] shadow-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black motion-reduce:transition-none motion-reduce:hover:scale-100"
        >
          <Play className="ml-0.5 size-7" fill="currentColor" aria-hidden />
        </button>
      ) : null}

      {waiting && hasPlayed && !media.error ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" role="status">
          <span className="rounded-full bg-black/60 px-4 py-2 text-sm text-white/90">Loading…</span>
        </div>
      ) : null}

      {media.error ? (
        <div role="alert" className="absolute inset-x-4 top-1/2 mx-auto max-w-sm -translate-y-1/2 rounded-2xl bg-black/80 px-5 py-4 text-center text-sm text-white">
          {media.error}
        </div>
      ) : null}

      {/* Controls */}
      <div
        className={cn(
          "absolute inset-x-0 bottom-0 flex h-[var(--watch-controls-h)] flex-col justify-end bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2 pb-1.5 transition-opacity duration-300 motion-reduce:transition-none sm:px-3",
          !controlsShown && "pointer-events-none opacity-0",
        )}
        onPointerEnter={() => {
          if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
          setControlsShown(true);
        }}
      >
        {!isLive && duration > 0 ? (
          <input
            type="range"
            data-watch-range=""
            aria-label="Seek"
            aria-valuetext={`${formatClock(time)} of ${formatClock(duration)}`}
            min={0}
            max={duration}
            step={1}
            value={Math.min(time, duration)}
            onChange={(event) => {
              const video = videoRef.current;
              if (video) video.currentTime = Number(event.target.value);
            }}
            style={fill(duration ? time / duration : 0)}
            className="-mb-2.5 h-8 w-full px-1"
          />
        ) : null}
        <div className="flex h-12 items-center gap-0.5 sm:gap-1">
          <button type="button" onClick={togglePlay} className={controlButton} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (K)" : "Play (K)"}>
            {playing ? <Pause className="size-5" fill="currentColor" aria-hidden /> : <Play className="size-5" fill="currentColor" aria-hidden />}
          </button>
          <div className="group/volume flex items-center">
            <button
              type="button"
              onClick={toggleMute}
              className={controlButton}
              aria-label={muted ? "Unmute" : "Mute"}
              title={muted ? "Unmute (M)" : "Mute (M)"}
            >
              <VolumeIcon className="size-5" aria-hidden />
            </button>
            <input
              type="range"
              data-watch-range=""
              aria-label="Volume"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(event) => {
                const video = videoRef.current;
                if (!video) return;
                const value = Number(event.target.value);
                video.volume = value;
                video.muted = value === 0;
                if (value > 0) void video.play().catch(() => null);
              }}
              style={fill(muted ? 0 : volume)}
              className="hidden w-20 sm:block"
            />
          </div>

          {isLive ? (
            <button
              type="button"
              onClick={media.jumpToLive}
              disabled={!behind}
              aria-label={behind ? `Live. ${media.secondsBehind} seconds behind. Jump to live` : "Live"}
              className={cn(
                "ml-1 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
                behind ? "bg-white/15 hover:bg-white/25" : "cursor-default",
              )}
            >
              <span aria-hidden className={cn("size-2 rounded-full", behind ? "bg-white/50" : "bg-red-500")} />
              {behind ? "Go live" : "Live"}
            </button>
          ) : (
            <span className="ml-1 text-xs tabular-nums text-white/85 sm:text-sm">
              {formatClock(time)}
              {duration > 0 ? <span className="text-white/60"> / {formatClock(duration)}</span> : null}
            </span>
          )}

          <span className="flex-1" />

          {media.levels.length > 1 ? (
            <WatchMenu
              label="Quality"
              side="top"
              triggerClassName={controlButton}
              trigger={<Settings2 className="size-5" aria-hidden />}
              className="min-w-[160px]"
            >
              {(close) => (
                <>
                  <p className="px-3 pb-1 pt-2 text-xs text-muted-foreground">Quality</p>
                  {[{ index: -1, label: "Auto" }, ...media.levels].map((entry) => (
                    <button
                      key={entry.index}
                      type="button"
                      role="menuitemradio"
                      aria-checked={media.level === entry.index}
                      onClick={() => {
                        media.setLevel(entry.index);
                        close();
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm font-medium hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                    >
                      {entry.label}
                      {media.level === entry.index ? <Check className="size-4" aria-hidden /> : null}
                    </button>
                  ))}
                </>
              )}
            </WatchMenu>
          ) : null}

          {pipSupported ? (
            <button
              type="button"
              onClick={() => void togglePip()}
              className={controlButton}
              aria-label={inPip ? "Exit picture in picture" : "Picture in picture"}
              title={inPip ? "Exit picture in picture" : "Picture in picture"}
            >
              <PictureInPicture2 className="size-5" aria-hidden />
            </button>
          ) : null}

          {fullscreen ? (
            <button
              type="button"
              onClick={onTogglePanel}
              aria-pressed={panelOpen}
              className={cn(controlButton, "w-auto gap-2 px-3 text-sm font-semibold")}
            >
              {panelOpen ? <PanelRightClose className="size-5" aria-hidden /> : <PanelRightOpen className="size-5" aria-hidden />}
              Panel
            </button>
          ) : null}

          {canTheater && !fullscreen ? (
            <button
              type="button"
              onClick={onToggleTheater}
              aria-pressed={theater}
              className={cn(controlButton, "hidden lg:inline-flex")}
              aria-label={theater ? "Default view" : "Theater mode"}
              title={theater ? "Default view (T)" : "Theater mode (T)"}
            >
              <RectangleHorizontal className="size-5" aria-hidden />
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleFullscreen}
            className={controlButton}
            aria-label={fullscreen ? "Exit full screen" : "Full screen"}
            title={fullscreen ? "Exit full screen (F)" : "Full screen (F)"}
          >
            {fullscreen ? <Minimize className="size-5" aria-hidden /> : <Maximize className="size-5" aria-hidden />}
          </button>
        </div>
      </div>
    </div>
  );
}
