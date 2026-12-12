import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("plan date, title and times are edited from the pencil on each time", () => {
  const editor = read("components/service-plans/editor/plan-editor.tsx");
  assert.doesNotMatch(editor, /Add or change times/);
  assert.doesNotMatch(editor, /date and title"/);
  assert.match(editor, /<Pencil aria-hidden className="size-4 text-primary dark:text-accent" \/>/);
  // One dialog holds the date, title, series and times.
  assert.match(editor, /<PlanDetailsDialog/);
  assert.doesNotMatch(editor, /PlanTimesDialog/);
  const dialog = read("components/service-plans/editor/plan-times-dialog.tsx");
  assert.match(dialog, /id="plan-date"/);
  assert.match(dialog, /id="plan-title"/);
  assert.match(dialog, /id="plan-series"/);
  assert.match(dialog, /updatePlanAction\(/);
  assert.match(dialog, /updatePlanTimesAction\(/);
  assert.match(dialog, /Add a time/);
  // Only touched times are replaced, so a title change never needs a service time.
  assert.match(dialog, /if \(timesTouched\)/);
});

test("an open item uses the page width instead of a fixed narrow column", () => {
  const editor = read("components/service-plans/editor/plan-editor.tsx");
  assert.match(editor, /xl:pr-\[calc\(100%_-_560px\)\]/);
  assert.doesNotMatch(editor, /xl:pr-\[460px\]/);
  const panel = read("components/service-plans/editor/item-panel.tsx");
  assert.match(panel, /xl:w-\[clamp\(460px,calc\(50vw_-_44px\),1100px\)\]/);
  assert.match(panel, /min-\[1360px\]:grid-cols-2/);
});
