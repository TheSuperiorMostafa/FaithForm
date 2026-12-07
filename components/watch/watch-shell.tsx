"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogIn, RectangleHorizontal, X } from "lucide-react";

import { NotesTab } from "@/components/watch/notes/notes-tab";
import {
  enterElementFullscreen,
  enterVideoFullscreen,
  exitDocumentFullscreen,
  getFullscreenElement,
  subscribeFullscreenChange,
} from "@/lib/stream/fullscreen";
import { useViewTracking } from "@/lib/stream/use-view-tracking";
import { isInFaithFormApp, postToApp } from "@/lib/watch/app-bridge";
import { WATCH_TABS, type WatchPageData, type WatchTab } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

import { formatShortDate, isTypingTarget } from "./format";
import { useLiveStatus, useMediaQuery } from "./hooks";
import { GiveTab } from "./panel/give-tab";
import { PrayTab } from "./panel/pray-tab";
import { ScheduleTab } from "./panel/schedule-tab";
import { TAB_META, WatchTabList, tabId } from "./panel/watch-tabs";
import { WatchPlayer, type StageContent, type WatchPlayerHandle } from "./player/watch-player";
import { SignInDialog, type SignInReason } from "./sign-in-dialog";
import { watchThemeStyle } from "./theme";
import { WatchHeader } from "./watch-header";

const PANEL_ID = "watch-panel";
const TAB_PREFIX = "watch";
const RAIL_PREFIX = "watch-rail";
/** Query parameters that only carry a one-time message to the page. */
const TRANSIENT_PARAMS = [
  "signedIn",
  "signIn",
  "gift",
  "payment_intent",
  "payment_intent_client_secret",
  "setup_intent",
  "setup_intent_client_secret",
  "redirect_status",
];

type ScreenOrientationWithLock = ScreenOrientation & {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
};

function replaceUrl(mutate: (url: URL) => void) {
  const url = new URL(window.location.href);
  mutate(url);
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    // Native history keeps Next's router in sync without refetching the page.
    window.history.replaceState(null, "", next);
  }
}

function LiveBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-1 text-xs font-semibold text-white">
      <span aria-hidden className="size-1.5 rounded-full bg-white" />
      Live
    </span>
  );
}

export type WatchShellProps = {
  data: WatchPageData;
  initialTab: WatchTab;
  /** Google Calendar links built on the server, keyed by service id. */
  googleCalendarLinks: Record<string, string>;
  /** Extra variables on the root, e.g. a church site's fonts. */
  style?: React.CSSProperties;
  className?: string;
};

/**
 * The watch page: header, video on the left, a tabbed panel on the right
 * (below on phones). The page itself never scrolls; only the panel body does.
 */
export function WatchShell({ data, initialTab, googleCalendarLinks, style, className }: WatchShellProps) {
  const router = useRouter();
  const { church, member } = data;
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const live = useLiveStatus(church.slug);

  const [tab, setTab] = useState<WatchTab>(initialTab);
  const [visited, setVisited] = useState<Set<WatchTab>>(() => new Set([initialTab]));
  const [layout, setLayout] = useState<"default" | "theater">("default");
  const [fullscreen, setFullscreen] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [fsPanelOpen, setFsPanelOpen] = useState(false);
  const [inApp, setInApp] = useState(data.embed === "app");
  const [bannerVisible, setBannerVisible] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState<number | null>(null);
  const [gift, setGift] = useState<{ thanked: boolean; failed: boolean }>({ thanked: false, failed: false });
  const [signIn, setSignIn] = useState<{ open: boolean; reason: SignInReason; notice: string | null; next: string }>({
    open: false,
    reason: "general",
    notice: null,
    next: data.basePath,
  });
  const [firstPlay, setFirstPlay] = useState(false);

  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<WatchPlayerHandle>(null);
  const refreshedRef = useRef(false);

  const theater = layout === "theater" && isDesktop;
  const themeStyle = useMemo(() => watchThemeStyle(church), [church]);
  const bannerKey = `faithform:watch-login-banner:${church.slug}`;

  // ---- Toast ---------------------------------------------------------------
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(id);
  }, [toast]);

  // ---- One-time messages in the address, app detection, banner ----------------
  useEffect(() => {
    setInApp(data.embed === "app" || isInFaithFormApp());
    try {
      setBannerVisible(window.localStorage.getItem(bannerKey) !== "dismissed");
    } catch {
      setBannerVisible(true);
    }

    const params = new URL(window.location.href).searchParams;
    if (params.get("signedIn") === "1") setToast("You're logged in.");
    const signInState = params.get("signIn");
    if (signInState === "expired" || signInState === "failed") {
      setSignIn((current) => ({
        ...current,
        open: true,
        reason: "general",
        notice:
          signInState === "expired"
            ? "That sign-in link has expired. Enter your email and we'll send a new one."
            : "We couldn't log you in. Please try again.",
        next: `${window.location.pathname}`,
      }));
    }
    if (params.get("gift") === "thanks") {
      const failed = params.get("redirect_status") === "failed";
      setGift({ thanked: !failed, failed });
      setTab("give");
      setVisited((current) => new Set(current).add("give"));
    }
    if (TRANSIENT_PARAMS.some((key) => params.has(key))) {
      replaceUrl((url) => {
        for (const key of TRANSIENT_PARAMS) url.searchParams.delete(key);
      });
    }
    // Only on first mount: these messages are read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Live status: move to the live service when it starts ------------------
  useEffect(() => {
    if (!live || refreshedRef.current) return;
    if (data.mode === "replay" && !data.recordingId && live.status === "live" && live.playbackUrl) {
      refreshedRef.current = true;
      router.refresh();
    }
  }, [live, data.mode, data.recordingId, router]);

  // A YouTube church never reports "live" here; its service window opens on schedule.
  useEffect(() => {
    if (data.settings.streamSource !== "youtube" || data.mode !== "replay" || data.recordingId) return;
    const next = data.schedule[0];
    if (!next) return;
    const delay = Date.parse(next.startsAt) - 5 * 60_000 - Date.now();
    if (!(delay > 0 && delay < 24 * 60 * 60_000)) return;
    const id = window.setTimeout(() => router.refresh(), delay + 1000);
    return () => window.clearTimeout(id);
  }, [data.settings.streamSource, data.mode, data.recordingId, data.schedule, router]);

  // ---- What the stage shows ------------------------------------------------------
  const stage: StageContent = useMemo(() => {
    const playback = data.playback;
    if (playback.kind === "live") {
      if (playback.source === "youtube") return { kind: "youtube", embedUrl: playback.embedUrl };
      if (live && live.status !== "live") return { kind: "paused-live", ended: live.status === "ended" };
      const url = live?.playbackUrl ?? playback.url;
      return url ? { kind: "video", source: { kind: "live", url }, posterUrl: null } : { kind: "paused-live", ended: false };
    }
    if (playback.kind === "replay") {
      return {
        kind: "video",
        source: { kind: "replay", type: playback.source, url: playback.url },
        posterUrl: playback.posterUrl,
      };
    }
    return { kind: "nothing" };
  }, [data.playback, live]);

  const playingLive = stage.kind === "video" && stage.source.kind === "live";
  const isLiveService = data.mode === "live" && (playingLive || stage.kind === "youtube");

  useViewTracking({
    slug: church.slug,
    kind: playingLive ? "live" : "replay",
    source: data.embed === "app" ? "app" : "website",
    recordingId: playingLive ? undefined : data.recordingId ?? undefined,
    enabled: firstPlay,
  });

  // ---- Tabs ------------------------------------------------------------------
  const selectTab = useCallback((next: WatchTab) => {
    setTab(next);
    setVisited((current) => (current.has(next) ? current : new Set(current).add(next)));
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    replaceUrl((url) => url.searchParams.set("tab", next));
  }, []);

  const onRailSelect = (next: WatchTab) => {
    if (overlayOpen && next === tab) {
      setOverlayOpen(false);
      return;
    }
    selectTab(next);
    setOverlayOpen(true);
  };

  // ---- Sign-in ----------------------------------------------------------------
  const requestSignIn = useCallback(
    (reason: SignInReason) => {
      if (inApp && postToApp({ type: "signIn" })) return;
      const url = new URL(window.location.href);
      for (const key of TRANSIENT_PARAMS) url.searchParams.delete(key);
      const returnTab = reason === "notes" ? "notes" : reason === "remind" ? "schedule" : tab;
      url.searchParams.set("tab", returnTab);
      setSignIn({ open: true, reason, notice: null, next: `${url.pathname}${url.search}` });
    },
    [inApp, tab],
  );

  const signOut = async () => {
    try {
      await fetch("/api/watch/auth/sign-out", { method: "POST" });
    } catch {
      // The refresh below shows whichever state the server has.
    }
    setToast("You're logged out.");
    router.refresh();
  };

  const dismissBanner = () => {
    setBannerVisible(false);
    try {
      window.localStorage.setItem(bannerKey, "dismissed");
    } catch {
      // Private browsing: it stays hidden for this visit.
    }
  };

  // ---- Theater and full screen ---------------------------------------------------
  const toggleTheater = useCallback(() => {
    setLayout((current) => (current === "theater" ? "default" : "theater"));
    setOverlayOpen(false);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (getFullscreenElement()) {
      await exitDocumentFullscreen();
      return;
    }
    const root = bodyRef.current;
    const video = playerRef.current?.video ?? null;
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    const canElement = Boolean(document.fullscreenEnabled || doc.webkitFullscreenEnabled);
    if (root && canElement) {
      try {
        if (await enterElementFullscreen(root)) {
          const orientation = screen.orientation as ScreenOrientationWithLock | undefined;
          if (orientation?.lock && window.matchMedia("(pointer: coarse)").matches) {
            try {
              await orientation.lock("landscape");
            } catch {
              // Not allowed on this device; portrait full screen is fine.
            }
          }
          return;
        }
      } catch {
        // Fall through to the video's own full screen (iPhone).
      }
    }
    if (video) enterVideoFullscreen(video);
  }, []);

  useEffect(
    () =>
      subscribeFullscreenChange(() => {
        const active = getFullscreenElement() === bodyRef.current && bodyRef.current !== null;
        setFullscreen(active);
        if (!active) {
          setFsPanelOpen(false);
          const orientation = screen.orientation as ScreenOrientationWithLock | undefined;
          try {
            orientation?.unlock?.();
          } catch {
            // Nothing was locked.
          }
        }
      }),
    [],
  );

  // ---- Keyboard shortcuts ------------------------------------------------------
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target as HTMLElement | null;
      const onControl = Boolean(target?.closest("button, a, [role='menu'], [role='tablist']"));
      switch (event.key.toLowerCase()) {
        case "t":
          if (!isDesktop || fullscreen) return;
          event.preventDefault();
          toggleTheater();
          break;
        case "f":
          event.preventDefault();
          void toggleFullscreen();
          break;
        case "k":
          event.preventDefault();
          playerRef.current?.togglePlay();
          break;
        case " ":
          if (onControl) return;
          event.preventDefault();
          playerRef.current?.togglePlay();
          break;
        case "m":
          event.preventDefault();
          playerRef.current?.toggleMute();
          break;
        case "escape":
          if (theater && overlayOpen && !fullscreen) {
            event.preventDefault();
            setOverlayOpen(false);
          }
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop, fullscreen, theater, overlayOpen, toggleTheater, toggleFullscreen]);

  // ---- On-screen keyboard: shrink the video so the field stays visible ----------
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const typing = isTypingTarget(document.activeElement);
      const shrunk = viewport.height < window.innerHeight * 0.75;
      const narrow = !window.matchMedia("(min-width: 1024px)").matches;
      setKeyboardHeight(narrow && typing && shrunk ? Math.round(viewport.height) : null);
    };
    viewport.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);

  useEffect(() => {
    // iOS pans the page to the focused field; the shell already fits, so undo it.
    if (keyboardHeight !== null) window.scrollTo(0, 0);
  }, [keyboardHeight]);

  // ---- Render --------------------------------------------------------------------
  const showHeader = data.embed !== "app" && keyboardHeight === null;
  const title = data.sermon?.title ?? (data.mode === "live" ? "Live service" : church.name);
  const subtitle = [
    data.sermon?.speaker,
    data.sermon?.date && data.mode === "replay" ? formatShortDate(data.sermon.date, church.timeZone) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const liveElsewhere = Boolean(data.recordingId) && live?.status === "live";
  const overlayMode = fullscreen ? "fullscreen" : theater ? "theater" : null;

  const renderTab = (which: WatchTab) => {
    switch (which) {
      case "pray":
        return <PrayTab data={data} />;
      case "give":
        return (
          <GiveTab
            data={data}
            inApp={inApp}
            thanked={gift.thanked}
            failed={gift.failed}
            onDismissThanks={() => setGift({ thanked: false, failed: false })}
          />
        );
      case "schedule":
        return (
          <ScheduleTab
            data={data}
            googleCalendarLinks={googleCalendarLinks}
            inApp={inApp}
            onRequestSignIn={() => requestSignIn("remind")}
          />
        );
      case "notes":
        return <NotesTab data={data} onRequestSignIn={() => requestSignIn("notes")} />;
    }
  };

  const panelBase = "grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] bg-card text-card-foreground";
  const panelClass = fullscreen
    ? cn(
        panelBase,
        "absolute right-0 top-0 z-30 w-[min(400px,92vw)] bottom-[var(--watch-controls-h)] rounded-bl-2xl bg-card/90 shadow-2xl backdrop-blur-md",
        "animate-in fade-in slide-in-from-right-4 duration-200 motion-reduce:animate-none",
        !fsPanelOpen && "hidden",
      )
    : theater
      ? cn(
          panelBase,
          "absolute right-14 top-0 z-30 w-[clamp(320px,26vw,420px)] bottom-[var(--watch-controls-h)] rounded-bl-2xl border-l border-border shadow-2xl",
          "animate-in fade-in slide-in-from-right-4 duration-200 motion-reduce:animate-none",
          !overlayOpen && "hidden",
        )
      : cn(panelBase, "min-h-0 flex-1 lg:col-start-2 lg:row-start-1 lg:border-l lg:border-border");

  return (
    <div
      data-watch-shell=""
      style={{ ...themeStyle, ...style, ...(keyboardHeight !== null ? { height: keyboardHeight } : null) }}
      className={cn(
        "grid h-[100dvh] w-full overflow-hidden bg-background text-foreground",
        showHeader ? "grid-rows-[52px_minmax(0,1fr)] lg:grid-rows-[64px_minmax(0,1fr)]" : "grid-rows-[minmax(0,1fr)]",
        className,
      )}
    >
      {showHeader ? (
        <WatchHeader
          data={data}
          inApp={inApp}
          onSignIn={() => requestSignIn("general")}
          onSignOut={() => void signOut()}
        />
      ) : null}

      <div
        ref={bodyRef}
        className={cn(
          "relative min-h-0 min-w-0",
          fullscreen
            ? "block size-full bg-black"
            : cn(
                "flex flex-col lg:grid lg:grid-rows-[minmax(0,1fr)]",
                theater
                  ? "lg:grid-cols-[minmax(0,1fr)_56px]"
                  : "lg:grid-cols-[minmax(0,1fr)_clamp(340px,26vw,440px)]",
              ),
        )}
      >
        {/* Video column */}
        <section
          aria-label="Video"
          className={cn(
            "flex min-h-0 min-w-0 flex-col bg-black",
            fullscreen ? "absolute inset-0" : "relative shrink-0 lg:col-start-1 lg:row-start-1 lg:shrink",
          )}
        >
          <div
            className={cn(
              "relative w-full min-h-0",
              fullscreen
                ? "flex-1"
                : keyboardHeight !== null
                  ? ""
                  : "aspect-video max-h-[56dvh] lg:aspect-auto lg:max-h-none lg:flex-1",
            )}
            style={keyboardHeight !== null && !fullscreen ? { height: Math.round(keyboardHeight * 0.3) } : undefined}
          >
            <WatchPlayer
              ref={playerRef}
              content={stage}
              title={title}
              churchName={church.name}
              logoUrl={church.logoUrl}
              nextService={data.schedule[0] ?? null}
              pastMessagesHref={data.links.pastMessagesHref}
              theater={theater}
              fullscreen={fullscreen}
              canTheater={isDesktop}
              panelOpen={fsPanelOpen}
              onToggleTheater={toggleTheater}
              onToggleFullscreen={() => void toggleFullscreen()}
              onTogglePanel={() => setFsPanelOpen((open) => !open)}
              onShowSchedule={() => {
                selectTab("schedule");
                if (theater) setOverlayOpen(true);
                if (fullscreen) setFsPanelOpen(true);
              }}
              onFirstPlay={() => setFirstPlay(true)}
            />
          </div>

          {/* Wide screens: what's playing, under the video. */}
          {!fullscreen && !theater ? (
            <div className="hidden h-[72px] shrink-0 items-center justify-between gap-4 bg-background px-6 lg:flex">
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-3">
                  <h1 className="truncate font-heading text-lg font-semibold leading-tight">{title}</h1>
                  {isLiveService ? <LiveBadge /> : null}
                </div>
                {subtitle ? <p className="mt-0.5 truncate text-sm text-muted-foreground">{subtitle}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {liveElsewhere ? (
                  <Link
                    href={data.basePath}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span aria-hidden className="size-1.5 rounded-full bg-red-600" />
                    Live now · Watch
                  </Link>
                ) : null}
                {stage.kind === "youtube" && isDesktop ? (
                  <button
                    type="button"
                    onClick={toggleTheater}
                    aria-pressed={theater}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RectangleHorizontal className="size-4" aria-hidden />
                    Theater
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Phones: a compact title row. */}
          {!fullscreen && keyboardHeight === null ? (
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4 py-2.5 lg:hidden">
              <div className="min-w-0">
                <h1 className="truncate font-heading text-base font-semibold leading-tight">{title}</h1>
                {subtitle ? <p className="truncate text-xs text-muted-foreground">{subtitle}</p> : null}
              </div>
              {isLiveService ? (
                <LiveBadge />
              ) : liveElsewhere ? (
                <Link
                  href={data.basePath}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold hover:bg-muted"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-red-600" />
                  Live now
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* Theater: a narrow rail of tabs. */}
        {theater && !fullscreen ? (
          <nav aria-label="Service panel" className="hidden border-l border-border bg-card lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col">
            <WatchTabList
              variant="rail"
              active={tab}
              expanded={overlayOpen}
              onSelect={onRailSelect}
              idPrefix={RAIL_PREFIX}
              panelId={PANEL_ID}
            />
          </nav>
        ) : null}

        {/* The panel. One instance in every layout, so what's typed is never lost. */}
        <aside aria-label="Service panel" className={panelClass}>
          <div className="min-w-0">
            {overlayMode ? (
              <div className="flex items-center justify-between gap-3 border-b border-border py-1.5 pl-5 pr-2">
                <h2 className="font-heading text-base font-semibold">{TAB_META[tab].heading}</h2>
                <button
                  type="button"
                  onClick={() => (fullscreen ? setFsPanelOpen(false) : setOverlayOpen(false))}
                  aria-label="Close panel"
                  className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-5" aria-hidden />
                </button>
              </div>
            ) : null}
            {!member && bannerVisible && !overlayMode && keyboardHeight === null ? (
              <div className="mx-3 mt-3 flex items-center gap-2 rounded-xl border border-border bg-background py-1.5 pl-4 pr-1.5 sm:mx-4">
                <p className="min-w-0 flex-1 text-sm leading-snug">
                  Log in to experience the best of {church.name}
                </p>
                <button
                  type="button"
                  onClick={() => requestSignIn("general")}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[var(--watch-accent-ink)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <LogIn className="size-4" aria-hidden />
                  Log in
                </button>
                <button
                  type="button"
                  onClick={dismissBanner}
                  aria-label="Dismiss"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            ) : null}
          </div>

          <div
            ref={scrollRef}
            data-watch-scroll=""
            id={PANEL_ID}
            role="tabpanel"
            aria-labelledby={tabId(TAB_PREFIX, tab)}
            tabIndex={0}
            className="relative min-h-0 overflow-y-auto overflow-x-hidden px-4 py-5 focus-visible:outline-none sm:px-5"
          >
            {WATCH_TABS.map((which) =>
              visited.has(which) ? (
                <div key={which} hidden={which !== tab}>
                  {which !== "notes" && !overlayMode ? (
                    <h2 className="mb-4 font-heading text-lg font-semibold">{TAB_META[which].heading}</h2>
                  ) : which === "notes" ? (
                    <h2 className="sr-only">{TAB_META.notes.heading}</h2>
                  ) : null}
                  {renderTab(which)}
                </div>
              ) : null,
            )}
          </div>

          <WatchTabList
            variant="bar"
            active={tab}
            onSelect={selectTab}
            idPrefix={TAB_PREFIX}
            panelId={PANEL_ID}
            className={cn(
              "border-t border-border bg-card",
              "h-[calc(64px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] lg:h-[72px] lg:pb-0",
              fullscreen && "h-16 bg-transparent pb-0 lg:h-16",
              theater && !fullscreen && "hidden",
              keyboardHeight !== null && "hidden",
            )}
          />
        </aside>
      </div>

      <SignInDialog
        open={signIn.open}
        onOpenChange={(open) => setSignIn((current) => ({ ...current, open }))}
        reason={signIn.reason}
        churchName={church.name}
        nextPath={signIn.next}
        oauthProviders={data.oauthProviders}
        notice={signIn.notice}
        themeStyle={themeStyle}
      />

      {toast ? (
        <div
          role="status"
          className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4 animate-in fade-in slide-in-from-top-2 duration-200 motion-reduce:animate-none"
        >
          <p className="rounded-full bg-foreground px-4 py-2.5 text-sm font-medium text-background shadow-card-hover">
            {toast}
          </p>
        </div>
      ) : null}
    </div>
  );
}
