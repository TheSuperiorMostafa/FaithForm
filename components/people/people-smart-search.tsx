"use client";

import { useCallback, useId, useRef, useState } from "react";
import { ArrowLeft, HelpCircle, Pencil, Search, Sparkles } from "lucide-react";

import {
  askPeopleSmartSearch,
  runPeopleSmartFilter,
  type SmartSearchResponse,
} from "@/app/dashboard/people/smart-search-actions";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/input";
import { List } from "@/components/ui/list-row";
import { Select } from "@/components/ui/select";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";
import { MEMBERSHIP_STATUSES } from "@/lib/people/membership-status";
import {
  EMPTY_SMART_FILTER,
  MISSING_FIELDS,
  MONTH_NAMES,
  SMART_SEARCH_EXAMPLES,
  PHONE_MATCHES,
  describeSmartFilter,
  type PeopleSmartFilter,
  type PhoneMatch,
  type SmartFilterChipKey,
} from "@/lib/people/smart-search/filter";
import type { SearchSuggestion } from "@/lib/people/smart-search/suggest";
import { cn } from "@/lib/utils";

type Phase =
  | { kind: "idle" }
  | { kind: "pending"; question: string | null }
  | { kind: "unclear"; question: string }
  | { kind: "error"; message: string; retry: () => void }
  | {
      kind: "done";
      /** The words that were searched, when it came from the box. */
      question: string | null;
      filter: PeopleSmartFilter;
      unknownGroups: string[];
      partlyUnsupported: boolean;
    };

export type SmartSearch = {
  phase: Phase;
  /** True while a question's answer, or an edited filter, decides the list. */
  active: boolean;
  editing: SmartFilterChipKey | "all" | null;
  setEditing: (key: SmartFilterChipKey | "all" | null) => void;
  ask: (question: string) => void;
  applyFilter: (filter: PeopleSmartFilter) => void;
  /** Back to the instant name, phone and email search. */
  reset: () => void;
  /** Open the filter form with nothing chosen yet, at one part of it. */
  chooseFilters: (focus?: SmartFilterChipKey | "all") => void;
};

export function useSmartSearch(onResult: (memberIds: string[] | null) => void): SmartSearch {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [editing, setEditing] = useState<SmartFilterChipKey | "all" | null>(null);
  const latest = useRef(0);

  const run = useCallback(
    async (question: string | null, request: () => Promise<SmartSearchResponse>, retry: () => void) => {
      const id = ++latest.current;
      setPhase({ kind: "pending", question });
      setEditing(null);
      onResult(null);
      let response: SmartSearchResponse;
      try {
        response = await request();
      } catch {
        response = { ok: false, error: "We couldn't search your people. Check your connection and try again." };
      }
      // A newer search started, or the box was cleared, while this one was out.
      if (id !== latest.current) return;
      if (!response.ok) {
        setPhase({ kind: "error", message: response.error, retry });
      } else if (!response.understood) {
        setPhase({ kind: "unclear", question: question ?? "" });
      } else {
        setPhase({
          kind: "done",
          question,
          filter: response.filter,
          unknownGroups: response.unknownGroups,
          partlyUnsupported: response.partlyUnsupported,
        });
        onResult(response.memberIds);
      }
    },
    [onResult],
  );

  const ask = useCallback(
    function ask(question: string) {
      const trimmed = question.trim();
      if (trimmed.length < 2) return;
      void run(trimmed, () => askPeopleSmartSearch(trimmed), () => ask(trimmed));
    },
    [run],
  );

  const applyFilter = useCallback(
    function applyFilter(filter: PeopleSmartFilter) {
      void run(null, () => runPeopleSmartFilter(filter), () => applyFilter(filter));
    },
    [run],
  );

  const reset = useCallback(() => {
    latest.current += 1;
    setPhase({ kind: "idle" });
    setEditing(null);
    onResult(null);
  }, [onResult]);

  const chooseFilters = useCallback((focus: SmartFilterChipKey | "all" = "all") => {
    latest.current += 1;
    setPhase({ kind: "done", question: null, filter: EMPTY_SMART_FILTER, unknownGroups: [], partlyUnsupported: false });
    setEditing(focus);
    onResult([]);
  }, [onResult]);

  return { phase, active: phase.kind !== "idle", editing, setEditing, ask, applyFilter, reset, chooseFilters };
}

const pillClass =
  "inline-flex min-h-11 items-center gap-2 rounded-full border border-accent/50 bg-accent/[0.06] px-4 text-[15px] font-semibold text-foreground transition-colors hover:border-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function SmartSearchLabel() {
  return (
    <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-foreground">
      <Sparkles className="size-5 text-accent" aria-hidden />
      Smart search
    </span>
  );
}

function quoted(text: string): string {
  const trimmed = text.trim();
  return `“${trimmed.length > 60 ? `${trimmed.slice(0, 60)}…` : trimmed}”`;
}

/**
 * Under the empty box: the search takes whole sentences, with examples to
 * tap. Without it, nothing on the page says so until someone guesses.
 */
export function SmartSearchHint({ onExample }: { onExample: (example: string) => void }) {
  return (
    <div role="group" aria-label="Smart search examples" className="flex flex-wrap items-center gap-2">
      <SmartSearchLabel />
      <span className="text-[15px] text-muted-foreground">understands sentences. Try:</span>
      {SMART_SEARCH_EXAMPLES.map((example) => (
        <button key={example} type="button" onClick={() => onExample(example)} className={pillClass}>
          {example}
        </button>
      ))}
    </div>
  );
}

/**
 * While typing words that aren't just a name or number: Smart search is
 * waiting for the end of the sentence, and says so, with the one button that
 * runs it and the ready-made searches the words are the start of (like
 * Gmail's search chips: "birt" → birthdays this month).
 */
export function SmartSearchTyping({
  text,
  instantMatches,
  suggestions,
  showAsk,
  onAsk,
  onPick,
}: {
  text: string;
  instantMatches: number;
  suggestions: SearchSuggestion[];
  showAsk: boolean;
  onAsk: () => void;
  onPick: (suggestion: SearchSuggestion) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent/[0.05] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <SmartSearchLabel />
          <p className="text-[15px] text-muted-foreground">
            {instantMatches > 0
              ? "Names that match are below. For anything else, finish your sentence and press Enter."
              : "Finish your sentence, then press Enter or Search."}
          </p>
        </div>
        {showAsk ? (
          <Button type="button" onClick={onAsk} className="max-w-full">
            <Search aria-hidden />
            <span className="truncate">Search for {quoted(text)}</span>
          </Button>
        ) : null}
      </div>
      {suggestions.length > 0 ? (
        <div role="group" aria-label="Quick searches" className="flex flex-wrap items-center gap-2">
          <span className="text-[15px] text-muted-foreground">Or pick:</span>
          {suggestions.map((suggestion) => (
            <button key={suggestion.id} type="button" onClick={() => onPick(suggestion)} className={pillClass}>
              {suggestion.edit ? <Pencil className="size-4 text-muted-foreground" aria-hidden /> : null}
              {suggestion.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** What Smart search is doing or found: reading, the people, or why not. */
export function SmartSearchPanel({
  search,
  shownCount,
  onClear,
  onExample,
}: {
  search: SmartSearch;
  shownCount: number;
  /** Empty the box and go back to everyone. */
  onClear: () => void;
  onExample: (example: string) => void;
}) {
  const { phase, editing, setEditing, applyFilter } = search;
  const chips = phase.kind === "done" ? describeSmartFilter(phase.filter) : [];

  return (
    <>
      {phase.kind === "done" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-accent/[0.05] p-4 sm:p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <SmartSearchLabel />
              <p className="text-[15px] text-muted-foreground">
                {chips.length === 0 ? (
                  "Choose what to search by below."
                ) : (
                  <>
                    Found{" "}
                    <span className="font-semibold text-foreground">
                      {shownCount === 1 ? "1 person" : `${shownCount} people`}
                    </span>
                    {phase.question ? ` for ${quoted(phase.question)}` : ""}. Tap a part to change it.
                  </>
                )}
              </p>
            </div>
            <Button type="button" variant="outline" onClick={onClear}>
              <ArrowLeft aria-hidden />
              Show everyone
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="What Smart search looked for" className="flex flex-wrap gap-2">
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-label={`Change ${chip.label}`}
                  onClick={() => setEditing(chip.key)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/30 bg-card px-4 text-[15px] font-semibold text-foreground transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {chip.label}
                  <Pencil className="size-4 text-muted-foreground" aria-hidden />
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              aria-expanded={editing !== null}
              onClick={() => setEditing(editing ? null : "all")}
            >
              {editing ? "Close changes" : "Change search"}
            </Button>
          </div>
          {phase.partlyUnsupported ? (
            <p className="text-[15px] text-muted-foreground">
              Part of your search can&apos;t be looked up yet, so these people fit only what&apos;s shown above.
            </p>
          ) : null}
          {phase.unknownGroups.length > 0 ? (
            <p className="text-[15px] text-amber-800 dark:text-amber-300">
              No group is called {phase.unknownGroups.map((name) => `“${name}”`).join(" or ")}. Check the name in
              Groups, then change the search.
            </p>
          ) : null}
          {editing ? (
            <SmartFilterEditor
              key={editing}
              filter={phase.filter}
              focusKey={editing}
              onCancel={() => setEditing(null)}
              onApply={applyFilter}
            />
          ) : null}
        </div>
      ) : null}

      {phase.kind === "pending" ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
            <Sparkles className="size-5 text-accent motion-safe:animate-pulse" aria-hidden />
            {phase.question ? `Smart search is reading ${quoted(phase.question)}…` : "Smart search is finding people…"}
          </p>
          <SmartSearchSkeleton />
        </div>
      ) : null}

      {phase.kind === "error" ? (
        <ErrorState compact title="Smart search didn't work just now" description={phase.message} onRetry={phase.retry} />
      ) : null}

      {phase.kind === "unclear" ? (
        <EmptyState
          compact
          icon={HelpCircle}
          title={`Smart search couldn't tell who ${quoted(phase.question)} means`}
          description="Try one of these, or a name or phone number."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {SMART_SEARCH_EXAMPLES.map((example) => (
                <button key={example} type="button" onClick={() => onExample(example)} className={pillClass}>
                  {example}
                </button>
              ))}
              <Button type="button" variant="outline" onClick={() => search.chooseFilters()}>
                <Pencil aria-hidden />
                Choose filters instead
              </Button>
            </div>
          }
        />
      ) : null}

      {phase.kind === "done" && shownCount === 0 && chips.length > 0 ? (
        <EmptyState
          compact
          icon={Search}
          title="No one fits all of these"
          description="Change or remove a part of the search above to see more people."
          action={
            <Button type="button" variant="outline" onClick={() => setEditing("all")}>
              <Pencil aria-hidden />
              Change search
            </Button>
          }
        />
      ) : null}
    </>
  );
}

/** Mirrors the People list rows while the question is being answered. */
function SmartSearchSkeleton() {
  return (
    <SkeletonContainer label="search results" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2" aria-hidden>
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-11 w-40 rounded-full" />
        <Skeleton className="h-11 w-32 rounded-full" />
      </div>
      <List>
        {Array.from({ length: 5 }).map((_, i) => (
          <li key={i} className="flex items-center gap-2 rounded-2xl">
            <div className="flex min-h-[72px] min-w-0 flex-1 items-center gap-4 px-4 py-3">
              <Skeleton className="size-12 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className={i % 2 === 0 ? "h-5 w-44" : "h-5 w-36"} />
                <Skeleton className="h-4 w-28" />
              </div>
            </div>
          </li>
        ))}
      </List>
    </SkeletonContainer>
  );
}

// ---------------------------------------------------------------------------
// Changing the filter by hand
// ---------------------------------------------------------------------------

const toggleClass = (on: boolean) =>
  cn(
    "inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    on
      ? "border-primary bg-primary text-primary-foreground"
      : "border-border bg-card text-foreground/80 hover:border-accent hover:text-foreground",
  );

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function splitList(text: string): string[] {
  return text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function numberOrNull(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-[15px] font-semibold text-foreground">
          {label}
        </label>
      ) : (
        <span className="text-[15px] font-semibold text-foreground">{label}</span>
      )}
      {children}
    </div>
  );
}

function SmartFilterEditor({
  filter,
  focusKey,
  onApply,
  onCancel,
}: {
  filter: PeopleSmartFilter;
  focusKey: SmartFilterChipKey | "all";
  onApply: (filter: PeopleSmartFilter) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(filter);
  const [places, setPlaces] = useState(filter.places.join(", "));
  const [groups, setGroups] = useState(filter.groups.join(", "));
  const [ageMin, setAgeMin] = useState(filter.ageMin?.toString() ?? "");
  const [ageMax, setAgeMax] = useState(filter.ageMax?.toString() ?? "");
  const [phoneMatch, setPhoneMatch] = useState<PhoneMatch>(filter.phone?.match ?? "starts");
  const [phoneDigits, setPhoneDigits] = useState(filter.phone?.digits ?? "");
  const set = (patch: Partial<PeopleSmartFilter>) => setDraft((prev) => ({ ...prev, ...patch }));
  const focus = (key: SmartFilterChipKey) => focusKey === key;

  return (
    <form
      aria-label="Change search"
      className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        onApply({
          ...draft,
          places: splitList(places),
          groups: splitList(groups),
          ageMin: numberOrNull(ageMin),
          ageMax: numberOrNull(ageMax),
          phone: phoneDigits.replace(/\D/g, "") ? { match: phoneMatch, digits: phoneDigits.replace(/\D/g, "") } : null,
        });
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Name includes" htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={draft.name ?? ""}
            autoFocus={focus("name")}
            onChange={(event) => set({ name: event.target.value || null })}
          />
        </Field>
        <Field label="Name starts with" htmlFor={`${id}-name-start`}>
          <Input
            id={`${id}-name-start`}
            value={draft.nameStartsWith ?? ""}
            autoFocus={focus("nameStartsWith")}
            onChange={(event) => set({ nameStartsWith: event.target.value || null })}
          />
        </Field>
        <Field label="Phone number" htmlFor={`${id}-phone`}>
          <div className="flex gap-2">
            <Select
              aria-label="How the phone number matches"
              value={phoneMatch}
              onChange={(event) => setPhoneMatch(event.target.value as PhoneMatch)}
              className="min-h-11 w-auto min-w-40 shrink-0"
            >
              {PHONE_MATCHES.map((match) => (
                <option key={match.value} value={match.value}>
                  {match.label[0].toUpperCase() + match.label.slice(1)}
                </option>
              ))}
            </Select>
            <Input
              id={`${id}-phone`}
              inputMode="numeric"
              value={phoneDigits}
              autoFocus={focus("phone")}
              placeholder="502"
              onChange={(event) => setPhoneDigits(event.target.value)}
            />
          </div>
        </Field>
        <Field label="Email includes" htmlFor={`${id}-email`}>
          <Input
            id={`${id}-email`}
            value={draft.emailContains ?? ""}
            autoFocus={focus("emailContains")}
            placeholder="gmail"
            onChange={(event) => set({ emailContains: event.target.value || null })}
          />
        </Field>
        <Field label="Lives in (city, state or zip)" htmlFor={`${id}-places`}>
          <Input
            id={`${id}-places`}
            value={places}
            autoFocus={focus("places")}
            placeholder="Somerset, NJ"
            onChange={(event) => setPlaces(event.target.value)}
          />
        </Field>
        <Field label="Age from" htmlFor={`${id}-age-min`}>
          <Input
            id={`${id}-age-min`}
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            value={ageMin}
            autoFocus={focus("age")}
            onChange={(event) => setAgeMin(event.target.value)}
          />
        </Field>
        <Field label="Age to" htmlFor={`${id}-age-max`}>
          <Input
            id={`${id}-age-max`}
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            value={ageMax}
            onChange={(event) => setAgeMax(event.target.value)}
          />
        </Field>
        <Field label="In a group called" htmlFor={`${id}-groups`}>
          <Input
            id={`${id}-groups`}
            value={groups}
            autoFocus={focus("groups")}
            placeholder="Youth, Choir"
            onChange={(event) => setGroups(event.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Gender" htmlFor={`${id}-gender`}>
            <Select
              id={`${id}-gender`}
              value={draft.gender ?? ""}
              autoFocus={focus("gender")}
              onChange={(event) =>
                set({ gender: event.target.value === "male" || event.target.value === "female" ? event.target.value : null })
              }
              className="min-h-11"
            >
              <option value="">Anyone</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </Select>
          </Field>
          <Field label="Active" htmlFor={`${id}-active`}>
            <Select
              id={`${id}-active`}
              value={draft.active ?? ""}
              autoFocus={focus("active")}
              onChange={(event) =>
                set({
                  active:
                    event.target.value === "active" || event.target.value === "inactive" ? event.target.value : null,
                })
              }
              className="min-h-11"
            >
              <option value="">Everyone</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
        </div>
        <Field label="Came on or after" htmlFor={`${id}-since`}>
          <Input
            id={`${id}-since`}
            type="date"
            value={draft.attendedSince ?? ""}
            autoFocus={focus("attendedSince")}
            disabled={draft.neverAttended}
            onChange={(event) => set({ attendedSince: event.target.value || null })}
          />
        </Field>
        <Field label="Hasn't come since" htmlFor={`${id}-not-since`}>
          <Input
            id={`${id}-not-since`}
            type="date"
            value={draft.notAttendedSince ?? ""}
            autoFocus={focus("notAttendedSince")}
            disabled={draft.neverAttended}
            onChange={(event) => set({ notAttendedSince: event.target.value || null })}
          />
        </Field>
      </div>

      <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold text-foreground">
        <input
          type="checkbox"
          className="size-5 accent-primary"
          checked={draft.neverAttended}
          autoFocus={focus("neverAttended")}
          onChange={(event) =>
            set({
              neverAttended: event.target.checked,
              ...(event.target.checked ? { attendedSince: null, notAttendedSince: null } : {}),
            })
          }
        />
        Never attended
      </label>

      <Field label="Birthday in">
        <div role="group" aria-label="Birthday in" className="flex flex-wrap gap-2">
          {MONTH_NAMES.map((month, index) => (
            <button
              key={month}
              type="button"
              aria-pressed={draft.birthdayMonths.includes(index + 1)}
              autoFocus={focus("birthdayMonths") && index === 0}
              onClick={() =>
                set({ birthdayMonths: toggle(draft.birthdayMonths, index + 1).sort((a, b) => a - b) })
              }
              className={toggleClass(draft.birthdayMonths.includes(index + 1))}
            >
              {month.slice(0, 3)}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Anniversary in">
        <div role="group" aria-label="Anniversary in" className="flex flex-wrap gap-2">
          {MONTH_NAMES.map((month, index) => (
            <button
              key={month}
              type="button"
              aria-pressed={draft.anniversaryMonths.includes(index + 1)}
              autoFocus={focus("anniversaryMonths") && index === 0}
              onClick={() =>
                set({ anniversaryMonths: toggle(draft.anniversaryMonths, index + 1).sort((a, b) => a - b) })
              }
              className={toggleClass(draft.anniversaryMonths.includes(index + 1))}
            >
              {month.slice(0, 3)}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Membership status">
        <div role="group" aria-label="Membership status" className="flex flex-wrap gap-2">
          {MEMBERSHIP_STATUSES.map((status, index) => (
            <button
              key={status.value}
              type="button"
              aria-pressed={draft.statuses.includes(status.value)}
              autoFocus={focus("statuses") && index === 0}
              onClick={() => set({ statuses: toggle(draft.statuses, status.value) })}
              className={toggleClass(draft.statuses.includes(status.value))}
            >
              {status.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Missing">
        <div role="group" aria-label="Missing" className="flex flex-wrap gap-2">
          {MISSING_FIELDS.map((field, index) => (
            <button
              key={field.value}
              type="button"
              aria-pressed={draft.missing.includes(field.value)}
              autoFocus={focus("missing") && index === 0}
              onClick={() =>
                set({
                  missing: toggle(draft.missing, field.value),
                  has: draft.has.filter((value) => value !== field.value),
                })
              }
              className={toggleClass(draft.missing.includes(field.value))}
            >
              {field.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Has">
        <div role="group" aria-label="Has" className="flex flex-wrap gap-2">
          {MISSING_FIELDS.map((field, index) => (
            <button
              key={field.value}
              type="button"
              aria-pressed={draft.has.includes(field.value)}
              autoFocus={focus("has") && index === 0}
              onClick={() =>
                set({
                  has: toggle(draft.has, field.value),
                  missing: draft.missing.filter((value) => value !== field.value),
                })
              }
              className={toggleClass(draft.has.includes(field.value))}
            >
              {field.label.replace(/^No (\w)/, (_, first: string) => first.toUpperCase())}
            </button>
          ))}
        </div>
      </Field>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg">
          <Search aria-hidden />
          Show these people
        </Button>
        <Button type="button" size="lg" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
