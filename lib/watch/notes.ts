import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { NOTE_TEXT_MAX } from "@/lib/watch/types";

/**
 * A member's sermon notes. Every read and write here goes through the
 * member's own session, so row-level security (user_id = auth.uid()) is the
 * boundary: nobody else, church staff included, can reach these rows.
 */

/** TipTap documents are small; anything past this is not a note. */
const NOTE_JSON_MAX_BYTES = 400_000;

export const noteSubjectSchema = z.object({
  kind: z.enum(["service", "recording"]),
  id: z.string().uuid(),
});

export const noteSaveSchema = z.object({
  slug: z.string().trim().min(1).max(100),
  subject: noteSubjectSchema,
  title: z.string().trim().max(200).default(""),
  sermonId: z.string().uuid().nullable().optional(),
  content: z
    .record(z.string(), z.unknown())
    .refine((doc) => JSON.stringify(doc).length <= NOTE_JSON_MAX_BYTES, "Note is too long."),
  text: z.string().max(NOTE_TEXT_MAX),
});

export type WatchNote = {
  id: string;
  subject: { kind: "service" | "recording"; id: string };
  title: string;
  content: Record<string, unknown>;
  text: string;
  updatedAt: string;
};

function toNote(row: Record<string, unknown>): WatchNote {
  return {
    id: row.id as string,
    subject: { kind: row.subject_kind as "service" | "recording", id: row.subject_id as string },
    title: (row.title as string) ?? "",
    content: (row.content as Record<string, unknown>) ?? {},
    text: (row.content_text as string) ?? "",
    updatedAt: row.updated_at as string,
  };
}

export async function getWatchNote(
  supabase: SupabaseClient,
  userId: string,
  subject: { kind: "service" | "recording"; id: string },
): Promise<WatchNote | null> {
  const { data, error } = await supabase
    .from("watch_notes")
    .select("id, subject_kind, subject_id, title, content, content_text, updated_at")
    .eq("user_id", userId)
    .eq("subject_kind", subject.kind)
    .eq("subject_id", subject.id)
    .maybeSingle();
  if (error) throw new Error("note_read_failed");
  return data ? toNote(data) : null;
}

export async function saveWatchNote(
  supabase: SupabaseClient,
  input: {
    userId: string;
    churchId: string;
    subject: { kind: "service" | "recording"; id: string };
    title: string;
    sermonId: string | null;
    content: Record<string, unknown>;
    text: string;
  },
): Promise<{ updatedAt: string }> {
  const updatedAt = new Date().toISOString();
  const { error } = await supabase.from("watch_notes").upsert(
    {
      church_id: input.churchId,
      user_id: input.userId,
      subject_kind: input.subject.kind,
      subject_id: input.subject.id,
      sermon_id: input.sermonId,
      title: input.title,
      content: input.content,
      content_text: input.text,
      updated_at: updatedAt,
    },
    { onConflict: "user_id,subject_kind,subject_id" },
  );
  if (error) throw new Error("note_save_failed");
  return { updatedAt };
}

export async function listWatchNotes(
  supabase: SupabaseClient,
  userId: string,
  churchId: string,
  limit = 100,
): Promise<(Omit<WatchNote, "content"> & { preview: string })[]> {
  const { data, error } = await supabase
    .from("watch_notes")
    .select("id, subject_kind, subject_id, title, content_text, updated_at")
    .eq("user_id", userId)
    .eq("church_id", churchId)
    .neq("content_text", "")
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("note_list_failed");
  return (data ?? []).map((row) => {
    const note = toNote({ ...row, content: {} });
    const { content: _content, ...rest } = note;
    void _content;
    return { ...rest, preview: note.text.slice(0, 240) };
  });
}

/** Whether the watch subject exists for this church, so notes can't attach to anything. */
export async function subjectBelongsToChurch(
  admin: SupabaseClient,
  churchId: string,
  subject: { kind: "service" | "recording"; id: string },
): Promise<boolean> {
  const table = subject.kind === "service" ? "stream_events" : "stream_recordings";
  const { data } = await admin
    .from(table)
    .select("id")
    .eq("id", subject.id)
    .eq("church_id", churchId)
    .maybeSingle();
  return Boolean(data);
}
