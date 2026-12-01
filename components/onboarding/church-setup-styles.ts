/**
 * Copy and geometry shared by the Church Setup checklist, its launcher sheet,
 * the admin practice page and their loading states, so a skeleton and the
 * real checklist line up pixel for pixel. No React here: server files read it.
 */

export const CHURCH_SETUP_HREF = "/dashboard/church-setup";

export const CHURCH_SETUP_TITLE = "Welcome to FaithForm!";
export const CHURCH_SETUP_DESCRIPTION =
  "Let's get your church up and running. Complete what you can, and we'll personally help you with the rest.";
export const CHURCH_SETUP_EYEBROW = "Church Setup";
export const CHURCH_SETUP_PROGRESS_LABEL = "Your setup progress";
export const SETUP_MEETING_TITLE = "Your personal setup meeting";
export const SETUP_MEETING_DESCRIPTION =
  "We'll help you finish everything you need: your website, app and online giving, and anything you asked us to do.";

export const SETUP_CELEBRATION_TITLE = "Your church is set up!";
export const SETUP_CELEBRATION_DESCRIPTION =
  "Everything is done or in our hands. We'll finish the rest with you at your setup meeting.";

/** The card around the checklist on the full page. */
export const SETUP_CARD_CLASS = "rounded-3xl p-5 sm:p-8";

/**
 * One row. On the page: stacks on a phone, one line on wider screens. In the
 * narrow sheet: a row with buttons stacks them under the text; a row that
 * only states something ("Done", "Setup call") keeps it on the right.
 */
export function setupRowClass(variant: "page" | "sheet", hasButtons = true): string {
  if (variant === "page") return "flex min-h-[76px] flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-4";
  return hasButtons ? "flex min-h-[76px] flex-col gap-3 py-4" : "flex min-h-[76px] flex-row items-center gap-3 py-4";
}

export function setupActionsClass(variant: "page" | "sheet", hasButtons = true): string {
  if (variant === "page") return "flex flex-wrap items-center gap-2 pl-10 sm:shrink-0 sm:justify-end sm:pl-0";
  return hasButtons ? "flex flex-wrap items-center gap-2 pl-10" : "flex shrink-0 items-center gap-2";
}

/** The setup-meeting card: side by side on the page, stacked in the sheet. */
export function setupMeetingClass(variant: "page" | "sheet"): string {
  return variant === "page"
    ? "mt-6 flex flex-col gap-4 border-t border-border pt-6 lg:flex-row lg:items-center lg:justify-between"
    : "mt-6 flex flex-col gap-4 border-t border-border pt-6";
}

export function setupMeetingActionsClass(variant: "page" | "sheet"): string {
  return variant === "page" ? "flex flex-wrap gap-2 pl-10 lg:shrink-0 lg:pl-0" : "flex flex-wrap gap-2 pl-10";
}
