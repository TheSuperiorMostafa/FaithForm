import { PublicWatchClient } from "@/components/live-streaming/public-watch-client";
import { PastMessages, type PastMessageLink } from "@/components/watch/past-messages";
import { WatchPage } from "@/components/watch/server/render-watch";
import { readableColorText } from "@/lib/branding/color-contrast";
import { isValidHexColor } from "@/lib/giving/branding";
import type { WebRecording } from "@/lib/stream/web-recordings";
import type { WatchPageData } from "@/lib/watch/types";

import { ResilientImage } from "./resilient-image";

type LegacyProps = {
  slug: string;
  themeKey: string;
  tokens: Record<string, string>;
  churchName: string;
  logoUrl: string | null;
  homeHref: string;
};

/**
 * The older embedded player inside the site's chrome. Only the design
 * preview (/dev-site-preview) still draws it; real sites use the watch page.
 */
function LegacySiteLiveView({ slug, themeKey, tokens, churchName, logoUrl, homeHref }: LegacyProps) {
  return (
    <div className="site-page" data-theme={themeKey} data-layout="live" style={tokens as React.CSSProperties}>
      <div data-site={slug}>
        <nav className="site-nav site-nav-static" aria-label="Site">
          <div className="site-nav-inner">
            <a href={homeHref} className="site-nav-brand">
              {logoUrl ? <ResilientImage src={logoUrl} alt="" className="site-nav-logo" fallback="hide" /> : null}
              <div>
                <div className="site-nav-title">{churchName}</div>
              </div>
            </a>
            <a href={homeHref} className="site-btn site-btn-outline site-live-home">
              <span aria-hidden>←</span> Back to website
            </a>
          </div>
        </nav>
        <main className="site-section site-surface-canvas site-live">
          <div className="site-live-player">
            <PublicWatchClient slug={slug} />
          </div>
        </main>
      </div>
    </div>
  );
}

/**
 * The church website's own watch page (`/live`, `/live/watch/<id>`) and its
 * past messages (`/live/messages`).
 *
 * The same full-window watch page as /live/<slug>, so playback, view counting
 * ("website" source), prayer, giving, notes and reminders behave exactly as
 * there. It takes the site's accent colour and typefaces; surfaces keep the
 * app's light and dark tokens so forms stay legible in both.
 */
export function SiteLiveView(
  props:
    | {
        view: "watch";
        data: WatchPageData;
        tab: string | null | undefined;
        themeKey: string;
        tokens: Record<string, string>;
      }
    | {
        view: "messages";
        churchName: string;
        timeZone: string;
        /** The site's watch page address, e.g. "/live" or "/sites/<slug>/live". */
        watchBasePath: string;
        recordings: WebRecording[];
        /** The site's own video links (Website › Sermons), listed beside recordings. */
        links?: PastMessageLink[];
        /** Where "Back" goes; the watch page unless the visit came from the website. */
        back?: { href: string; label: string };
        themeKey: string;
        tokens: Record<string, string>;
      }
    | LegacyProps,
) {
  if (!("view" in props)) return <LegacySiteLiveView {...props} />;
  const { tokens } = props;
  const style: Record<string, string> = {};
  if (tokens["--site-font-display"]) style["--font-heading"] = tokens["--site-font-display"];
  if (tokens["--site-font-body"]) style["--font-sans"] = tokens["--site-font-body"];
  const siteAccent = tokens["--site-accent"];
  if (isValidHexColor(siteAccent)) {
    style["--watch-accent"] = siteAccent;
    style["--watch-accent-fg"] = readableColorText(siteAccent);
  }

  return (
    <div data-theme={props.themeKey} data-layout="live" style={style as React.CSSProperties} className="font-sans">
      {props.view === "watch" ? (
        <WatchPage data={props.data} tab={props.tab} style={style as React.CSSProperties} />
      ) : (
        <PastMessages
          churchName={props.churchName}
          timeZone={props.timeZone}
          basePath={props.watchBasePath}
          recordings={props.recordings}
          links={props.links}
          back={props.back}
        />
      )}
    </div>
  );
}
