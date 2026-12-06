import assert from "node:assert/strict";
import test from "node:test";
import JSZip from "jszip";
import type { RenderedVerse } from "@/lib/bible/types";
import { renderSimplePptx } from "@/lib/sermon-builder/pptx";
import { renderSermonPptx, splitVersePerSlide } from "@/lib/sermon/export-pptx";
import type { Sermon } from "@/types/sermon";

function verse(number: number, plainText: string): RenderedVerse {
  return { number, plainText, segments: [] };
}

const verses = [
  verse(1, "In the beginning was the Word, and the Word was with God, and the Word was God."),
  verse(2, "He was in the beginning with God."),
  verse(3, "All things were made through him."),
  verse(4, "In him was life, and the life was the light of men."),
];

async function slideFiles(buffer: Buffer): Promise<string[]> {
  const zip = await JSZip.loadAsync(buffer);
  return Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
}

test("simple PowerPoint: one verse per slide gives each verse its own screen", async () => {
  const input = {
    title: "The Word",
    themeId: "midnight",
    translation: "KJV",
    passages: [{ verses, bookName: "John", chapter: 1 }],
  };

  const fill = await slideFiles(await renderSimplePptx(input));
  assert.equal(fill.length, 2, "fill screen packs the four short verses onto one slide");

  const buffer = await renderSimplePptx({ ...input, slideLayout: "verse" });
  const slides = await slideFiles(buffer);
  assert.equal(slides.length, 1 + verses.length, "title slide plus one per verse");

  const zip = await JSZip.loadAsync(buffer);
  const third = await zip.file(slides[2]!)!.async("string");
  assert.match(third, /He was in the beginning with God\./);
  assert.match(third, /John 1:2/);
  assert.doesNotMatch(third, /All things were made/);
});

test("advanced PowerPoint: one verse per slide splits on verse numbers", async () => {
  const text = "[16] For God so loved the world. [17] For God did not send his Son. [18] Whoever believes is not condemned. (ESV)";
  assert.deepEqual(splitVersePerSlide(text), [
    "[16] For God so loved the world.",
    "[17] For God did not send his Son.",
    "[18] Whoever believes is not condemned. (ESV)",
  ]);
  assert.deepEqual(splitVersePerSlide("No verse numbers here."), ["No verse numbers here."]);

  const sermon = {
    title: "Loved",
    topic: "Love",
    scripture_refs: ["John 3:16-18"],
    content: null,
  } as unknown as Sermon;
  const passages = [{ ref: "John 3:16-18", text, translation: "ESV" }];

  assert.equal((await slideFiles(await renderSermonPptx(sermon, passages))).length, 2);
  assert.equal(
    (await slideFiles(await renderSermonPptx(sermon, passages, { slideLayout: "verse" }))).length,
    4,
  );
});
