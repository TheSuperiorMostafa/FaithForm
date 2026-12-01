import { FlaskConical } from "lucide-react";

import { PageHeader } from "@/components/admin/page-header";

export const PRACTICE_TITLE = "Onboarding coach";
export const PRACTICE_DESCRIPTION =
  "Try the Church Setup coach a new church's first admin sees, with a sample church.";

export const PRACTICE_STATES = [
  { value: "new", label: "Brand new" },
  { value: "partly", label: "Partly done (3 of 10)" },
  { value: "help", label: "Help requested" },
  { value: "done", label: "All done" },
] as const;

export type PracticeState = (typeof PRACTICE_STATES)[number]["value"];

/** Static header and banner, shared by the practice page and its loading state. */
export function PracticeChrome() {
  return (
    <>
      <PageHeader title={PRACTICE_TITLE} description={PRACTICE_DESCRIPTION} />
      <div
        role="note"
        className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"
      >
        <FlaskConical className="mt-0.5 size-5 shrink-0" aria-hidden />
        <p className="text-[15px]">
          <strong className="font-semibold">Practice — nothing is saved.</strong> &ldquo;Do it for me&rdquo;,
          &ldquo;Show me&rdquo; and Done only change this page. No ticket is sent and no church is touched.
        </p>
      </div>
    </>
  );
}
