"use client";

import { useEffect, useMemo, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  BookOpen,
  Check,
  CloudOff,
  Download,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Mail,
  Smartphone,
  Underline,
} from "lucide-react";
import { toast } from "sonner";

import { NotesHighlight } from "@/components/watch/notes/highlight-mark";
import { EMPTY_DOC, HIGHLIGHT_MARK, seedFromSermon } from "@/components/watch/notes/notes-doc";
import { downloadMarkdown, downloadPdf, downloadText, notesAsText, type NotesExportMeta } from "@/components/watch/notes/notes-export";
import { useNoteSync, type NoteSyncStatus } from "@/components/watch/notes/use-note-sync";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isInFaithFormApp } from "@/lib/watch/app-bridge";
import type { WatchPageData } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

/**
 * The Notes tab: notes for the sermon on screen, saved to the member's
 * account (or kept on this device until they log in), starting from the
 * sermon's outline when the church has one.
 */
export type NotesTabProps = {
  data: WatchPageData;
  /** Ask the shell to open the sign-in dialog. */
  onRequestSignIn: (reason: "notes") => void;
};

function formatDate(iso: string | null, timeZone: string): string | null {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));
  } catch {
    return null;
  }
}

export function NotesTab({ data, onRequestSignIn }: NotesTabProps) {
  const subject = data.subject;
  if (!subject) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <BookOpen className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-[15px] font-semibold">Notes open with the next service</p>
        <p className="text-sm text-muted-foreground">
          When {data.church.name} is live or a past message is playing, you can take notes here.
        </p>
      </div>
    );
  }
  // A new sermon is a new page of notes.
  return <NotesEditor key={`${subject.kind}:${subject.id}`} data={data} subject={subject} onRequestSignIn={onRequestSignIn} />;
}

function NotesEditor({
  data,
  subject,
  onRequestSignIn,
}: NotesTabProps & { subject: NonNullable<WatchPageData["subject"]> }) {
  const sermon = data.sermon;
  const title = sermon?.title ?? "Sermon notes";
  const dateLabel = formatDate(sermon?.date ?? null, data.church.timeZone);
  const seed = useMemo(
    () => (data.settings.notesTemplateEnabled ? seedFromSermon(sermon) : EMPTY_DOC),
    [data.settings.notesTemplateEnabled, sermon],
  );
  const signedIn = Boolean(data.member);
  // Read after mount so the server and first client render agree.
  const [bridged, setBridged] = useState(false);
  useEffect(() => setBridged(isInFaithFormApp()), []);
  const inApp = data.embed === "app" || bridged;

  const sync = useNoteSync({
    slug: data.church.slug,
    subject: { kind: subject.kind, id: subject.id },
    userId: data.member?.userId ?? null,
    title,
    sermonId: sermon?.sermonId ?? null,
    seed,
  });

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        strike: false,
        link: false,
      }),
      NotesHighlight,
    ],
    content: EMPTY_DOC,
    editable: false,
    editorProps: {
      attributes: {
        "aria-label": `Your notes for ${title}`,
        "aria-multiline": "true",
        role: "textbox",
        class: "watch-notes-editor min-h-[240px] px-4 py-3 text-[15px] leading-relaxed outline-none",
      },
    },
    onUpdate: ({ editor: instance }) => sync.onChange(instance.getJSON()),
  });

  // Fill the editor when the notes arrive (and if a saved copy replaces the
  // device copy), without counting that as an edit.
  useEffect(() => {
    if (!editor || !sync.loaded) return;
    editor.commands.setContent(sync.loaded.doc, { emitUpdate: false });
    editor.setEditable(true);
  }, [editor, sync.loaded]);

  useEffect(() => {
    if (sync.migratedDraft) toast.success("The notes you typed before logging in are now saved to your account.");
  }, [sync.migratedDraft]);

  const exportMeta: NotesExportMeta = {
    title,
    churchName: data.church.name,
    speaker: sermon?.speaker ?? null,
    dateLabel,
    passages: sermon?.passages ?? [],
  };

  const currentDoc = (): JSONContent => editor?.getJSON() ?? EMPTY_DOC;

  const emailToMe = async () => {
    if (!signedIn) {
      onRequestSignIn("notes");
      return;
    }
    const res = await fetch("/api/watch/notes/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: data.church.slug, subject: { kind: subject.kind, id: subject.id }, basePath: data.basePath }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { to?: string; error?: string } | null;
    if (res?.ok) toast.success(`Your notes are on their way to ${body?.to ?? "your inbox"}.`);
    else toast.error(body?.error ?? "We couldn't email your notes. Please try again.");
  };

  const copyNotes = async () => {
    try {
      await navigator.clipboard.writeText(notesAsText(currentDoc(), exportMeta));
      toast.success("Notes copied.");
    } catch {
      toast.error("Your browser didn't allow copying. Try downloading instead.");
    }
  };

  return (
    // Edge to edge in the panel: cancels the panel body's padding (px-4/5,
    // py-5), and the sticky toolbar and save bar sit 1.25rem past their edges
    // because sticky offsets count from inside that padding.
    <div className="-mx-4 -my-5 flex min-h-[calc(100%+2.5rem)] flex-col sm:-mx-5">
      <NotesToolbar editor={editor} />

      <div className="flex flex-col gap-3 px-4 pb-2 pt-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-lg font-bold leading-snug">{title}</h2>
          {(sermon?.speaker || dateLabel) && (
            <p className="text-sm text-muted-foreground">{[sermon?.speaker, dateLabel].filter(Boolean).join(" · ")}</p>
          )}
          {sermon?.passages.length ? (
            <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Scripture">
              {sermon.passages.map((passage) => (
                <li key={passage} className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">
                  {passage}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {!signedIn && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-secondary/60 px-3 py-2.5 text-sm">
            <Smartphone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">Log in to save these notes to your account.</span>
            <Button size="sm" variant="outline" onClick={() => onRequestSignIn("notes")}>
              Log in
            </Button>
          </div>
        )}
      </div>

      <div
        className={cn(
          "mx-4 flex-1 rounded-xl border border-border bg-card transition-colors focus-within:border-[color:var(--watch-accent,var(--ring))]",
          !sync.loaded && "opacity-60",
        )}
        aria-busy={!sync.loaded}
      >
        <EditorContent editor={editor} />
      </div>

      <div className="sticky -bottom-5 z-10 mt-3 flex items-center justify-between gap-2 border-t border-border bg-card px-4 py-2">
        <SaveStatus status={sync.status} />
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={emailToMe} aria-label="Email these notes to me">
            <Mail className="size-4" aria-hidden />
            <span className="max-[380px]:sr-only">Email me my notes</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger className="min-h-11 gap-1.5 px-3 font-semibold text-foreground">
              <Download className="size-4" aria-hidden />
              <span className="max-[380px]:sr-only">Save</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bottom-full mb-1 mt-0">
              <DropdownMenuItem onSelect={copyNotes}>Copy notes</DropdownMenuItem>
              {!inApp && <DropdownMenuItem onSelect={() => downloadText(currentDoc(), exportMeta)}>Download as text (.txt)</DropdownMenuItem>}
              {!inApp && <DropdownMenuItem onSelect={() => downloadMarkdown(currentDoc(), exportMeta)}>Download as Markdown (.md)</DropdownMenuItem>}
              {!inApp && (
                <DropdownMenuItem
                  onSelect={() =>
                    void downloadPdf(currentDoc(), exportMeta).catch(() => toast.error("We couldn't make the PDF. Try text instead."))
                  }
                >
                  Download as PDF
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}

function SaveStatus({ status }: { status: NoteSyncStatus }) {
  const view = {
    loading: { icon: <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />, text: "Opening your notes…" },
    device: { icon: <Smartphone className="size-3.5" aria-hidden />, text: "Saved on this device" },
    idle: { icon: <Check className="size-3.5" aria-hidden />, text: "Saves as you type" },
    saving: { icon: <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />, text: "Saving…" },
    saved: { icon: <Check className="size-3.5" aria-hidden />, text: "Saved" },
    offline: { icon: <CloudOff className="size-3.5" aria-hidden />, text: "Saved on this device. Trying again…" },
  }[status];
  return (
    <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground" role="status" aria-live="polite">
      {view.icon}
      <span className="truncate">{view.text}</span>
    </p>
  );
}

function ToolbarButton({
  label,
  active,
  onClick,
  children,
  disabled,
  showLabel = false,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  /** Show the label beside the icon (it is always the accessible name). */
  showLabel?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={showLabel ? undefined : label}
      title={showLabel ? undefined : label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the editor's selection: a mousedown on the toolbar would blur it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
        showLabel ? "px-3 text-sm font-medium" : "w-11",
        active && "bg-secondary text-foreground",
      )}
    >
      {children}
      {showLabel ? <span>{label}</span> : null}
    </button>
  );
}

function NotesToolbar({ editor }: { editor: Editor | null }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: instance }) =>
      instance
        ? {
            bold: instance.isActive("bold"),
            italic: instance.isActive("italic"),
            underline: instance.isActive("underline"),
            highlight: instance.isActive(HIGHLIGHT_MARK),
            bullet: instance.isActive("bulletList"),
            ordered: instance.isActive("orderedList"),
            block: instance.isActive("heading", { level: 2 })
              ? "h2"
              : instance.isActive("heading", { level: 3 })
                ? "h3"
                : "p",
            editable: instance.isEditable,
          }
        : null,
  });

  const chain = () => editor?.chain().focus();
  const disabled = !state?.editable;

  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="sticky -top-5 z-10 flex items-center gap-0.5 overflow-x-auto border-b border-border bg-card px-2 py-1"
    >
      <label className="sr-only" htmlFor="watch-notes-style">
        Paragraph style
      </label>
      <select
        id="watch-notes-style"
        disabled={disabled}
        value={state?.block ?? "p"}
        onChange={(event) => {
          const value = event.target.value;
          if (value === "p") chain()?.setParagraph().run();
          else chain()?.setHeading({ level: value === "h2" ? 2 : 3 }).run();
        }}
        className="h-11 rounded-lg border-0 bg-transparent px-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
      >
        <option value="p">Paragraph</option>
        <option value="h2">Heading</option>
        <option value="h3">Subheading</option>
      </select>
      <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden />
      <ToolbarButton label="Bold" active={state?.bold} disabled={disabled} onClick={() => chain()?.toggleBold().run()}>
        <Bold className="size-4" aria-hidden />
      </ToolbarButton>
      <ToolbarButton label="Italic" active={state?.italic} disabled={disabled} onClick={() => chain()?.toggleItalic().run()}>
        <Italic className="size-4" aria-hidden />
      </ToolbarButton>
      <ToolbarButton label="Underline" active={state?.underline} disabled={disabled} onClick={() => chain()?.toggleUnderline().run()}>
        <Underline className="size-4" aria-hidden />
      </ToolbarButton>
      {/* Labelled, not icon-only: highlighting is the one people look for. */}
      <ToolbarButton
        label="Highlight"
        showLabel
        active={state?.highlight}
        disabled={disabled}
        onClick={() => chain()?.toggleMark(HIGHLIGHT_MARK).run()}
      >
        <Highlighter className="size-4" aria-hidden />
      </ToolbarButton>
      <span className="mx-1 h-6 w-px shrink-0 bg-border" aria-hidden />
      <ToolbarButton label="Bulleted list" active={state?.bullet} disabled={disabled} onClick={() => chain()?.toggleBulletList().run()}>
        <List className="size-4" aria-hidden />
      </ToolbarButton>
      <ToolbarButton label="Numbered list" active={state?.ordered} disabled={disabled} onClick={() => chain()?.toggleOrderedList().run()}>
        <ListOrdered className="size-4" aria-hidden />
      </ToolbarButton>
    </div>
  );
}
