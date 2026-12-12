import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getChurchAuth } from "@/lib/auth/church";
import { canAccessFeature, getFeatureAccess } from "@/lib/features/access";
import { DEFAULT_PRODUCTION_SITE_URL } from "@/lib/site-url";
import { availableWebsitePaths, canViewChurchSitePage, filterUnavailableSiteLinks, rewriteSiteNavigation } from "@/lib/sites/public-navigation";
import { isPlatformSiteHost } from "@/lib/sites/tenant";
import { churchSiteIcons } from "@/lib/sites/icons";

import { PageRenderer } from "@/components/sites/PageRenderer";
import { BACK_TO_WEBSITE } from "@/components/watch/past-messages";
import { isChurchFeatureEnabled } from "@/lib/features/access";
import {
  composeWebsiteSections,
  normalizeSitePath,
  parseSiteLayoutMode,
  websiteSupportingPaths,
  websitePageDefForPath,
} from "@/lib/sites/layout-mode";
import { formatCityLine, formatServiceTime } from "@/lib/sites/format";
import { getSiteBundle, getSiteNavigationPages } from "@/lib/sites/queries";
import { canPreviewDraftSite } from "@/lib/sites/preview-access";
import { SECTION_REGISTRY } from "@/lib/sites/registry";
import { resolvePage, resolveTokens } from "@/lib/sites/resolve";
import { SiteLiveBanner } from "@/components/sites/live-banner";
import { siteLiveHref } from "@/lib/sites/live-banner";
import { getSiteLiveStatus } from "@/lib/sites/live-status";
import { getChurchBySlug } from "@/lib/queries/giving";
import { ALL_WEB_RECORDINGS_LIMIT, getWebRecording, listWebRecordings } from "@/lib/stream/web-recordings";
import { siteMediaLinksBesideRecordings } from "@/lib/sites/sermon-media";

type PageProps = {
  params: Promise<{ slug: string; path?: string[] }>;
  searchParams: Promise<{ preview?: string; tab?: string; embed?: string; from?: string }>;
};

/**
 * The church website.
 *
 * Reachable two ways: rewritten here by middleware from the church's own
 * hostname, and directly at /sites/<slug>/… on the app domain. The second is
 * what makes an unpublished site previewable before it has a domain pointed
 * at it.
 *
 * Landing mode only serves `/` (hash tabs on one scroll). Website mode also
 * serves `/about`, `/visit`, and the other section pages; each subpage pulls
 * nav/footer chrome from the home page at render time.
 */
export const dynamic = "force-dynamic";

async function loadPage(slug: string, path: string) {
  const home = await getSiteBundle(slug, "/");
  if (!home) return null;

  const layoutMode = parseSiteLayoutMode(home.settings?.layoutMode);

  // Landing sites are one page. A path like /about is not part of that model.
  if (layoutMode === "landing" && path !== "/") {
    return null;
  }

  if (path === "/") {
    return { bundle: home, sections: home.sections, layoutMode, homeStatus: home.page.status };
  }

  const page = await getSiteBundle(slug, path);
  if (!page) return null;
  const primaryType = websitePageDefForPath(path)?.type;
  if (primaryType && !page.sections.some(section => section.type === primaryType && section.isVisible)) return null;

  return {
    bundle: page,
    sections: composeWebsiteSections({
      path,
      homeSections: home.sections,
      pageSections: page.sections,
    }),
    layoutMode,
    homeStatus: home.page.status,
    sectionPageIds: Object.fromEntries(home.sections.map(section => [section.id, home.page.id])),
  };
}

async function canReadPage(loaded: NonNullable<Awaited<ReturnType<typeof loadPage>>>, previewRequested: boolean) {
  let previewAuthorized = false;
  if (previewRequested) {
    const auth = await getChurchAuth();
    previewAuthorized = canPreviewDraftSite(loaded.bundle.churchId, auth) && canAccessFeature(await getFeatureAccess(), "website");
  }
  return canViewChurchSitePage({
    previewRequested, previewAuthorized,
    published: loaded.bundle.settings?.isPublished === true,
    homeStatus: loaded.homeStatus, pageStatus: loaded.bundle.page.status,
  });
}

/** The site's own watch page. Served in both layout modes, gated like the home page. */
const LIVE_PATH = "/live";

/** Where the sermon section's "Show all" goes: every message, on its own page. */
const ALL_MESSAGES_PATH = `${LIVE_PATH}/messages`;
/** Marks a visit from the website (not the watch page), so "Back" returns there. */
const FROM_WEBSITE = "website";

/** `/live`, its past messages, and one past message. */
type LiveRoute = { kind: "watch" } | { kind: "messages" } | { kind: "recording"; id: string };

function parseLiveRoute(path: string): LiveRoute | null {
  if (path === LIVE_PATH) return { kind: "watch" };
  if (path === `${LIVE_PATH}/messages`) return { kind: "messages" };
  const match = /^\/live\/watch\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(path);
  return match ? { kind: "recording", id: match[1].toLowerCase() } : null;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { slug, path: pathSegments } = await params;
  const path = normalizeSitePath(pathSegments);
  const liveRoute = parseLiveRoute(path);
  const loaded = await loadPage(slug, liveRoute ? "/" : path);
  if (!loaded) return { title: "Not found" };

  const { bundle } = loaded;
  const query = await searchParams;
  if (!(await canReadPage(loaded, query.preview === "1"))) return { title: "Not found", robots: { index: false, follow: false } };

  // Matches the page's own check, so a disabled site does not leak the church's
  // name and description through the tab title of a 404.
  if (!(await isChurchFeatureEnabled(bundle.churchId, "website"))) {
    return { title: "Not found", robots: { index: false, follow: false } };
  }

  let recordingTitle: string | null = null;
  let recordingUnlisted = false;
  if (liveRoute?.kind === "recording") {
    const found = await getWebRecording(slug, liveRoute.id);
    if (!found) return { title: "Not found", robots: { index: false, follow: false } };
    recordingTitle = found.recording.title;
    // Unlisted means "not advertised": reachable by link, but never indexed.
    recordingUnlisted = !found.recording.listed;
  }

  const title =
    liveRoute?.kind === "watch"
      ? `Watch live · ${bundle.profile.name}`
      : liveRoute?.kind === "messages"
      ? `Past messages · ${bundle.profile.name}`
      : recordingTitle
      ? `${recordingTitle} · ${bundle.profile.name}`
      : path === "/"
      ? bundle.page.title?.trim() || bundle.profile.name
      : [bundle.page.title?.trim(), bundle.profile.name].filter(Boolean).join(" · ") ||
        bundle.profile.name;
  const description =
    bundle.page.metaDescription?.trim() ||
    bundle.profile.tagline ||
    bundle.profile.description ||
    undefined;

  return {
    title,
    description,
    icons: churchSiteIcons(bundle.profile, {
      basePath: isPlatformSiteHost((await headers()).get("host") ?? "") ? `/sites/${encodeURIComponent(slug)}` : "",
      churchId: bundle.churchId,
    }),
    openGraph: {
      title,
      description,
      images: bundle.profile.coverImageUrl
        ? [bundle.profile.coverImageUrl]
        : undefined,
    },
    // An unpublished site is still reachable at its preview URL, so it has to
    // tell crawlers to stay away rather than relying on obscurity.
    robots: query.preview === "1" || !bundle.settings?.isPublished || recordingUnlisted ? { index: false, follow: false } : undefined,
  };
}

export default async function ChurchSitePage({ params, searchParams }: PageProps) {
  const [{ slug, path: pathSegments }, query] = await Promise.all([params, searchParams]);
  const path = normalizeSitePath(pathSegments);
  const liveRoute = parseLiveRoute(path);
  const loaded = await loadPage(slug, liveRoute ? "/" : path);
  if (!loaded) notFound();

  const { bundle, sections } = loaded;

  // Turning Website off in the control center takes the public site down, not
  // just the church's editor. A feature that is "disabled" while still serving
  // visitors on a custom domain is not disabled, and the control center says
  // it is — so this is where that promise is kept. Preview does not bypass it:
  // an off feature is off for everyone.
  if (!(await isChurchFeatureEnabled(bundle.churchId, "website"))) {
    notFound();
  }

  const isPreview = query.preview === "1";
  if (!(await canReadPage(loaded, isPreview))) notFound();

  if (liveRoute) {
    // Live streaming switched off in the control center means no watch page.
    // The full list of messages still opens from the website's sermon section,
    // with the site's own video links only.
    const liveEnabled = await isChurchFeatureEnabled(bundle.churchId, "live_stream");
    if (!liveEnabled && liveRoute.kind !== "messages") notFound();
    const liveHost = (await headers()).get("host") ?? new URL(DEFAULT_PRODUCTION_SITE_URL).host;
    const liveBasePath = isPlatformSiteHost(liveHost) ? `/sites/${encodeURIComponent(slug)}` : "";
    const watchBasePath = `${liveBasePath}${LIVE_PATH}`;
    const themeKey = bundle.theme.key;
    const tokens = resolveTokens(bundle.theme, bundle.settings, bundle.overrides.find((row) => row.scope === "church") ?? null);
    // Loaded only for /live paths: the watch page is server-only code that the
    // rest of the site (and its route tests) never needs.
    const { SiteLiveView } = await import("@/components/sites/site-live-view");

    if (liveRoute.kind === "messages") {
      const church = await getChurchBySlug(slug);
      if (!church) notFound();
      // Loaded here, like the watch page below: only the full list needs it.
      const { getSiteMediaForChurch } = await import("@/lib/sites/queries");
      const [recordings, siteLinks] = await Promise.all([
        liveEnabled ? listWebRecordings(church.slug, ALL_WEB_RECORDINGS_LIMIT) : Promise.resolve([]),
        // A failed read of the site's links still shows the recordings.
        getSiteMediaForChurch(bundle.churchId).catch(() => []),
      ]);
      const links = siteMediaLinksBesideRecordings({
        slug: church.slug,
        links: siteLinks,
        recordingIds: recordings.map((recording) => recording.id),
      });
      if (!liveEnabled && links.length === 0) notFound();
      const websiteHref = `${liveBasePath || "/"}${isPreview ? "?preview=1" : ""}`;
      const back =
        query.from === FROM_WEBSITE || !liveEnabled
          ? { href: websiteHref, label: BACK_TO_WEBSITE }
          : undefined;
      return (
        <SiteLiveView
          view="messages"
          churchName={bundle.profile.name}
          timeZone={church.timeZone ?? "America/New_York"}
          watchBasePath={watchBasePath}
          recordings={recordings}
          links={links}
          back={back}
          themeKey={themeKey}
          tokens={tokens}
        />
      );
    }

    const { getWatchPageData } = await import("@/lib/watch/page-data");
    const data = await getWatchPageData({
      slug,
      recordingId: liveRoute.kind === "recording" ? liveRoute.id : null,
      basePath: watchBasePath,
      embed: query.embed === "app" ? "app" : null,
      websiteHref: liveBasePath || "/",
    });
    if (!data) notFound();
    // A one-page (landing) site has no /visit page to send newcomers to.
    if (loaded.layoutMode !== "website") data.links.newHereHref = null;
    return <SiteLiveView view="watch" data={data} tab={query.tab} themeKey={themeKey} tokens={tokens} />;
  }

  const page = resolvePage({
    page: bundle.page,
    theme: bundle.theme,
    settings: bundle.settings,
    sections,
    overrides: bundle.overrides,
    profile: bundle.profile,
    registry: SECTION_REGISTRY,
    sectionPageIds: "sectionPageIds" in loaded ? loaded.sectionPageIds : undefined,
  });

  if (loaded.layoutMode === "website") {
    // Resolve each page in its own override context so churches' hand edits
    // survive when that content also supports another page.
    const supporting = await Promise.all(websiteSupportingPaths(path).map(async (relatedPath) => {
      const related = await getSiteBundle(slug, relatedPath);
      if (!related || (related.page.status !== "published" && !isPreview)) return [];
      return resolvePage({
        page: related.page,
        theme: related.theme,
        settings: related.settings,
        sections: related.sections,
        overrides: related.overrides,
        profile: related.profile,
        registry: SECTION_REGISTRY,
      }).sections.filter((section) => section.type === websitePageDefForPath(relatedPath)?.type);
    }));
    const present = new Set(page.sections.map((section) => section.type));
    const extra = supporting.flat().filter((section) => !present.has(section.type));
    const footerIndex = page.sections.findIndex((section) => section.type === "contact_band" || section.type === "footer_map");
    page.sections.splice(footerIndex < 0 ? page.sections.length : footerIndex, 0, ...extra);
  }

  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? new URL(DEFAULT_PRODUCTION_SITE_URL).host;
  const basePath = isPlatformSiteHost(host) ? `/sites/${encodeURIComponent(slug)}` : "";
  const availablePaths = loaded.layoutMode === "website"
    ? availableWebsitePaths(await getSiteNavigationPages(bundle.churchId), isPreview)
    : undefined;
  const availableAnchors = loaded.layoutMode === "landing"
    ? page.sections.flatMap(section => [section.ctx.anchor,
        ...(section.type === "visit_cta" && (section.content.form as { enabled?: boolean } | undefined)?.enabled ? [`${section.ctx.anchor}-form`] : []),
      ])
    : undefined;
  page.sections = page.sections.map((section) => ({
    ...section,
    content: {
      ...rewriteSiteNavigation(filterUnavailableSiteLinks(section.content, { slug, availablePaths, availableAnchors }), { slug, basePath, preview: isPreview }) as Record<string, unknown>,
      ...(section.type === "site_nav" ? { homeHref: `${basePath || "/"}${isPreview ? "?preview=1" : ""}` } : {}),
      ...(section.type === "sermon_feed"
        ? {
            allHref: `${basePath}${ALL_MESSAGES_PATH}?${new URLSearchParams({
              from: FROM_WEBSITE,
              ...(isPreview ? { preview: "1" } : {}),
            }).toString()}`,
          }
        : {}),
    },
  }));

  const liveStatus = await getSiteLiveStatus(bundle.churchId);
  const liveBanner = (
    <SiteLiveBanner
      slug={slug}
      churchName={bundle.profile.name}
      href={siteLiveHref(basePath, isPreview)}
      initial={liveStatus}
    />
  );

  return <PageRenderer page={page} liveBanner={liveBanner} website={loaded.layoutMode === "website" ? {
    path,
    basePath,
    churchName: bundle.profile.name,
    coverImageUrl: bundle.profile.coverImageUrl,
    location: [bundle.profile.address, formatCityLine(bundle.profile.city, bundle.profile.state, bundle.profile.zip)].filter(Boolean).join(", "),
    serviceTimes: bundle.profile.serviceTimes.flatMap((time) => {
      const clock = formatServiceTime(time.startTime);
      return clock ? [`${time.label} · ${clock}`] : [];
    }),
    previewSlug: isPreview ? slug : undefined,
  } : undefined} />;
}
