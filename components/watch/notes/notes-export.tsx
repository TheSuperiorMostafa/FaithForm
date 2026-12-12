"use client";

import type { JSONContent } from "@tiptap/react";

import { HIGHLIGHT_MARK, docToMarkdown, docToPlainText } from "@/components/watch/notes/notes-doc";

/**
 * Downloads a member's notes as text, Markdown or PDF. Everything happens in
 * the browser: the notes never leave the device to be converted.
 */

export type NotesExportMeta = {
  title: string;
  churchName: string;
  speaker: string | null;
  dateLabel: string | null;
  passages: string[];
};

function filename(meta: NotesExportMeta, extension: string): string {
  const base = meta.title.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "sermon-notes";
  return `${base}-notes.${extension}`;
}

function headerLines(meta: NotesExportMeta): string[] {
  return [
    [meta.speaker, meta.dateLabel].filter(Boolean).join(" · "),
    meta.passages.length ? meta.passages.join(", ") : "",
    meta.churchName,
  ].filter(Boolean);
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function notesAsText(doc: JSONContent, meta: NotesExportMeta): string {
  return [meta.title, ...headerLines(meta), "", docToPlainText(doc)].join("\n");
}

export function downloadText(doc: JSONContent, meta: NotesExportMeta): void {
  save(new Blob([notesAsText(doc, meta)], { type: "text/plain;charset=utf-8" }), filename(meta, "txt"));
}

export function downloadMarkdown(doc: JSONContent, meta: NotesExportMeta): void {
  const header = [`# ${meta.title}`, ...headerLines(meta).map((line) => `_${line}_`)].join("\n\n");
  save(
    new Blob([`${header}\n\n${docToMarkdown(doc)}\n`], { type: "text/markdown;charset=utf-8" }),
    filename(meta, "md"),
  );
}

type Run = { text: string; bold?: boolean; italic?: boolean; underline?: boolean; highlight?: boolean };

function runs(node: JSONContent): Run[] {
  if (node.type === "text") {
    const marks = new Set((node.marks ?? []).map((mark) => mark.type));
    return [
      {
        text: node.text ?? "",
        bold: marks.has("bold"),
        italic: marks.has("italic"),
        underline: marks.has("underline"),
        highlight: marks.has(HIGHLIGHT_MARK),
      },
    ];
  }
  if (node.type === "hardBreak") return [{ text: "\n" }];
  return (node.content ?? []).flatMap(runs);
}

/** PDF via @react-pdf, loaded only when someone asks for one. */
export async function downloadPdf(doc: JSONContent, meta: NotesExportMeta): Promise<void> {
  const { Document, Page, Text, View, StyleSheet, pdf } = await import("@react-pdf/renderer");

  const styles = StyleSheet.create({
    page: { padding: 48, fontSize: 11, fontFamily: "Helvetica", color: "#1f2937" },
    title: { fontSize: 20, fontFamily: "Helvetica-Bold", marginBottom: 6, color: "#0f172a" },
    meta: { fontSize: 10, color: "#64748b", marginBottom: 2 },
    rule: { borderBottomWidth: 1, borderBottomColor: "#e2e8f0", marginVertical: 14 },
    paragraph: { lineHeight: 1.55, marginBottom: 8 },
    h2: { fontSize: 15, fontFamily: "Helvetica-Bold", marginTop: 12, marginBottom: 6 },
    h3: { fontSize: 13, fontFamily: "Helvetica-Bold", marginTop: 10, marginBottom: 4 },
    item: { flexDirection: "row", marginBottom: 4, lineHeight: 1.5 },
    marker: { width: 18 },
    itemBody: { flex: 1 },
  });

  const inline = (node: JSONContent, key: string) =>
    runs(node).map((run, index) => (
      <Text
        key={`${key}-${index}`}
        style={{
          fontFamily: run.bold && run.italic ? "Helvetica-BoldOblique" : run.bold ? "Helvetica-Bold" : run.italic ? "Helvetica-Oblique" : "Helvetica",
          textDecoration: run.underline ? "underline" : "none",
          ...(run.highlight ? { backgroundColor: "#fde68a" } : {}),
        }}
      >
        {run.text}
      </Text>
    ));

  const block = (node: JSONContent, key: string, depth = 0): React.ReactNode => {
    switch (node.type) {
      case "paragraph":
        return (
          <Text key={key} style={styles.paragraph}>
            {inline(node, key)}
          </Text>
        );
      case "heading":
        return (
          <Text key={key} style={Number(node.attrs?.level) === 2 ? styles.h2 : styles.h3}>
            {inline(node, key)}
          </Text>
        );
      case "horizontalRule":
        return <View key={key} style={styles.rule} />;
      case "bulletList":
      case "orderedList":
        return (
          <View key={key} style={{ marginLeft: depth * 14, marginBottom: 6 }}>
            {(node.content ?? []).map((item, index) => {
              const [first, ...rest] = item.content ?? [];
              return (
                <View key={`${key}-${index}`}>
                  <View style={styles.item}>
                    <Text style={styles.marker}>{node.type === "orderedList" ? `${index + 1}.` : "•"}</Text>
                    <Text style={styles.itemBody}>{first ? inline(first, `${key}-${index}`) : ""}</Text>
                  </View>
                  {rest.map((child, childIndex) => block(child, `${key}-${index}-${childIndex}`, depth + 1))}
                </View>
              );
            })}
          </View>
        );
      default:
        return node.content ? (
          <Text key={key} style={styles.paragraph}>
            {inline(node, key)}
          </Text>
        ) : null;
    }
  };

  const file = (
    <Document title={`${meta.title} notes`} author={meta.churchName}>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>{meta.title}</Text>
        {headerLines(meta).map((line) => (
          <Text key={line} style={styles.meta}>
            {line}
          </Text>
        ))}
        <View style={styles.rule} />
        {(doc.content ?? []).map((node, index) => block(node, `b${index}`))}
      </Page>
    </Document>
  );

  save(await pdf(file).toBlob(), filename(meta, "pdf"));
}
