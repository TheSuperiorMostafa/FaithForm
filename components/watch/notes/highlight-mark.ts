import { Mark, mergeAttributes } from "@tiptap/react";

import { HIGHLIGHT_MARK } from "@/components/watch/notes/notes-doc";

/**
 * A yellow highlighter for sermon notes: select words and press Highlight
 * (or Ctrl/Cmd+Shift+H). Saved in the note like bold or italic, drawn as
 * <mark>, and carried into the Markdown, PDF and emailed copies.
 *
 * Written here rather than added as @tiptap/extension-highlight: one plain
 * mark with no colours to choose is all the notes need.
 */
export const NotesHighlight = Mark.create({
  name: HIGHLIGHT_MARK,

  parseHTML() {
    return [{ tag: "mark" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["mark", mergeAttributes(HTMLAttributes, { class: "watch-notes-highlight" }), 0];
  },

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => this.editor.commands.toggleMark(this.name),
    };
  },
});
