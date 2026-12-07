/**
 * Pure URL helpers for the watch page, safe on client and server.
 */

/** A same-origin relative path to return to after sign-in; anything else becomes "/". */
export function safeWatchReturnPath(value: string | null | undefined): string {
  if (!value || typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  try {
    const url = new URL(value, "https://placeholder.invalid");
    if (url.origin !== "https://placeholder.invalid") return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

/**
 * Turns a YouTube watch, live or short link into an embeddable address. Any
 * other host returns null, so the page never frames an arbitrary site.
 */
export function youtubeEmbedUrl(url: string | null): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  let channel: string | null = null;
  if (host === "youtu.be") id = parsed.pathname.slice(1);
  else if (host === "youtube.com") {
    if (parsed.pathname === "/watch") id = parsed.searchParams.get("v");
    else if (parsed.pathname.startsWith("/live/")) id = parsed.pathname.split("/")[2] ?? null;
    else if (parsed.pathname.startsWith("/embed/")) id = parsed.pathname.split("/")[2] ?? null;
    else if (parsed.pathname.startsWith("/channel/")) channel = parsed.pathname.split("/")[2] ?? null;
  }
  if (id && /^[\w-]{6,20}$/.test(id)) {
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
  }
  if (channel && /^UC[\w-]{10,40}$/.test(channel)) {
    return `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel}&autoplay=1&playsinline=1`;
  }
  return null;
}
