"use client";

import { useId, useRef, useState } from "react";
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
  SMART_SEARCH_QUESTION_MAX,
  describeSmartFilter,
  type PeopleSmartFilter,
  type SmartFilterChipKey,
} from "@/lib/people/smart-search/filter";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  "Birthdays in June",
  "Members who haven't come since September",
  "Kids under 10",
  "People who live in Somerset",
];

type Phase =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "unclear" }
  | { kind: "error"; message: string; retry: () => void }
  | {
      kind: "done";
      filter: PeopleSmartFilter;
      unknownGroups: string[];
      partlyUnsupported: boolean;
    };

type Props = {
  /** The people who fit, by id, or null while there is no answer to show. */
  onResult: (memberIds: string[] | null) => void;
  onClose: () => void;
  /** How many of the matches are in the list below. */
  shownCount: number;
};

/**
 * "Ask a question" on People. The question becomes a filter shown as chips;
 * the people who fit appear in the usual list, with the usual actions.
 */
export function PeopleSmartSearch({ onResult, onClose, shownCount }: Props) {
  const [question, setQuestion] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [editing, setEditing] = useState<SmartFilterChipKey | "all" | null>(null);
  const latest = useRef(0);
  const inputId = useId();

  async function run(request: () => Promise<SmartSearchResponse>, retry: () => void) {
    const id = ++latest.current;
    setPhase({ kind: "pending" });
    setEditing(null);
    onResult(null);
    let response: SmartSearchResponse;
    try {
      response = await request();
    } catch {
      response = { ok: false, error: "We couldn't search your people. Check your connection and try again." };
    }
    // A newer question was asked while this one was out.
    if (id !== latest.current) return;
    if (!response.ok) {
      setPhase({ kind: "error", message: response.error, retry });
    } else if (!response.understood) {
      setPhase({ kind: "unclear" });
    } else {
      setPhase({
        kind: "done",
        filter: response.filter,
        unknownGroups: response.unknownGroups,
        partlyUnsupported: response.partlyUnsupported,
      });
      onResult(response.memberIds);
    }
  }

  function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 3) return;
    void run(() => askPeopleSmartSearch(trimmed), () => ask(trimmed));
  }

  function applyFilter(filter: PeopleSmartFilter) {
    void run(() => runPeopleSmartFilter(filter), () => applyFilter(filter));
  }

  const chips = phase.kind === "done" ? describeSmartFilter(phase.filter) : [];

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          ask(question);
        }}
      >
        <div className="relative flex-1">
          <label htmlFor={inputId} className="sr-only">
            Ask about your people
          </label>
          <Sparkles
            className="pointer-events-none absolute left-5 top-1/2 size-6 -translate-y-1/2 text-accent"
            aria-hidden
          />
          <input
            id={inputId}
            type="search"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={SMART_SEARCH_QUESTION_MAX}
            placeholder="Ask, for example “birthdays in June”"
            autoComplete="off"
            autoFocus
            className="min-h-14 w-full rounded-2xl border-[1.5px] border-accent/60 bg-card pl-14 pr-5 text-lg text-foreground shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
        </div>
        <div className="flex gap-2">
          <Button
            type="submit"
            size="lg"
            className="min-h-14 flex-1 sm:flex-none"
            disabled={phase.kind === "pending" || question.trim().length < 3}
          >
            <Search aria-hidden />
            {phase.kind === "pending" ? "Searching…" : "Find people"}
          </Button>
          <Button type="button" size="lg" variant="outline" className="min-h-14" onClick={onClose}>
            <ArrowLeft aria-hidden />
            Back to all people
          </Button>
        </div>
      </form>

      {phase.kind === "idle" ? (
        <div className="flex flex-col gap-3">
          <p className="text-[15px] text-muted-foreground">
            Ask in your own words. You can search by birthday, anniversary, age, where people live, membership status, groups and
            when they last came. Only your question is sent to be understood; no one&apos;s details are.
          </p>
          <div role="group" aria-label="Example questions" className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setQuestion(example);
                  ask(example);
                }}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-5 text-[15px] font-semibold text-foreground/80 transition-colors hover:border-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {example}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {phase.kind === "done" ? (
        <div className="flex flex-col gap-3" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            {chips.length > 0 ? (
              <p className="text-[15px] text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {shownCount === 1 ? "1 person" : `${shownCount} people`}
                </span>{" "}
                {shownCount === 1 ? "fits" : "fit"}
              </p>
            ) : null}
            <div role="group" aria-label="What we searched for" className="flex flex-wrap gap-2">
              {chips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-label={`Change ${chip.label}`}
                  aria-expanded={editing !== null}
                  onClick={() => setEditing(chip.key)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/30 bg-primary/[0.06] px-4 text-[15px] font-semibold text-foreground transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-accent/10"
                >
                  {chip.label}
                  <Pencil className="size-4 text-muted-foreground" aria-hidden />
                </button>
              ))}
            </div>
            <Button type="button" variant="ghost" onClick={() => setEditing(editing ? null : "all")}>
              {editing ? "Close changes" : "Change search"}
            </Button>
          </div>
          {phase.partlyUnsupported ? (
            <p className="text-[15px] text-muted-foreground">
              Part of your question can&apos;t be searched yet, so these people fit only what&apos;s shown above.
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

      {phase.kind === "pending" ? <SmartSearchSkeleton /> : null}

      {phase.kind === "error" ? (
        <ErrorState compact title="We couldn't search just now" description={phase.message} onRetry={phase.retry} />
      ) : null}

      {phase.kind === "unclear" ? (
        <EmptyState
          compact
          icon={HelpCircle}
          title="We couldn't tell who to look for"
          description="Try naming one thing to search by, such as “birthdays in June”, “people in Somerset” or “visitors who came since March”."
          action={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPhase({ kind: "done", filter: EMPTY_SMART_FILTER, unknownGroups: [], partlyUnsupported: false });
                setEditing("all");
              }}
            >
              Choose filters instead
            </Button>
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
    </div>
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
              onClick={() => set({ missing: toggle(draft.missing, field.value) })}
              className={toggleClass(draft.missing.includes(field.value))}
            >
              {field.label}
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
