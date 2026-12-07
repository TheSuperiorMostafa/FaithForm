"use server";

import { getChurchAuth } from "@/lib/auth/church";
import { toUserError } from "@/lib/errors/user-error";
import { featureActionError } from "@/lib/features/guard";
import {
  SMART_SEARCH_QUESTION_MAX,
  isEmptySmartFilter,
  normalizeSmartFilter,
  type PeopleSmartFilter,
} from "@/lib/people/smart-search/filter";
import { parsePeopleQuestion } from "@/lib/people/smart-search/parse";
import { searchPeople } from "@/lib/people/smart-search/query";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

/** Generous for real use (a staff member refining a list), tight for a loop. */
const PER_USER_LIMIT = { limit: 60, windowMs: 60 * 60 * 1000 };
const PER_CHURCH_LIMIT = { limit: 400, windowMs: 24 * 60 * 60 * 1000 };

export type SmartSearchResponse =
  | {
      ok: true;
      understood: true;
      filter: PeopleSmartFilter;
      memberIds: string[];
      unknownGroups: string[];
      /** Part of the question could not be searched; the rest was. */
      partlyUnsupported: boolean;
    }
  | { ok: true; understood: false }
  | { ok: false; error: string };

function todayIn(timeZone: string, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Signed in, in a church, and holding People: the same gate as the page. */
async function peopleReader() {
  const auth = await getChurchAuth();
  if (!auth?.churchId) return { ok: false as const, error: "Sign in to your church to search People." };
  const denied = await featureActionError("people");
  if (denied) return { ok: false as const, error: denied };
  return { ok: true as const, auth };
}

async function runSearch(
  churchId: string,
  churchTimezone: string,
  filter: PeopleSmartFilter,
): Promise<{ memberIds: string[]; unknownGroups: string[] }> {
  const canReadGroups = filter.groups.length === 0 ? true : !(await featureActionError("groups"));
  return searchPeople(
    createClient(),
    { churchId, filter, today: todayIn(churchTimezone) },
    { canReadGroups },
  );
}

/** A plain-language question → the filter it means → the people who fit. */
export async function askPeopleSmartSearch(question: unknown): Promise<SmartSearchResponse> {
  try {
    const gate = await peopleReader();
    if (!gate.ok) return gate;
    const { auth } = gate;

    const text = typeof question === "string" ? question.trim() : "";
    if (text.length < 2) return { ok: false, error: "Type a name, a phone number, or something like “birthdays in June”." };
    if (text.length > SMART_SEARCH_QUESTION_MAX) {
      return { ok: false, error: `Keep the question under ${SMART_SEARCH_QUESTION_MAX} characters.` };
    }

    for (const [key, options] of [
      [`ai-people-search:user:${auth.userId}`, PER_USER_LIMIT],
      [`ai-people-search:church:${auth.churchId}`, PER_CHURCH_LIMIT],
    ] as const) {
      const budget = await checkRateLimit(key, options);
      if (!budget.ok) {
        return {
          ok: false,
          error:
            budget.reason === "limited"
              ? "You've asked a lot of questions in a short time. Wait a while, or use the search box and filters."
              : "Asking questions isn't available right now. Try again in a minute, or use the search box and filters.",
        };
      }
    }

    const today = todayIn(auth.churchTimezone);
    let parsed;
    try {
      parsed = await parsePeopleQuestion({ churchId: auth.churchId, question: text, today });
    } catch (error) {
      // The question can hold a name, so it never goes to the log.
      console.error("[people-smart-search] the question could not be read:", error instanceof Error ? error.name : "unknown");
      return {
        ok: false,
        error:
          error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
            ? "That took too long. Try again, or ask a shorter question."
            : "We couldn't read that question just now. Try again, or use the search box and filters.",
      };
    }
    if (!parsed.understood) return { ok: true, understood: false };

    const result = await runSearch(auth.churchId, auth.churchTimezone, parsed.filter);
    return { ok: true, understood: true, filter: parsed.filter, partlyUnsupported: parsed.partlyUnsupported, ...result };
  } catch (error) {
    return { ok: false, error: toUserError(error, "We couldn't search your people.") };
  }
}

/** Re-run after staff change or remove a part of the filter. No AI involved. */
export async function runPeopleSmartFilter(input: unknown): Promise<SmartSearchResponse> {
  try {
    const gate = await peopleReader();
    if (!gate.ok) return gate;
    const filter = normalizeSmartFilter(input);
    if (isEmptySmartFilter(filter)) return { ok: true, understood: false };
    const result = await runSearch(gate.auth.churchId, gate.auth.churchTimezone, filter);
    return { ok: true, understood: true, filter, partlyUnsupported: false, ...result };
  } catch (error) {
    return { ok: false, error: toUserError(error, "We couldn't search your people.") };
  }
}
