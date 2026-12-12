import type { JSONContent } from "@tiptap/react";

import type { WatchSermonHeader } from "@/lib/watch/types";

/**
 * Pure helpers for sermon notes documents (TipTap JSON): the starting
 * outline, plain-text and Markdown export, and merging a guest draft into a
 * saved note. No editor or DOM here, so it is safe anywhere.
 */

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

/** The mark name for highlighted words (see highlight-mark.ts). */
export const HIGHLIGHT_MARK = "highlight";

function text(value: string): JSONContent {
  return { type: "text", text: value };
}

function paragraph(value?: string, marks?: JSONContent["marks"]): JSONContent {
  return value
    ? { type: "paragraph", content: [{ ...text(value), ...(marks ? { marks } : {}) }] }
    : { type: "paragraph" };
}

function heading(level: 2 | 3, value: string): JSONContent {
  return { type: "heading", attrs: { level }, content: [text(value)] };
}

function bullets(items: string[]): JSONContent {
  return {
    type: "bulletList",
    content: items.map((item) => ({ type: "listItem", content: [paragraph(item || undefined)] })),
  };
}

/**
 * The note a new sermon opens with: the outline's points as headings with a
 * blank bullet under each to fill in, so the member follows along rather
 * than copying the slides. Without an outline, an empty page.
 */
export function seedFromSermon(sermon: WatchSermonHeader | null): JSONContent {
  const outline = sermon?.outline;
  if (!outline) return EMPTY_DOC;

  const content: JSONContent[] = [];
  if (outline.intro) content.push(paragraph(outline.intro, [{ type: "italic" }]));
  outline.points.forEach((point, index) => {
    content.push(heading(3, `${index + 1}. ${point.title}`));
    if (point.scripture) content.push(paragraph(point.scripture, [{ type: "bold" }]));
    content.push(bullets([""]));
  });
  if (outline.application) {
    content.push(heading(3, "Apply it"));
    content.push(paragraph(outline.application, [{ type: "italic" }]));
    content.push(bullets([""]));
  }
  content.push(heading(3, "My takeaway"));
  content.push(paragraph());
  return { type: "doc", content };
}

function inlineText(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(inlineText).join("");
}

function inlineMarkdown(node: JSONContent): string {
  if (node.type === "hardBreak") return "  \n";
  if (node.type !== "text") return (node.content ?? []).map(inlineMarkdown).join("");
  let value = (node.text ?? "").replace(/([\\`*_[\]#])/g, "\\$1");
  if (!value.trim()) return value;
  const marks = new Set((node.marks ?? []).map((mark) => mark.type));
  if (marks.has("bold")) value = `**${value}**`;
  if (marks.has("italic")) value = `_${value}_`;
  if (marks.has("underline")) value = `<u>${value}</u>`;
  if (marks.has(HIGHLIGHT_MARK)) value = `==${value}==`;
  return value;
}

function blocks(
  node: JSONContent,
  render: (inline: JSONContent) => string,
  markdown: boolean,
  depth = 0,
): string[] {
  const indent = "  ".repeat(depth);
  switch (node.type) {
    case "doc":
      return (node.content ?? []).flatMap((child) => blocks(child, render, markdown, depth));
    case "paragraph":
      return [render(node)];
    case "heading": {
      const level = Number(node.attrs?.level ?? 2);
      return [markdown ? `${"#".repeat(Math.min(level, 6))} ${render(node)}` : render(node).toUpperCase()];
    }
    case "bulletList":
    case "orderedList": {
      const ordered = node.type === "orderedList";
      const lines = (node.content ?? []).flatMap((item, index) => {
        const [first, ...rest] = item.content ?? [];
        const marker = ordered ? `${index + 1}.` : markdown ? "-" : "•";
        const head = `${indent}${marker} ${first ? render(first) : ""}`;
        const tail = rest.flatMap((child) => blocks(child, render, markdown, depth + 1));
        return [head, ...tail];
      });
      return [lines.join("\n")];
    }
    case "blockquote":
      return (node.content ?? [])
        .flatMap((child) => blocks(child, render, markdown, depth))
        .map((line) => `> ${line}`);
    default:
      return node.content ? [render(node)] : [];
  }
}

export function docToPlainText(doc: JSONContent): string {
  return blocks(doc, inlineText, false)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function docToMarkdown(doc: JSONContent): string {
  return blocks(doc, inlineMarkdown, true)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Most highlights an emailed copy lists; a note is rarely near this. */
const HIGHLIGHTS_MAX = 100;

function isHighlighted(node: JSONContent): boolean {
  return node.type === "text" && (node.marks ?? []).some((mark) => mark.type === HIGHLIGHT_MARK);
}

/**
 * The highlighted passages in a note, in order: neighbouring highlighted
 * words in one paragraph, heading or list line join into one passage. Used
 * for the "Your highlights" list in the emailed copy.
 */
export function docHighlights(doc: JSONContent): string[] {
  const found: string[] = [];
  const visit = (node: JSONContent) => {
    if (found.length >= HIGHLIGHTS_MAX) return;
    const children = node.content ?? [];
    if (!children.some((child) => child.type === "text")) {
      children.forEach(visit);
      return;
    }
    // A text block: collect runs of highlighted text.
    let run = "";
    const flush = () => {
      const passage = run.replace(/\s+/g, " ").trim();
      if (passage && found.length < HIGHLIGHTS_MAX) found.push(passage);
      run = "";
    };
    for (const child of children) {
      if (isHighlighted(child)) run += child.text ?? "";
      else if (child.type === "hardBreak" && run) run += " ";
      else flush();
    }
    flush();
  };
  visit(doc);
  return found;
}

/** True when the member has written nothing (an untouched outline counts as empty). */
export function isUntouched(doc: JSONContent, seed: JSONContent): boolean {
  return JSON.stringify(doc) === JSON.stringify(seed) || docToPlainText(doc) === "";
}

/**
 * Puts notes typed before signing in under the notes already saved to the
 * account, with a divider, so neither is lost.
 */
export function appendDraft(saved: JSONContent, draft: JSONContent): JSONContent {
  return {
    type: "doc",
    content: [
      ...(saved.content ?? []),
      { type: "horizontalRule" },
      heading(3, "Notes from before you logged in"),
      ...(draft.content ?? []),
    ],
  };
}

export function isDoc(value: unknown): value is JSONContent {
  return Boolean(value) && typeof value === "object" && (value as JSONContent).type === "doc";
}
