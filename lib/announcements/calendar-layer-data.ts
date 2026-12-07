import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { ChurchAuth } from "@/lib/auth/church";
import { canAccessFeature, getFeatureAccess, type FeatureAccess } from "@/lib/features/access";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  addDays,
  anniversaryItems,
  birthdayItems,
  daysBetween,
  formatMinutes,
  groupScheduleDates,
  isDateKey,
  localDayAndMinutes,
  MAX_LAYER_RANGE_DAYS,
  minutesOf,
  serviceTimeItems,
  type CalendarLayerKey,
  type GroupScheduleRule,
  type LayerItem,
  type WeeklyServiceTime,
  type YearlyPerson,
} from "@/lib/announcements/calendar-layers";

/**
 * What the Events calendar draws beside the church's own events: group
 * meetings, weekly service times, birthdays and anniversaries.
 *
 * Each layer follows the area it comes from. Service times are public church
 * details, so everyone with Events sees them. Group meetings need Groups;
 * birthdays and anniversaries need People. A layer the person cannot open is
 * never loaded, so nothing from it reaches the browser.
 */

export type CalendarLayersPayload = {
  /** Layers this person may turn on, `events` first. */
  available: CalendarLayerKey[];
  items: LayerItem[];
  from: string;
  to: string;
};

export function availableCalendarLayers(access: FeatureAccess | null): CalendarLayerKey[] {
  const layers: CalendarLayerKey[] = ["events"];
  if (canAccessFeature(access, "groups")) layers.push("groups");
  layers.push("services");
  if (canAccessFeature(access, "people")) layers.push("birthdays", "anniversaries");
  return layers;
}

/** A valid range no longer than a six-week grid, or null. */
export function validLayerRange(from: unknown, to: unknown): { from: string; to: string } | null {
  if (!isDateKey(from) || !isDateKey(to) || to < from) return null;
  if (daysBetween(from, to) > MAX_LAYER_RANGE_DAYS) return null;
  return { from, to };
}

// ---------------------------------------------------------------------------
// Rows as they come from the database
// ---------------------------------------------------------------------------

export type LayerMemberRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  birthdate?: string | null;
  anniversary?: string | null;
};

export type LayerGroupEventRow = {
  id: string;
  group_id: string;
  schedule_id: string | null;
  title: string | null;
  starts_at: string;
  timezone: string | null;
  location_name: string | null;
  status: string;
  generated_for: string | null;
};

export type LayerScheduleRow = GroupScheduleRule & {
  id: string;
  group_id: string;
  start_time: string | null;
  /** The last day the database has already made a gathering for. */
  generated_through: string | null;
};

export type LayerSources = {
  services?: WeeklyServiceTime[];
  members?: LayerMemberRow[];
  groupNames?: Map<string, string>;
  groupEvents?: LayerGroupEventRow[];
  schedules?: LayerScheduleRow[];
};

function personName(row: LayerMemberRow): string {
  return [row.first_name, row.last_name].map((part) => part?.trim()).filter(Boolean).join(" ") || "Someone";
}

/**
 * Turns loaded rows into calendar items. Pure, so the access and projection
 * rules can be tested without a database.
 */
export function buildLayerItems(
  available: readonly CalendarLayerKey[],
  from: string,
  to: string,
  today: string,
  sources: LayerSources,
): LayerItem[] {
  const items: LayerItem[] = [];

  if (available.includes("services") && sources.services) {
    items.push(...serviceTimeItems(sources.services, from, to));
  }

  if (available.includes("birthdays") || available.includes("anniversaries")) {
    const members = sources.members ?? [];
    const yearly = (field: "birthdate" | "anniversary"): YearlyPerson[] =>
      members.flatMap((row) => {
        const date = row[field];
        return isDateKey(date) ? [{ id: row.id, name: personName(row), date }] : [];
      });
    if (available.includes("birthdays")) items.push(...birthdayItems(yearly("birthdate"), from, to));
    if (available.includes("anniversaries")) items.push(...anniversaryItems(yearly("anniversary"), from, to));
  }

  if (available.includes("groups")) {
    const names = sources.groupNames ?? new Map<string, string>();
    for (const event of sources.groupEvents ?? []) {
      const groupName = names.get(event.group_id);
      if (!groupName) continue; // archived or deleted group
      const local = localDayAndMinutes(event.starts_at, event.timezone);
      if (!local || local.date < from || local.date > to) continue;
      const cancelled = event.status === "cancelled";
      const title = event.title?.trim() || groupName;
      items.push({
        id: `group-event:${event.id}`,
        layer: "groups",
        date: local.date,
        startMinutes: local.minutes,
        time: formatMinutes(local.minutes),
        title,
        detail: cancelled ? "Cancelled" : event.location_name?.trim() || (title === groupName ? null : groupName),
      });
    }

    // Gatherings are made a few weeks ahead. Further out, draw them from the
    // group's schedule, starting after the last one already made.
    for (const schedule of sources.schedules ?? []) {
      const groupName = names.get(schedule.group_id);
      if (!groupName) continue;
      const after = schedule.generated_through && schedule.generated_through >= today
        ? addDays(schedule.generated_through, 1)
        : today;
      const start = after > from ? after : from;
      const minutes = minutesOf(schedule.start_time);
      for (const date of groupScheduleDates(schedule, start, to)) {
        items.push({
          id: `group-schedule:${schedule.id}:${date}`,
          layer: "groups",
          date,
          startMinutes: minutes,
          time: minutes === null ? null : formatMinutes(minutes),
          title: groupName,
          detail: null,
        });
      }
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || (a.startMinutes ?? -1) - (b.startMinutes ?? -1));
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

async function loadServiceTimes(supabase: SupabaseClient, churchId: string): Promise<WeeklyServiceTime[]> {
  const { data, error } = await supabase
    .from("church_service_times")
    .select("id, label, day_of_week, start_time")
    .eq("church_id", churchId)
    .limit(200);
  if (error) {
    console.error("calendar layers: service times", error.message);
    return [];
  }
  return ((data ?? []) as { id: string; label: string | null; day_of_week: number; start_time: string | null }[])
    .filter((row) => row.start_time)
    .map((row) => ({
      id: row.id,
      label: row.label ?? "",
      day_of_week: row.day_of_week,
      start_time: row.start_time as string,
    }));
}

async function loadMembers(
  supabase: SupabaseClient,
  churchId: string,
  wantAnniversaries: boolean,
): Promise<LayerMemberRow[]> {
  // Supabase returns at most 1,000 rows a request, so read in pages.
  const load = async (withAnniversary: boolean) => {
    const rows: LayerMemberRow[] = [];
    const columns = `id, first_name, last_name, birthdate${withAnniversary ? ", anniversary" : ""}`;
    for (let offset = 0; offset < MAX_LAYER_PEOPLE; offset += MEMBER_PAGE) {
      const { data, error } = await supabase
        .from("members")
        .select(columns)
        .eq("church_id", churchId)
        .eq("is_active", true)
        .or(withAnniversary ? "birthdate.not.is.null,anniversary.not.is.null" : "birthdate.not.is.null")
        .order("id", { ascending: true })
        .range(offset, offset + MEMBER_PAGE - 1);
      if (error) return { rows, error };
      rows.push(...((data ?? []) as unknown as LayerMemberRow[]));
      if ((data ?? []).length < MEMBER_PAGE) break;
    }
    return { rows, error: null };
  };
  let { rows, error } = await load(wantAnniversaries);
  // A database still rolling out 0189 has no anniversary column yet.
  if (error && wantAnniversaries && error.message.includes("anniversary")) {
    ({ rows, error } = await load(false));
  }
  if (error) {
    console.error("calendar layers: people", error.message);
    return [];
  }
  return rows.filter((row) => row.birthdate || row.anniversary);
}

const MEMBER_PAGE = 1000;
/** Above the largest directory FaithForm serves; a safety cap, not a page size. */
const MAX_LAYER_PEOPLE = 20_000;
/** How far ahead the database makes group gatherings (generate_group_events). */
const GROUP_GENERATION_DAYS = 56;

async function loadGroupSources(
  churchId: string,
  from: string,
  to: string,
  today: string,
  timeZone: string | null,
): Promise<Pick<LayerSources, "groupNames" | "groupEvents" | "schedules">> {
  // Group tables have no browser read path; the Groups check has already run.
  const admin = createAdminClient();
  const { data: groups, error: groupsError } = await admin
    .from("groups")
    .select("id, name")
    .eq("church_id", churchId)
    .eq("status", "active")
    .limit(5000);
  if (groupsError) {
    console.error("calendar layers: groups", groupsError.message);
    return {};
  }
  const groupNames = new Map(((groups ?? []) as { id: string; name: string }[]).map((g) => [g.id, g.name]));
  if (groupNames.size === 0) return { groupNames };

  // A day either side covers every time zone; exact days are checked later.
  const rangeStart = new Date(`${addDays(from, -1)}T00:00:00Z`).toISOString();
  const rangeEnd = new Date(`${addDays(to, 2)}T00:00:00Z`).toISOString();

  const [events, schedules, generated] = await Promise.all([
    admin
      .from("group_events")
      .select("id, group_id, schedule_id, title, starts_at, timezone, location_name, status, generated_for")
      .eq("church_id", churchId)
      .gte("starts_at", rangeStart)
      .lt("starts_at", rangeEnd)
      .order("starts_at", { ascending: true })
      .limit(3000),
    admin
      .from("group_meeting_schedules")
      .select("id, group_id, frequency, day_of_week, week_of_month, start_time, timezone, starts_on, ends_on")
      .eq("church_id", churchId)
      .eq("is_active", true)
      .limit(5000),
    admin
      .from("group_events")
      .select("schedule_id, generated_for")
      .eq("church_id", churchId)
      .not("schedule_id", "is", null)
      .gte("generated_for", `${today}T00:00:00Z`)
      .order("generated_for", { ascending: false })
      .limit(1000),
  ]);

  for (const result of [events, schedules, generated]) {
    if (result.error) {
      console.error("calendar layers: group meetings", result.error.message);
      return { groupNames };
    }
  }

  type ScheduleRow = Omit<LayerScheduleRow, "generated_through"> & { timezone: string | null };
  const scheduleRows = (schedules.data ?? []) as ScheduleRow[];
  const zones = new Map(scheduleRows.map((row) => [row.id, row.timezone || timeZone]));

  // The last day each schedule already has a gathering for, on that
  // schedule's own calendar (generated_for is a moment, not a day).
  const through = new Map<string, string>();
  for (const row of (generated.data ?? []) as { schedule_id: string; generated_for: string | null }[]) {
    if (!row.generated_for) continue;
    const day = localDayAndMinutes(row.generated_for, zones.get(row.schedule_id) ?? timeZone)?.date;
    if (!day) continue;
    const current = through.get(row.schedule_id);
    if (!current || day > current) through.set(row.schedule_id, day);
  }
  // Nothing found (more gatherings than one read returns, or a schedule the
  // nightly job has not reached): assume the usual horizon rather than draw
  // meetings the database may already hold.
  const horizon = addDays(today, GROUP_GENERATION_DAYS);

  return {
    groupNames,
    groupEvents: (events.data ?? []) as LayerGroupEventRow[],
    schedules: scheduleRows.map((row) => ({
      id: row.id,
      group_id: row.group_id,
      frequency: row.frequency,
      day_of_week: row.day_of_week,
      week_of_month: row.week_of_month,
      start_time: row.start_time,
      starts_on: row.starts_on,
      ends_on: row.ends_on,
      generated_through: through.get(row.id) ?? horizon,
    })),
  };
}

/**
 * Everything the calendar layers need for one range. The caller has already
 * checked Events access; each extra layer checks its own area here.
 */
export async function loadCalendarLayers(options: {
  supabase: SupabaseClient;
  auth: ChurchAuth;
  from: string;
  to: string;
  access?: FeatureAccess | null;
  now?: Date;
}): Promise<CalendarLayersPayload> {
  const { supabase, auth, from, to } = options;
  const access = options.access === undefined ? await getFeatureAccess(supabase) : options.access;
  const available = availableCalendarLayers(access);
  const today =
    localDayAndMinutes((options.now ?? new Date()).toISOString(), auth.churchTimezone)?.date ?? from;

  const wantPeople = available.includes("birthdays");
  const [services, members, groups] = await Promise.all([
    loadServiceTimes(supabase, auth.churchId),
    wantPeople ? loadMembers(supabase, auth.churchId, available.includes("anniversaries")) : Promise.resolve([]),
    available.includes("groups") ? loadGroupSources(auth.churchId, from, to, today, auth.churchTimezone ?? null) : Promise.resolve({}),
  ]);

  return {
    available,
    items: buildLayerItems(available, from, to, today, { services, members, ...groups }),
    from,
    to,
  };
}
