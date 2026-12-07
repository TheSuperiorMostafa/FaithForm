import "server-only";

import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import { renderEmail } from "@/lib/email/layout";
import { resolveFromAddress } from "@/lib/email/sender";
import { getPlan } from "@/lib/service-plans/queries";
import { chartHasContent, lyricsFromChart, lyricsHaveContent } from "@/lib/service-plans/songs/chart";
import { formatPlanDate } from "@/lib/service-plans/timing";
import {
  NOTE_CATEGORIES,
  sharedPreset,
  type NoteCategory,
  type Plan,
  type PlanFile,
  type PlanItem,
  type SharePreset,
} from "@/lib/service-plans/types";
import { buildPlanView, presetDefaults, type PlanView, type PlanViewOptions } from "@/lib/service-plans/view";
import { absoluteAppPath } from "@/lib/site-url";
import { sendSms } from "@/lib/sms/send-sms";
import { textAfterEmail } from "@/lib/sms/email-follow-up";
import type { ChurchSmsSender } from "@/lib/sms/church-sender";

/**
 * Share links.
 *
 * A link's token is 32 bytes derived with HMAC-SHA256 from a server-only key
 * and the share row's random id. Only SHA-256(token) is stored, so the
 * database never holds a working link, and Re-send can send the *same* link
 * again instead of breaking the one already in someone's inbox. Revoking sets
 * `revoked_at`; expiry is `expires_at`. Without the server key no one can
 * produce a token, and a leaked database cannot be turned into links.
 */

function shareKey(): Buffer {
  const explicit = process.env.SERVICE_PLAN_SHARE_SECRET;
  if (explicit && explicit.length >= 32) return Buffer.from(explicit);
  const base = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("Share links need SERVICE_PLAN_SHARE_SECRET or the Supabase secret key.");
  // A separate key for this purpose, so the database key itself is never the
  // HMAC key.
  return createHmac("sha256", base).update("faithform:service-plan-share:v1").digest();
}

export function tokenForShare(shareId: string): string {
  return createHmac("sha256", shareKey()).update(`service-plan-share|${shareId}`).digest("base64url");
}

export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

/** Postgres bytea literal for PostgREST filters and inserts. */
export function byteaHex(buffer: Buffer): string {
  return `\\x${buffer.toString("hex")}`;
}

export function shareUrl(token: string): string {
  return absoluteAppPath(`/plan/${token}`);
}

export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type ShareRow = {
  id: string;
  church_id: string;
  plan_id: string;
  audience: "team" | "person" | "link";
  team_id: string | null;
  person_id: string | null;
  preset: SharePreset;
  categories: NoteCategory[];
  channels: string[];
  version_sent: number;
  expires_at: string;
  revoked_at: string | null;
  first_viewed_at: string | null;
};

/**
 * Finds a live share by its token, with the service role. Returns null for
 * anything that should look like "no such link": unknown, revoked, expired.
 */
export async function findShareByToken(admin: SupabaseClient, token: string): Promise<ShareRow | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const { data, error } = await admin
    .from("plan_shares")
    .select(
      "id, church_id, plan_id, audience, team_id, person_id, preset, categories, channels, version_sent, expires_at, revoked_at, first_viewed_at",
    )
    .eq("token_hash", byteaHex(hashToken(token)))
    .maybeSingle();
  if (error) {
    console.error("service-plans share lookup:", error.message);
    return null;
  }
  if (!data) return null;
  const row = data as ShareRow;
  // Constant-shape checks after the indexed lookup: a token whose hash
  // matched is the right token; expiry and revocation decide the rest.
  if (row.revoked_at || Date.parse(row.expires_at) <= Date.now()) return null;
  return row;
}

/** What a share shows, as view options. Categories are clamped to the known set. */
export function shareViewOptions(share: Pick<ShareRow, "preset" | "categories" | "person_id">): PlanViewOptions {
  const base = presetDefaults(sharedPreset(share.preset));
  const categories = share.categories.filter((c): c is NoteCategory => (NOTE_CATEGORIES as readonly string[]).includes(c));
  return {
    ...base,
    categories: share.preset === "order" ? [] : categories,
    personId: share.person_id,
    timeId: null,
  };
}

export async function loadSharedPlan(admin: SupabaseClient, share: ShareRow): Promise<Plan | null> {
  return getPlan(admin, share.church_id, share.plan_id);
}

export async function recordView(admin: SupabaseClient, share: ShareRow): Promise<void> {
  const now = new Date().toISOString();
  const patch: Record<string, string> = { last_viewed_at: now };
  if (!share.first_viewed_at) patch.first_viewed_at = now;
  await admin.from("plan_shares").update(patch).eq("id", share.id).eq("church_id", share.church_id);
}

// ---------------------------------------------------------------------------
// Songs on a share link
// ---------------------------------------------------------------------------
//
// A link that shows files (every preset but Order only) also shows the chord
// chart and lyrics of each song, read from the arrangement the plan chose (or
// the song's first one). Full and team views show the songs on their rows. A
// Person view shows every song in the plan, with the song's files: the band
// plays the whole set even when they don't lead a song row. Other files stay
// with the rows the view shows. Always only this plan's church.

/** One song as a share link shows it. */
export type SharedSong = {
  itemId: string;
  title: string;
  author: string | null;
  ccliNumber: string | null;
  copyright: string | null;
  arrangementName: string | null;
  /** The key the chart is written in. */
  chartKey: string | null;
  /** The key the plan lists for this item, when it is set. */
  planKey: string | null;
  bpm: number | null;
  chart: string | null;
  lyrics: string | null;
};

/** Song items a link shows: on its rows, or every song for a Person view; none for Order only. */
export function sharedSongItems(plan: Plan, view: PlanView): (PlanItem & { song: NonNullable<PlanItem["song"]> })[] {
  if (view.options.preset === "order") return [];
  const everySong = view.options.preset === "person";
  const shown = new Set(view.rows.map((r) => r.id));
  return plan.items.filter(
    (item): item is PlanItem & { song: NonNullable<PlanItem["song"]> } =>
      item.itemType !== "header" && item.song !== null && (everySong || shown.has(item.id)),
  );
}

/**
 * Files on song items a link shows that its rows don't already list (a Person
 * view's songs on other people's rows). Listed with the song, and openable
 * through the share's file route.
 */
export function extraSongFiles(plan: Plan, view: PlanView): PlanFile[] {
  const onRows = new Set(view.rows.flatMap((row) => row.files.map((f) => `${f.source}:${f.id}`)));
  const songItems = new Set(sharedSongItems(plan, view).map((item) => item.id));
  return (plan.files ?? []).filter((f) => songItems.has(f.itemId) && !onRows.has(`${f.source}:${f.id}`));
}

/** Whether a share link may open this stored file: on its rows, or on one of its songs. */
export function shareListsFile(plan: Plan, view: PlanView, source: PlanFile["source"], fileId: string): boolean {
  const match = (f: PlanFile) => f.source === source && f.id === fileId && f.isFile;
  return view.rows.some((row) => row.files.some(match)) || extraSongFiles(plan, view).some(match);
}

/** Whether a link with this preset shows files, charts and lyrics. */
export function shareShowsMaterials(preset: SharePreset): boolean {
  return sharedPreset(preset) !== "order";
}

/** Whether the plan has anything a recipient could open: files or songs. */
export function planHasMaterials(plan: Pick<Plan, "files" | "items">): boolean {
  return (plan.files?.length ?? 0) > 0 || plan.items.some((i) => i.song !== null);
}

/**
 * Charts and lyrics for the songs a share link's view shows, with the
 * service role, scoped to the share's church. `onlyItemId` narrows to one.
 */
export async function loadSharedSongs(
  admin: SupabaseClient,
  share: Pick<ShareRow, "church_id">,
  plan: Plan,
  view: PlanView,
  onlyItemId?: string,
): Promise<SharedSong[]> {
  const items = sharedSongItems(plan, view).filter((i) => !onlyItemId || i.id === onlyItemId);
  if (!items.length) return [];
  const songIds = [...new Set(items.map((i) => i.song.songId))];
  const [songs, arrangements] = await Promise.all([
    admin
      .from("songs")
      .select("id, title, author, ccli_number, copyright")
      .eq("church_id", share.church_id)
      .in("id", songIds),
    admin
      .from("song_arrangements")
      .select("id, song_id, name, key, bpm, chart_text, lyrics, sort_order, created_at")
      .eq("church_id", share.church_id)
      .in("song_id", songIds)
      .order("sort_order")
      .order("created_at"),
  ]);
  if (songs.error || arrangements.error) {
    console.error("service-plans share songs:", (songs.error ?? arrangements.error)?.message);
    return [];
  }
  const songById = new Map((songs.data ?? []).map((s) => [s.id as string, s]));
  const rows = arrangements.data ?? [];

  const out: SharedSong[] = [];
  for (const item of items) {
    const song = songById.get(item.song.songId);
    if (!song) continue;
    const arrangement =
      (item.song.arrangementId ? rows.find((a) => a.id === item.song.arrangementId) : undefined) ??
      rows.find((a) => a.song_id === item.song.songId);
    const chartText = (arrangement?.chart_text as string | null | undefined) ?? null;
    const ownLyrics = (arrangement?.lyrics as string | null | undefined) ?? null;
    const chart = chartHasContent(chartText) ? chartText : null;
    const lyricsText = ownLyrics?.trim() ? ownLyrics : chart ? lyricsFromChart(chart) : null;
    out.push({
      itemId: item.id,
      title: song.title as string,
      author: (song.author as string | null) ?? null,
      ccliNumber: (song.ccli_number as string | null) ?? null,
      copyright: (song.copyright as string | null) ?? null,
      arrangementName: (arrangement?.name as string | undefined) ?? null,
      chartKey: (arrangement?.key as string | null | undefined) ?? null,
      planKey: item.song.key,
      bpm: (arrangement?.bpm as number | null | undefined) ?? null,
      chart,
      lyrics: lyricsHaveContent(lyricsText) ? lyricsText : null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Files in the email
// ---------------------------------------------------------------------------
//
// The share email carries the stored files the recipient's own link shows
// (the same set the share file route lets that link open), attached to the
// message. Links saved as files stay on the plan page. Each attachment is a
// short-lived signed URL that the email service downloads while sending.

const SONG_FILES_BUCKET = "song-files";
const FILE_TABLES = { item: "plan_item_attachments", song: "song_attachments" } as const;
/** Long enough for the email service to fetch the file while it sends. */
const ATTACHMENT_URL_SECONDS = 30 * 60;
/** Keeps one email to a sensible size; the rest stay on the plan page. */
export const MAX_EMAIL_ATTACHMENTS = 10;

export type EmailAttachment = { filename: string; path: string };

/** Stored files a share with this preset shows: on its rows, or on its songs. None for Order only. */
export function shareEmailFiles(
  plan: Plan,
  share: Pick<ShareRow, "preset" | "categories" | "person_id">,
): PlanFile[] {
  if (!shareShowsMaterials(share.preset)) return [];
  const view = buildPlanView(plan, shareViewOptions(share));
  const seen = new Set<string>();
  const out: PlanFile[] = [];
  for (const file of [...view.rows.flatMap((row) => row.files), ...extraSongFiles(plan, view)]) {
    const key = `${file.source}:${file.id}`;
    if (!file.isFile || seen.has(key)) continue;
    seen.add(key);
    out.push(file);
  }
  return out;
}

/**
 * Signed download URLs for these files, keyed `source:id`, read with the
 * service role and only from this church's folder. A file that can't be
 * signed is left out rather than failing the email.
 */
export async function signEmailAttachments(
  admin: SupabaseClient,
  churchId: string,
  files: PlanFile[],
): Promise<Map<string, EmailAttachment>> {
  const out = new Map<string, EmailAttachment>();
  for (const source of ["item", "song"] as const) {
    const ids = [...new Set(files.filter((f) => f.source === source).map((f) => f.id))];
    if (!ids.length) continue;
    const { data, error } = await admin
      .from(FILE_TABLES[source])
      .select("id, storage_path, file_name")
      .eq("church_id", churchId)
      .in("id", ids);
    if (error) {
      console.error("service-plans email files:", error.message);
      continue;
    }
    const rows = (data ?? []).filter(
      (r) => typeof r.storage_path === "string" && (r.storage_path as string).startsWith(`${churchId}/`),
    );
    if (!rows.length) continue;
    const signed = await admin.storage
      .from(SONG_FILES_BUCKET)
      .createSignedUrls(rows.map((r) => r.storage_path as string), ATTACHMENT_URL_SECONDS);
    if (signed.error) {
      console.error("service-plans email files:", signed.error.message);
      continue;
    }
    const urlByPath = new Map((signed.data ?? []).map((d) => [d.path, d.signedUrl]));
    for (const row of rows) {
      const url = urlByPath.get(row.storage_path as string);
      if (!url) continue;
      const name = (row.file_name as string | null)?.trim() || (row.storage_path as string).split("/").pop() || "File";
      out.set(`${source}:${row.id as string}`, { filename: name, path: url });
    }
  }
  return out;
}

/** The attachments for one recipient, in the order their link lists the files. */
export function attachmentsFor(files: PlanFile[], signed: Map<string, EmailAttachment>): EmailAttachment[] {
  return files
    .map((f) => signed.get(`${f.source}:${f.id}`))
    .filter((a): a is EmailAttachment => Boolean(a))
    .slice(0, MAX_EMAIL_ATTACHMENTS);
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

export type Delivery = "sent" | "no_email" | "no_phone" | "no_sender" | "emails_off" | "failed";

export async function emailShareLink(input: {
  to: string;
  personName: string;
  churchName: string;
  plan: Pick<Plan, "date" | "title" | "serviceTypeName">;
  url: string;
  expiresAt: string;
  updated: boolean;
  message: string | null;
  /** The link shows song charts, lyrics and files, and the plan has some. */
  includesMaterials?: boolean;
  /** The stored files the recipient's link shows, attached to the email. */
  attachments?: EmailAttachment[];
}): Promise<Delivery> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log(`[FaithForm] Service plan link (no RESEND_API_KEY): not sent`);
    return "failed";
  }
  const when = input.plan.date ? formatPlanDate(input.plan.date) : "the service";
  const subject = input.updated
    ? `Updated: ${input.plan.serviceTypeName} plan for ${when}`
    : `${input.plan.serviceTypeName} plan for ${when}`;
  const render = (attached: EmailAttachment[]) =>
    renderEmail({
      title: subject,
      preheader: input.updated ? "The plan changed since you last saw it." : `Your plan for ${when}.`,
      heading: subject,
      blocks: [
        { kind: "paragraph", text: `Hi ${input.personName.split(" ")[0] || "there"},` },
        {
          kind: "paragraph",
          text: input.updated
            ? `${input.churchName} updated the plan for ${when}. Your link always shows the latest version.`
            : `${input.churchName} shared the plan for ${when} with you.`,
        },
        ...(input.message ? [{ kind: "quote" as const, text: input.message }] : []),
        ...(attached.length
          ? [
              {
                kind: "paragraph" as const,
                text:
                  attached.length === 1
                    ? "The file for this service is attached:"
                    : `The ${attached.length} files for this service are attached:`,
              },
              { kind: "list" as const, items: attached.map((a) => a.filename) },
            ]
          : []),
        ...(input.includesMaterials
          ? [
              {
                kind: "paragraph" as const,
                text: attached.length
                  ? "The chord charts, lyrics and any other files are also on the plan page."
                  : "The chord charts, lyrics and files for this service are on the same page.",
              },
            ]
          : []),
        { kind: "paragraph", text: "Open the plan and tap “I’ll be there” or “Can’t make it” so your church knows." },
        { kind: "button", label: "Open the plan and answer", url: input.url },
        {
          kind: "muted",
          text: `This link is only for you and works until ${new Date(input.expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}. If the button does not work, paste this into your browser: ${input.url}`,
        },
      ],
      permissionNote: `You are getting this because ${input.churchName} added you to a service team.`,
    });
  const resend = new Resend(apiKey);
  const send = async (attached: EmailAttachment[]): Promise<Delivery> => {
    const content = render(attached);
    const { error } = await resend.emails.send({
      from: `${input.churchName} via FaithForm <${resolveFromAddress()}>`,
      to: input.to,
      subject,
      html: content.html,
      text: content.text,
      ...(attached.length ? { attachments: attached } : {}),
    });
    if (error) {
      console.error("[FaithForm] Resend error (service plan share):", error.message);
      return "failed";
    }
    return "sent";
  };
  const attempt = async (attached: EmailAttachment[]): Promise<Delivery> => {
    try {
      return await send(attached);
    } catch (e) {
      console.error("[FaithForm] service plan share email:", e instanceof Error ? e.message : e);
      return "failed";
    }
  };
  const attached = input.attachments ?? [];
  const delivery = await attempt(attached);
  // Files too large or unreachable must not stop the plan reaching them:
  // send it again without attachments; the files are on the plan page.
  if (delivery === "failed" && attached.length) return attempt([]);
  return delivery;
}

export async function textShareLink(input: {
  sender: ChurchSmsSender | null;
  phone: string | null;
  churchName: string;
  plan: Pick<Plan, "date" | "serviceTypeName">;
  url: string;
  updated: boolean;
}): Promise<Delivery> {
  if (!input.phone) return "no_phone";
  if (!input.sender) return "no_sender";
  const when = input.plan.date ? formatPlanDate(input.plan.date, "short") : "the service";
  const body = input.updated
    ? `${input.churchName}: the ${input.plan.serviceTypeName} plan for ${when} changed. ${input.url}`
    : `${input.churchName}: here is the ${input.plan.serviceTypeName} plan for ${when}. Let us know if you can make it: ${input.url}`;
  const result = await sendSms(input.sender, input.phone, body);
  return result.ok ? "sent" : "failed";
}

/**
 * After a plan email went out, texts the person the same link from FaithForm's
 * number when their church has "Text a link after we email someone" on. Keyed
 * by share and plan version, so a retried send never texts twice. Never throws.
 */
export async function textAfterShareEmail(input: {
  admin: SupabaseClient;
  churchId: string;
  churchName: string;
  firstName: string | null;
  phone: string | null;
  plan: Pick<Plan, "date">;
  url: string;
  shareId: string;
  version: number;
  updated: boolean;
}): Promise<void> {
  const day = input.plan.date
    ? (() => {
        const [y, m, d] = input.plan.date.split("-").map(Number);
        return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(
          new Date(Date.UTC(y, m - 1, d, 12)),
        );
      })()
    : null;
  const what = `the ${input.updated ? "updated " : ""}plan${day ? ` for ${day}` : ""}`;
  await textAfterEmail({
    client: input.admin,
    churchId: input.churchId,
    churchName: input.churchName,
    firstName: input.firstName,
    phone: input.phone,
    what,
    url: input.url,
    dedupeKey: `plan-share:${input.shareId}:${input.version}`,
  });
}
