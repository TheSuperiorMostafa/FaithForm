import "server-only";

import { getWebRecording } from "@/lib/stream/web-recordings";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { listWatchNotes } from "@/lib/watch/notes";

export type NotesHistoryItem = {
  id: string;
  title: string;
  updatedAt: string;
  text: string;
  /** Where to watch the message again, when the church published it. */
  watchPath: string | null;
};

/**
 * A member's notes for one church, newest first, each linked to the replay
 * when the church published one. Notes are read with the member's own
 * session; only the replay lookup uses the service role.
 */
export async function getNotesHistory(input: {
  userId: string;
  churchId: string;
  churchSlug: string;
  basePath: string;
}): Promise<NotesHistoryItem[]> {
  const notes = await listWatchNotes(createClient(), input.userId, input.churchId);
  const admin = createAdminClient();

  const serviceIds = notes.filter((note) => note.subject.kind === "service").map((note) => note.subject.id);
  const replayByService = new Map<string, string>();
  if (serviceIds.length > 0) {
    const { data } = await admin
      .from("stream_recordings")
      .select("id, stream_event_id")
      .eq("church_id", input.churchId)
      .in("stream_event_id", serviceIds);
    for (const row of data ?? []) {
      if (row.stream_event_id && !replayByService.has(row.stream_event_id as string)) {
        replayByService.set(row.stream_event_id as string, row.id as string);
      }
    }
  }

  return Promise.all(
    notes.map(async (note) => {
      const recordingId =
        note.subject.kind === "recording" ? note.subject.id : (replayByService.get(note.subject.id) ?? null);
      // Only link a replay the church still shows on its website.
      const published = recordingId ? await getWebRecording(input.churchSlug, recordingId, admin) : null;
      return {
        id: note.id,
        title: note.title || "Sermon notes",
        updatedAt: note.updatedAt,
        text: note.text,
        watchPath: published ? `${input.basePath}/watch/${recordingId}` : null,
      };
    }),
  );
}
