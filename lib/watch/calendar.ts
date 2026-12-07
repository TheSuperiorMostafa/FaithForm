import type { WatchServiceItem } from "@/lib/watch/types";

/**
 * Calendar files and links for one service. Pure, so the watch page can
 * build the Google link in the browser too.
 */

/** Services have no stored end time; an hour and a half covers most. */
export const DEFAULT_SERVICE_MINUTES = 90;

function icsStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/** RFC 5545 text escaping, then folding at 75 octets. */
function icsText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

function fold(line: string): string {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join("\r\n");
}

/** One service as a calendar file. Times are UTC, so every calendar app agrees. */
export function buildServiceIcs(input: {
  service: WatchServiceItem;
  churchName: string;
  watchUrl: string;
  now?: Date;
}): string {
  const start = input.service.startsAt;
  const end = new Date(Date.parse(start) + DEFAULT_SERVICE_MINUTES * 60_000).toISOString();
  const description = [input.service.description, `Watch online: ${input.watchUrl}`]
    .filter(Boolean)
    .join("\n\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FaithForm//Watch//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${input.service.id}@watch.faithform.io`,
    `DTSTAMP:${icsStamp((input.now ?? new Date()).toISOString())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(`${input.service.title} · ${input.churchName}`)}`,
    `DESCRIPTION:${icsText(description)}`,
    `URL:${icsText(input.watchUrl)}`,
    `LOCATION:${icsText(input.watchUrl)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(input.service.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** A Google Calendar "add event" link for one service. */
export function googleCalendarUrl(input: {
  service: WatchServiceItem;
  churchName: string;
  watchUrl: string;
}): string {
  const start = input.service.startsAt;
  const end = new Date(Date.parse(start) + DEFAULT_SERVICE_MINUTES * 60_000).toISOString();
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${input.service.title} · ${input.churchName}`,
    dates: `${icsStamp(start)}/${icsStamp(end)}`,
    details: [input.service.description, `Watch online: ${input.watchUrl}`].filter(Boolean).join("\n\n"),
    location: input.watchUrl,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
