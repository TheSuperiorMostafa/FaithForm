"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { JSONContent } from "@tiptap/react";

import { appendDraft, docToPlainText, isDoc, isUntouched } from "@/components/watch/notes/notes-doc";

/**
 * Keeps one sermon's notes safe.
 *
 * Signed out: the draft lives in this browser only (localStorage).
 * Signed in: every change is kept locally at once (so a dropped connection
 * or a closed tab loses nothing) and saved to the account a moment and a
 * half after typing stops. A draft typed before signing in is moved into the
 * account on the first signed-in visit, then removed from the browser.
 */

export type NoteSyncStatus =
  | "loading"
  | "device" // signed out: kept on this device
  | "idle" // signed in, nothing typed yet
  | "saving"
  | "saved"
  | "offline"; // signed in, last save failed; kept locally and retried

type LocalCopy = { doc: JSONContent; changedAt: number; dirty?: boolean };

const SAVE_DELAY_MS = 1500;
const RETRY_DELAY_MS = 10_000;

function storageKey(slug: string, subject: { kind: string; id: string }, owner: string): string {
  return `ff-watch-notes:v1:${slug}:${subject.kind}:${subject.id}:${owner}`;
}

function readLocal(key: string): LocalCopy | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalCopy;
    return isDoc(parsed?.doc) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocal(key: string, copy: LocalCopy | null): void {
  try {
    if (copy) window.localStorage.setItem(key, JSON.stringify(copy));
    else window.localStorage.removeItem(key);
  } catch {
    // Storage full or disabled: the account copy (if signed in) still saves.
  }
}

export function useNoteSync(input: {
  slug: string;
  subject: { kind: "service" | "recording"; id: string };
  userId: string | null;
  title: string;
  sermonId: string | null;
  seed: JSONContent;
}) {
  const { slug, subject, userId, title, sermonId, seed } = input;
  const [status, setStatus] = useState<NoteSyncStatus>("loading");
  const [loaded, setLoaded] = useState<{ doc: JSONContent; version: number } | null>(null);
  const [migratedDraft, setMigratedDraft] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const guestKey = storageKey(slug, subject, "guest");
  const ownerKey = userId ? storageKey(slug, subject, userId) : guestKey;
  const latest = useRef<JSONContent | null>(null);
  const timer = useRef<number | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const seedRef = useRef(seed);
  seedRef.current = seed;
  // Read at send time, so a new title or a parent re-render never resets the
  // save timer or re-subscribes the page-exit handlers.
  const meta = useRef({ slug, subject: { kind: subject.kind, id: subject.id }, title, sermonId });
  meta.current = { slug, subject: { kind: subject.kind, id: subject.id }, title, sermonId };

  const payload = useCallback(
    (doc: JSONContent, snapshot = meta.current) =>
      JSON.stringify({ ...snapshot, content: doc, text: docToPlainText(doc) }),
    [],
  );
  /** The change waiting to be saved, with the sermon it was typed for. */
  const pending = useRef<{ doc: JSONContent; meta: typeof meta.current } | null>(null);

  const save = useCallback(
    async (doc: JSONContent): Promise<boolean> => {
      if (!userId) return false;
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      setStatus("saving");
      try {
        const res = await fetch("/api/watch/notes", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: payload(doc),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        if (latest.current === doc) {
          if (pending.current?.doc === doc) pending.current = null;
          writeLocal(ownerKey, { doc, changedAt: Date.now(), dirty: false });
          setStatus("saved");
          setSavedAt(Date.now());
        }
        return true;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") return false;
        setStatus("offline");
        timer.current = window.setTimeout(() => {
          if (latest.current) void save(latest.current);
        }, RETRY_DELAY_MS);
        return false;
      }
    },
    [ownerKey, payload, userId],
  );

  // ---- Load --------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setMigratedDraft(false);

    const finish = (doc: JSONContent, next: NoteSyncStatus) => {
      if (cancelled) return;
      latest.current = doc;
      setLoaded((prev) => ({ doc, version: (prev?.version ?? 0) + 1 }));
      setStatus(next);
    };

    const guest = readLocal(guestKey);

    if (!userId) {
      finish(guest?.doc ?? seedRef.current, "device");
      return () => {
        cancelled = true;
      };
    }

    const own = readLocal(ownerKey);
    // Show what this device already has while the account copy loads.
    if (own) finish(own.doc, "loading");

    void (async () => {
      let server: { content: JSONContent; updatedAt: string } | null = null;
      try {
        const params = new URLSearchParams({ slug, kind: subject.kind, id: subject.id });
        const res = await fetch(`/api/watch/notes?${params.toString()}`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { note: { content: unknown; updatedAt: string } | null };
        if (data.note && isDoc(data.note.content)) {
          server = { content: data.note.content, updatedAt: data.note.updatedAt };
        }
      } catch {
        // Offline or signed out elsewhere: carry on with the local copy and
        // retry on the next change.
        finish(own?.doc ?? guest?.doc ?? seedRef.current, "offline");
        return;
      }
      if (cancelled) return;

      // Unsaved edits on this device win over an older account copy.
      let doc: JSONContent =
        own?.dirty && (!server || own.changedAt > Date.parse(server.updatedAt))
          ? own.doc
          : (server?.content ?? own?.doc ?? seedRef.current);
      let needsSave = Boolean(own?.dirty && doc === own.doc);

      if (guest && !isUntouched(guest.doc, seedRef.current)) {
        doc = server && !isUntouched(server.content, seedRef.current) ? appendDraft(doc, guest.doc) : guest.doc;
        needsSave = true;
      }

      finish(doc, server ? "saved" : "idle");
      if (needsSave) {
        const ok = await save(doc);
        if (ok && guest) {
          writeLocal(guestKey, null);
          if (!cancelled) setMigratedDraft(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // `save` is stable per owner; reloading on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestKey, ownerKey, userId, slug, subject.kind, subject.id]);

  // ---- Change ------------------------------------------------------------
  const onChange = useCallback(
    (doc: JSONContent) => {
      latest.current = doc;
      pending.current = { doc, meta: meta.current };
      writeLocal(ownerKey, { doc, changedAt: Date.now(), dirty: Boolean(userId) });
      if (!userId) {
        setStatus("device");
        return;
      }
      if (timer.current) window.clearTimeout(timer.current);
      setStatus((prev) => (prev === "offline" ? prev : "saving"));
      timer.current = window.setTimeout(() => void save(doc), SAVE_DELAY_MS);
    },
    [ownerKey, save, userId],
  );

  // ---- Leaving the page --------------------------------------------------
  useEffect(() => {
    if (!userId) return;
    const flush = () => {
      if (!timer.current || !pending.current) return;
      window.clearTimeout(timer.current);
      timer.current = null;
      const body = payload(pending.current.doc, pending.current.meta);
      pending.current = null;
      // keepalive bodies are capped at 64KB; longer notes rely on the local
      // copy and are saved on the next visit.
      if (body.length > 60_000) return;
      void fetch("/api/watch/notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => null);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      // Leaving this sermon (or signing out) sends what is still pending.
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [payload, userId, ownerKey]);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
      inFlight.current?.abort();
    },
    [],
  );

  return { status, loaded, onChange, savedAt, migratedDraft };
}
