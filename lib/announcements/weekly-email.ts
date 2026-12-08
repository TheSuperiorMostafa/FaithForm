import { buildEmailDocument, createEmailGoogleDoc } from "@/lib/announcements/email-document";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  renderAnnouncementEmail,
  type WeeklyEmailEvent,
} from "@/lib/email/announcement-template";
import { loadAttachmentsForSend } from "@/lib/announcements/attachments";
import {
  claimWeeklyDraft,
  completeWeeklyDraft,
  markWeeklyDraftUncertain,
} from "@/lib/announcements/draft-claim";
import {
  createWeeklyEmailDraft,
  NO_WEEKLY_EMAIL_CHANNEL_MESSAGE,
  resolveWeeklyEmailChannel,
  selectWeeklyDraftChurchIds,
  WEEKLY_EMAIL_SWITCHED_OFF_MESSAGE,
  type WeeklyEmailChannel,
} from "@/lib/announcements/email-delivery";
import { listEmailQueue } from "@/lib/announcements/email-queue";
import {
  requireChurchFeatureEmailEnabled,
} from "@/lib/features/access";
import { listChurchCalendarEvents } from "@/lib/integrations/calendar";
import { ICloudMailError } from "@/lib/integrations/icloud-mail";
import type { CalendarEventPreview } from "@/lib/integrations/types";
import { getAnnouncementEmailSettings } from "@/lib/queries/announcement-email-settings";
import type { AnnouncementRow } from "@/lib/queries/announcements";
import { readAllById } from "@/lib/queries/paged-read";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getWeeklyEmailWindowInTimeZone,
  getZonedWeekday,
} from "@/lib/utils/calendar";

/**
 * How far ahead an event can be and still be added to this week's email.
 * Comfortably past the "let people know a fortnight early" case.
 */
export const QUEUE_HORIZON_DAYS = 56;

export type WeeklyQueueItem = CalendarEventPreview & {
  announcementId?: string;
  published: boolean;
  includeInWeeklyEmail: boolean;
  skippedReason?: "past";
};

function eventHasPassed(event: CalendarEventPreview, now: Date): boolean {
  const end = event.endAt ? new Date(event.endAt) : new Date(event.startAt);
  return end.getTime() < now.getTime();
}

function eventStartsInFuture(event: CalendarEventPreview, now: Date): boolean {
  return new Date(event.startAt).getTime() >= now.getTime();
}

/**
 * The events a church can put in this week's email.
 *
 * Deliberately not limited to one week: an event a fortnight out is exactly
 * the sort of thing that needs announcing now. The email is read out on the
 * coming Sunday, so anything from that Sunday onward is offered (nothing
 * earlier in the drafting week), and `queuedEventIds` says which have actually
 * been added.
 */
export function buildWeeklyAnnouncementQueue(
  events: CalendarEventPreview[],
  publishedByGoogleId: Record<string, AnnouncementRow>,
  now: Date = new Date(),
  timeZone?: string | null,
  queuedEventIds: Set<string> = new Set(),
): WeeklyQueueItem[] {
  const { announceFromISO } = getWeeklyEmailWindowInTimeZone(now, timeZone);
  const announceFromMs = new Date(announceFromISO).getTime();

  return events
    .filter((event) => new Date(event.startAt).getTime() >= announceFromMs)
    .sort(
      (a, b) =>
        new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
    )
    .map((event) => {
      const publishedRow = publishedByGoogleId[event.googleEventId];
      const published = Boolean(publishedRow);
      const passed = eventHasPassed(event, now);

      // Membership of the email is now an explicit choice, not a side effect of
      // the date. `push_to_team` still counts so events queued the old way — by
      // verifying them with the team toggle on — are not silently dropped.
      const includeInWeeklyEmail =
        !passed &&
        (queuedEventIds.has(event.googleEventId) ||
          Boolean(publishedRow?.push_to_team));

      return {
        ...event,
        announcementId: publishedRow?.id,
        published,
        includeInWeeklyEmail,
        skippedReason: passed ? "past" : undefined,
      };
    });
}

export function weeklyQueueToEmailEvents(
  queue: WeeklyQueueItem[],
  publishedByGoogleId: Record<string, AnnouncementRow>,
): WeeklyEmailEvent[] {
  return queue
    .filter((item) => item.includeInWeeklyEmail)
    .map((item) => {
      const published = publishedByGoogleId[item.googleEventId];
      return {
        title: published?.title ?? item.title,
        location: published?.event_location ?? item.location,
        startAt: published?.start_at ?? item.startAt,
        endAt: published?.end_at ?? item.endAt,
        // Whether it is an all-day entry is the calendar's to say, not the
        // announcement row's: the row stores only the instants.
        allDay: item.allDay,
        notes: published?.body?.trim() || undefined,
      };
    });
}

/**
 * An announcement posted from the composer without a calendar event.
 *
 * `undated` is an announcement that is not about an event at all ("Office
 * closed", "Pray for the Smiths"): saved with no `event_date`.
 */
export type StandaloneEmailRow = {
  title: string;
  body: string | null;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
  event_location: string | null;
  push_to_team: boolean;
  published_at: string | null;
  undated: boolean;
};

const WEEK_MS = 7 * 86_400_000;

/**
 * Whether an announcement with no calendar event belongs in this week's email.
 *
 * It must have been sent to the email. One about an event is in while the
 * event is still to come and falls on or after `announceFromISO` (the Sunday
 * the email is read out), the same rule the calendar's events follow. One
 * that is not about an event is in when it was posted since the start of the
 * previous week, so something posted on Thursday still reaches Monday's email
 * and then drops out a week later.
 */
export function standaloneBelongsInWeeklyEmail(
  row: StandaloneEmailRow,
  now: Date,
  weekStartISO: string,
  announceFromISO?: string,
): boolean {
  if (!row.push_to_team) return false;
  if (row.undated) {
    if (!row.published_at) return false;
    const since = new Date(weekStartISO).getTime() - WEEK_MS;
    return new Date(row.published_at).getTime() >= since;
  }
  const from = Math.max(
    now.getTime(),
    announceFromISO ? new Date(announceFromISO).getTime() : 0,
  );
  return new Date(row.start_at).getTime() >= from;
}

export function standaloneToEmailEvents(
  rows: StandaloneEmailRow[],
  now: Date,
  weekStartISO: string,
  announceFromISO?: string,
): WeeklyEmailEvent[] {
  return rows
    .filter((row) =>
      standaloneBelongsInWeeklyEmail(row, now, weekStartISO, announceFromISO),
    )
    .map((row) => ({
      title: row.title,
      location: row.event_location ?? "",
      startAt: row.start_at,
      endAt: row.end_at,
      allDay: row.all_day,
      undated: row.undated,
      notes: row.body?.trim() || undefined,
    }));
}

/**
 * The published announcements with no calendar event that were sent to the
 * weekly email. A database without 0066 has no `all_day`; the read is retried
 * without it rather than leaving these out.
 */
export async function listStandaloneEmailRows(
  churchId: string,
  supabase: SupabaseClient,
): Promise<StandaloneEmailRow[]> {
  let rows: (Record<string, unknown> & { id: string })[];
  try {
    rows = await readAllById<Record<string, unknown> & { id: string }>(
      async (afterId, includeCount, pageSize) => {
        const select = (columns: string) => {
          let query = supabase
            .from("announcements")
            .select(columns, { count: includeCount ? "exact" : undefined })
            .eq("church_id", churchId)
            .eq("status", "published")
            .eq("push_to_team", true)
            .is("google_event_id", null)
            .order("id")
            .limit(pageSize);
          if (afterId) query = query.gt("id", afterId);
          return query;
        };
        let result = await select(
          "id, title, event_title, body, notes, start_at, end_at, all_day, event_location, push_to_team, published_at, event_date",
        );
        if (result.error && /all_day/i.test(result.error.message)) {
          result = await select(
            "id, title, event_title, body, notes, start_at, end_at, event_location, push_to_team, published_at, event_date",
          );
        }
        return {
          data: result.data as (Record<string, unknown> & { id: string })[] | null,
          error: result.error,
          count: result.count,
        };
      },
      { label: "weekly announcements" },
    );
  } catch (error) {
    console.error("[weekly-email] standalone announcements read failed:", error);
    throw new Error("Weekly announcements read failed");
  }

  return rows
    .filter((row) => row.start_at)
    .map((row) => ({
      title: (row.title as string) || (row.event_title as string) || "",
      body: (row.body as string | null) || (row.notes as string | null) || null,
      start_at: row.start_at as string,
      end_at: (row.end_at as string | null) ?? null,
      all_day: Boolean(row.all_day),
      event_location: (row.event_location as string | null) ?? null,
      push_to_team: Boolean(row.push_to_team),
      published_at: (row.published_at as string | null) ?? null,
      undated: !row.event_date,
    }));
}

export type WeeklyDraftResult =
  | {
      ok: true;
      draftId: string;
      draftUrl: string;
      /** The mailbox the draft was made in. */
      provider: WeeklyEmailChannel;
      eventCount: number;
      documentUrl?: string;
      documentWarning?: string;
      skipped: boolean;
      reason?: string;
    }
  | { ok: false; error: string; skipped?: boolean; reason?: string };

/**
 * What a church is told when its mailbox would not take the draft.
 *
 * Only the message is ever read from a Gmail error: googleapis errors carry
 * the request they failed on, OAuth bearer token included.
 */
function draftFailureMessage(channel: WeeklyEmailChannel, err: unknown): string {
  if (err instanceof ICloudMailError) return err.message;

  const detail = err instanceof Error ? err.message : "";
  console.error(`[weekly-email] ${channel} draft failed:`, detail || err);

  // The detail stays in the log. What Google said is not something a church
  // can act on, and it can carry technical text.
  if (channel === "icloud") {
    return "iCloud Mail did not confirm this week's draft. Check iCloud Mail drafts before trying again, then contact FaithForm support.";
  }
  return "Gmail did not confirm this week's draft. Check Gmail drafts before trying again, then contact FaithForm support.";
}

/**
 * Makes this week's announcement email as a draft, in Gmail or iCloud Mail.
 *
 * The name is from when Gmail was the only mailbox, and callers know it by
 * that name. Which mailbox it uses is `resolveWeeklyEmailChannel`'s call.
 */
export async function createWeeklyAnnouncementGmailDraft(
  churchId: string,
  options?: {
    force?: boolean;
    now?: Date;
    supabase?: SupabaseClient;
  },
): Promise<WeeklyDraftResult> {
  const supabase = options?.supabase ?? createAdminClient();
  const now = options?.now ?? new Date();

  // A platform admin can switch a church's announcement email off without
  // switching announcements off. That stops the email being made by hand as
  // well as by the Monday run.
  if (!(await requireChurchFeatureEmailEnabled(churchId, "announcements"))) {
    return {
      ok: false,
      skipped: true,
      reason: "email_switched_off",
      error: WEEKLY_EMAIL_SWITCHED_OFF_MESSAGE,
    };
  }

  const { data: church } = await supabase
    .from("churches")
    .select("name, timezone")
    .eq("id", churchId)
    .maybeSingle();

  const churchName = (church?.name as string | undefined)?.trim() || "Your church";
  const timeZone = (church?.timezone as string | undefined) ?? null;

  // The week (and its idempotency key) is anchored to the church's timezone,
  // not the server's — cron runs execute in UTC. Its label and cut-off are the
  // coming Sunday's week, when the email is read out.
  const week = getWeeklyEmailWindowInTimeZone(now, timeZone);

  // The draft is only made when an admin clicks "Create draft", so the old
  // "Write a draft every Monday" setting no longer gates it.
  const settings = await getAnnouncementEmailSettings(churchId, supabase);

  if (
    !options?.force &&
    settings.lastWeeklyDraftWeekStart === week.weekStartKey
  ) {
    return {
      ok: false,
      skipped: true,
      reason: "already_created",
      error: "This week's email has already been created.",
    };
  }

  const channel = await resolveWeeklyEmailChannel(churchId, supabase);
  if (!channel) {
    return { ok: false, error: NO_WEEKLY_EMAIL_CHANNEL_MESSAGE };
  }

  // Look well past the current week: the queue can hold an event a fortnight
  // out, and the draft has to be able to find it on the calendar.
  const horizonEnd = new Date(
    new Date(week.weekStartISO).getTime() + QUEUE_HORIZON_DAYS * 86_400_000,
  ).toISOString();

  // The draft lands in one mailbox, but the events in it come from every
  // calendar the church has linked.
  let calendar: Awaited<ReturnType<typeof listChurchCalendarEvents>>;
  let queued: Awaited<ReturnType<typeof listEmailQueue>>;
  let standalone: StandaloneEmailRow[];
  try {
    [calendar, queued, standalone] = await Promise.all([
      listChurchCalendarEvents(churchId, week.weekStartISO, horizonEnd, supabase),
      listEmailQueue(churchId, week.weekStartKey, supabase),
      listStandaloneEmailRows(churchId, supabase),
    ]);
  } catch {
    return { ok: false, error: "We couldn't read all announcements. No email draft was created. Try again." };
  }
  if (calendar.errors.length > 0) {
    return { ok: false, error: "We couldn't read the whole calendar. No email draft was created. Try again." };
  }
  const events = calendar.events;

  const queuedEventIds = new Set(queued.map((item) => item.googleEventId));

  let publishedRows: {
    id: string;
    title: string | null;
    body: string | null;
    start_at: string;
    end_at: string | null;
    event_location: string | null;
    push_to_team: boolean;
    google_event_id: string | null;
  }[];
  try {
    publishedRows = await readAllById(
      async (afterId, includeCount, pageSize) => {
        let query = supabase
          .from("announcements")
          .select(
            "id, title, body, start_at, end_at, event_location, push_to_team, google_event_id",
            { count: includeCount ? "exact" : undefined },
          )
          .eq("church_id", churchId)
          .eq("status", "published")
          .not("google_event_id", "is", null)
          .order("id")
          .limit(pageSize);
        if (afterId) query = query.gt("id", afterId);
        return query;
      },
      { label: "weekly calendar announcements" },
    );
  } catch {
    return { ok: false, error: "We couldn't read published announcements. No email draft was created. Try again." };
  }

  const publishedByGoogleId: Record<string, AnnouncementRow> = {};
  for (const row of publishedRows) {
    const gid = row.google_event_id as string;
    if (!gid) continue;
    publishedByGoogleId[gid] = {
      id: row.id as string,
      church_id: churchId,
      title: (row.title as string) ?? "",
      body: (row.body as string) ?? "",
      start_at: row.start_at as string,
      end_at: (row.end_at as string | null) ?? null,
      event_location: (row.event_location as string | null) ?? null,
      is_ready: true,
      push_to_app: false,
      push_to_facebook: false,
      push_to_team: Boolean(row.push_to_team),
      status: "published",
      google_event_id: gid,
      google_calendar_id: null,
      facebook_post_id: null,
      gmail_draft_id: null,
      published_at: null,
      last_publish_error: null,
      created_at: "",
      updated_at: "",
    };
  }

  const queue = buildWeeklyAnnouncementQueue(
    events,
    publishedByGoogleId,
    now,
    timeZone,
    queuedEventIds,
  );

  // An event that has already finished is dropped, however it got queued. Any
  // other still-to-come event stays in, whatever week it falls in.
  const calendarEmailEvents = weeklyQueueToEmailEvents(queue, publishedByGoogleId).filter(
    (event) =>
      eventStartsInFuture(
        {
          googleEventId: "",
          calendarId: "",
          title: event.title,
          location: event.location,
          startAt: event.startAt,
          endAt: event.endAt,
          allDay: event.allDay,
        },
        now,
      ),
  );

  // Announcements posted without a calendar event ride along, in date order
  // with the rest.
  const emailEvents = [
    ...calendarEmailEvents,
    ...standaloneToEmailEvents(standalone, now, week.weekStartISO, week.announceFromISO),
  ].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  if (emailEvents.length === 0) {
    return {
      ok: false,
      skipped: true,
      reason: "no_queued_events",
      error: "Nothing has been added to this week's email.",
    };
  }

  const rendered = renderAnnouncementEmail({
    subjectTemplate: settings.subject,
    bodyTemplate: settings.body,
    weekLabel: week.weekLabel,
    churchName,
    events: emailEvents,
    timeZone,
  });

  const documentAttachment = await buildEmailDocument(rendered.subject, rendered.bodyText);
  const attachments = [...await loadAttachmentsForSend(churchId, supabase), documentAttachment];

  let claim: Awaited<ReturnType<typeof claimWeeklyDraft>>;
  try {
    claim = await claimWeeklyDraft(churchId, week.weekStartKey, Boolean(options?.force));
  } catch {
    return { ok: false, error: "We couldn't reserve this week's email. No new draft was created. Try again." };
  }
  if (claim.status === "already_created") {
    return {
      ok: false,
      skipped: true,
      reason: "already_created",
      error: "This week's email has already been created.",
    };
  }
  if (claim.status === "needs_review") {
    return {
      ok: false,
      error: "An earlier draft attempt may still be in your mailbox. Check drafts and contact FaithForm support before retrying.",
    };
  }

  // Claim ownership first: simultaneous runs must not create duplicate Google Docs.
  let documentUrl: string | undefined;
  let documentWarning: string | undefined;
  if (channel === "gmail") {
    try {
      documentUrl = await createEmailGoogleDoc(churchId, rendered.subject, documentAttachment, supabase);
    } catch {
      documentWarning = "No Google Doc copy this time. The Word copy is attached. Reconnect Google in Settings to get the Google Doc.";
    }
  }

  let draft: { draftId: string; draftUrl: string };
  try {
    draft = await createWeeklyEmailDraft(
      channel,
      churchId,
      {
        to: settings.to ?? undefined,
        subject: rendered.subject,
        bodyHtml: rendered.bodyHtml + (documentUrl ? `<p><a href="${documentUrl}">Open this message in Google Docs</a> (available to the connected Google account)</p>` : ""),
        attachments,
      },
      supabase,
    );
  } catch (err) {
    await markWeeklyDraftUncertain(churchId, week.weekStartKey, claim.claimId).catch(
      (markError) => console.error("[weekly-email] could not mark draft uncertain:", markError),
    );
    return { ok: false, error: draftFailureMessage(channel, err) };
  }

  try {
    await completeWeeklyDraft(churchId, week.weekStartKey, claim.claimId, draft.draftId);
  } catch {
    return {
      ok: false,
      error: "A draft was saved in your mailbox, but FaithForm could not confirm its status. Check drafts and contact FaithForm support before trying again.",
    };
  }

  return {
    ok: true,
    draftId: draft.draftId,
    draftUrl: draft.draftUrl,
    provider: channel,
    eventCount: emailEvents.length,
    documentUrl,
    documentWarning,
    skipped: false,
  };
}

/**
 * Local weekdays on which an automatic draft may be created (Mon–Wed).
 *
 * Monday is the intended day. Tuesday and Wednesday act as a catch-up window
 * so a failed run — an expired Google token, iCloud Mail not answering, a
 * deploy, a cron blip — still produces that week's draft instead of silently
 * skipping the week. The per-church `weekStartKey` guard keeps it to one
 * draft per week regardless.
 */
const AUTO_DRAFT_LOCAL_WEEKDAYS = new Set([1, 2, 3]);

export async function runWeeklyAnnouncementDraftsForAllChurches(
  options?: { force?: boolean; now?: Date },
): Promise<{
  processed: number;
  created: number;
  skipped: number;
  errors: Array<{ churchId: string; error: string }>;
}> {
  const supabase = createAdminClient();
  const now = options?.now ?? new Date();

  // Metadata only, never tokens: whether each connection still works is
  // settled church by church when its draft is made.
  const { data: integrations, error } = await supabase
    .from("church_integrations")
    .select("church_id, provider, metadata")
    .in("provider", ["google", "apple"]);

  if (error) throw new Error("Weekly draft integration list failed");
  if (!integrations?.length) {
    return { processed: 0, created: 0, skipped: 0, errors: [] };
  }

  const churchIds = selectWeeklyDraftChurchIds(
    integrations.map((row) => ({
      churchId: row.church_id as string,
      provider: row.provider as string,
      metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    })),
  );

  if (churchIds.length === 0) {
    return { processed: 0, created: 0, skipped: 0, errors: [] };
  }

  const { data: churches, error: churchesError } = await supabase
    .from("churches")
    .select("id, timezone")
    .in("id", churchIds);
  if (churchesError || (churches?.length ?? 0) !== churchIds.length) {
    throw new Error("Weekly draft church timezone list incomplete");
  }

  const timezoneByChurch = new Map<string, string | null>(
    (churches ?? []).map((row) => [
      row.id as string,
      (row.timezone as string | null) ?? null,
    ]),
  );

  // Churches that have the announcements feature switched off by a platform
  // admin should not receive automated drafts.
  const disabledChurchIds = new Set<string>();
  const { data: featureRows, error: featureError } = await supabase
    .from("church_features")
    .select("church_id, enabled")
    .eq("feature_key", "announcements")
    .in("church_id", churchIds);

  if (featureError) throw new Error("Weekly draft feature list failed");
  for (const row of featureRows ?? []) {
    if (!row.enabled) disabledChurchIds.add(row.church_id as string);
  }

  let created = 0;
  let skipped = 0;
  const errors: Array<{ churchId: string; error: string }> = [];

  for (const churchId of churchIds) {
    if (disabledChurchIds.has(churchId)) {
      skipped++;
      continue;
    }

    const timeZone = timezoneByChurch.get(churchId) ?? null;

    // Evaluated per church: the cron fires once daily in UTC, but each church
    // gets its draft on its own local Monday.
    if (
      !options?.force &&
      !AUTO_DRAFT_LOCAL_WEEKDAYS.has(getZonedWeekday(now, timeZone))
    ) {
      skipped++;
      continue;
    }

    // One church's failure must not cost every church after it its email.
    try {
      const result = await createWeeklyAnnouncementGmailDraft(churchId, {
        force: options?.force,
        now,
        supabase,
      });

      if (result.ok) {
        created++;
      } else if (result.skipped) {
        skipped++;
      } else {
        errors.push({ churchId, error: result.error });
      }
    } catch (err) {
      errors.push({
        churchId,
        error: err instanceof Error ? err.message : "Could not create the weekly email.",
      });
    }
  }

  return {
    processed: churchIds.length,
    created,
    skipped,
    errors,
  };
}
