"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, CheckSquare, FileSpreadsheet, Plus, Search, UserPlus, Users } from "lucide-react";

import { ProfileAvatar } from "@/components/dashboard/profile-avatar";
import { ImportPeopleDialog } from "@/components/people/import-people-dialog";
import { MemberFormPanel } from "@/components/people/member-form-panel";
import { PeopleBulkBar } from "@/components/people/people-bulk-bar";
import {
  countPeople,
  filterPeople,
  fullName,
  getInitials,
  personContext,
  personStatus,
  sortPeople,
  type PeopleFilter,
  type PeopleSort,
} from "@/components/people/people-format";
import {
  SmartSearchHint,
  SmartSearchPanel,
  SmartSearchTyping,
  useSmartSearch,
} from "@/components/people/people-smart-search";
import { PEOPLE_DESCRIPTION, PeopleTabs } from "@/components/people/people-tabs";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { List, ListRow } from "@/components/ui/list-row";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { MEMBERSHIP_STATUSES, type MembershipStatus } from "@/lib/people/membership-status";
import { SMART_SEARCH_QUESTION_MAX, shouldAskQuestion } from "@/lib/people/smart-search/filter";
import { suggestSearches } from "@/lib/people/smart-search/suggest";
import type { ChurchMember } from "@/lib/queries/members";
import { cn } from "@/lib/utils";

type PeopleManagerProps = {
  initialMembers: ChurchMember[];
  isAdmin: boolean;
  canEdit?: boolean;
  /**
   * Whether the church offers the member app. When it does, every person
   * shows whether they are on it; when it does not, the question is noise.
   */
  showAppStatus?: boolean;
  /** People connected to an app account, by member id. */
  appConnections?: Record<string, { linkedAt: string }>;
  /** The photo someone set in the app, by member id. Initials without one. */
  appPhotos?: Record<string, string>;
  /** The "Needs your attention" card, drawn between the header and the list. */
  attention?: React.ReactNode;
  /** Pastors and admins also get the Prayer tab. */
  showPrayer?: boolean;
};

export function PeopleManager({
  initialMembers,
  isAdmin,
  canEdit = isAdmin,
  showAppStatus = false,
  appConnections = {},
  appPhotos = {},
  attention,
  showPrayer = false,
}: PeopleManagerProps) {
  const [members, setMembers] = useState(initialMembers);
  // The panels above the list change People too — confirming someone from the
  // app adds a person, moving a connection retires one — and each of those
  // re-renders this page with the new list. Take it, rather than keep showing
  // the list as it was when the page first loaded.
  useEffect(() => {
    setMembers(initialMembers);
  }, [initialMembers]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PeopleFilter>("all");
  const [membershipStatus, setMembershipStatus] = useState<MembershipStatus | "all">("all");
  const [sortBy, setSortBy] = useState<PeopleSort>("last-name");
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<"create" | "edit">("edit");
  const [selectedMember, setSelectedMember] = useState<ChurchMember | null>(
    null,
  );
  /** The person just added, so their panel can offer the next steps. */
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  /** Bumped by "Add another" so the add form starts clean every time. */
  const [createKey, setCreateKey] = useState(0);
  /** Multiselect: tapping a row selects it instead of opening it. */
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const returnFocus = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [importOpen, setImportOpen] = useState(false);

  const isOnApp = useCallback(
    (memberId: string) => showAppStatus && Boolean(appConnections[memberId]),
    [showAppStatus, appConnections],
  );

  const counts = useMemo(() => countPeople(members, isOnApp), [members, isOnApp]);

  /** The people a searched question found, once it is answered. */
  const [smartIds, setSmartIds] = useState<Set<string> | null>(null);
  const onSmartResult = useCallback((ids: string[] | null) => setSmartIds(ids ? new Set(ids) : null), []);
  const smart = useSmartSearch(onSmartResult);
  const { ask: smartAsk, reset: smartReset } = smart;
  const smartOpen = smart.active;

  /** As-you-type matches on name, phone and email. */
  const instantMembers = useMemo(
    () => filterPeople(members, { search, filter, sortBy, isOnApp, membershipStatus }),
    [members, search, filter, sortBy, isOnApp, membershipStatus],
  );

  const filteredMembers = useMemo(() => {
    if (!smartOpen) return instantMembers;
    // The answer is a list of ids; the rows are the ones this page already
    // shows, so edits made here appear in the results too.
    return smartIds ? sortPeople(members.filter((member) => smartIds.has(member.id)), sortBy) : [];
  }, [smartOpen, instantMembers, smartIds, members, sortBy]);

  const offerSearch = !smartOpen && shouldAskQuestion(search, instantMembers.length);
  const suggestions = useMemo(
    () => (smartOpen ? [] : suggestSearches(search, new Date().toLocaleDateString("en-CA"))),
    [smartOpen, search],
  );
  const showSuggestions = offerSearch || suggestions.length > 0;

  /** Put words in the box and run them, for the examples Smart search offers. */
  const runExample = useCallback(
    (example: string) => {
      setSearch(example);
      smartAsk(example);
    },
    [smartAsk],
  );
  const clearSearch = useCallback(() => {
    setSearch("");
    smartReset();
  }, [smartReset]);

  const openCreatePanel = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setSelectedMember(null);
    setJustAddedId(null);
    setCreateKey((key) => key + 1);
    setPanelMode("create");
    setPanelOpen(true);
  }, []);

  // Home's "Add a person" links here with ?add=1. Open the form, then drop the
  // flag so a refresh doesn't open it again.
  const addRequested = searchParams.get("add") === "1";
  useEffect(() => {
    if (!addRequested) return;
    if (canEdit) openCreatePanel();
    const next = new URLSearchParams(searchParams.toString());
    next.delete("add");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [addRequested, canEdit, openCreatePanel, pathname, router, searchParams]);

  // The setup coach's "Import your church directory" links here with ?import=1.
  const importRequested = searchParams.get("import") === "1";
  useEffect(() => {
    if (!importRequested) return;
    if (isAdmin) setImportOpen(true);
    const next = new URLSearchParams(searchParams.toString());
    next.delete("import");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [importRequested, isAdmin, pathname, router, searchParams]);

  function openMemberPanel(member: ChurchMember) {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setSelectedMember(member);
    setJustAddedId(null);
    setPanelMode("edit");
    setPanelOpen(true);
  }

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setJustAddedId(null);
    // Back to the row (or button) that opened the panel.
    const target = returnFocus.current;
    if (target && document.contains(target)) {
      requestAnimationFrame(() => target.focus());
    }
  }, []);

  // Move focus into the panel when it opens, unless a field already took it
  // (the add form focuses First name itself).
  const panelKey = panelMode === "edit" ? selectedMember?.id ?? "edit" : `new-${createKey}`;
  useEffect(() => {
    if (!panelOpen) return;
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) panel.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [panelOpen, panelKey]);

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[role="alertdialog"]')) {
        closePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen, closePanel]);

  /**
   * A save replies with the row as stored, which knows nothing of attendance
   * or where the record came from. Keep those from what was already shown.
   */
  function withKnownHistory(member: ChurchMember): ChurchMember {
    const known = members.find((row) => row.id === member.id);
    if (!known) return { ...member, attendance_count: 0 };
    return {
      ...known,
      ...member,
      attendance_count: known.attendance_count,
      last_attended: known.last_attended,
      source: known.source,
    };
  }

  function handleSaved(member: ChurchMember) {
    const merged = withKnownHistory(member);
    const isNew = !members.some((row) => row.id === member.id);
    setSelectedMember(merged);
    setPanelMode("edit");
    setJustAddedId(isNew ? member.id : null);
    setMembers((prev) => {
      const index = prev.findIndex((row) => row.id === member.id);
      if (index === -1) {
        return [...prev, merged].sort((a, b) =>
          a.last_name.localeCompare(b.last_name),
        );
      }

      const next = [...prev];
      next[index] = merged;
      return next;
    });
  }

  function handleDeactivated(memberId: string) {
    setMembers((prev) =>
      prev.map((member) =>
        member.id === memberId ? { ...member, is_active: false } : member,
      ),
    );
    if (filter !== "inactive") {
      setFilter("all");
    }
  }

  function handleReactivated(member: ChurchMember) {
    const merged = { ...withKnownHistory(member), is_active: true };
    setSelectedMember(merged);
    setMembers((prev) => {
      const index = prev.findIndex((row) => row.id === member.id);
      if (index === -1) return [...prev, merged];
      const next = [...prev];
      next[index] = merged;
      return next;
    });
    setFilter("all");
  }

  const filters: { value: PeopleFilter; label: string }[] = [
    { value: "all", label: "Everyone" },
    ...(showAppStatus ? [{ value: "on-app" as const, label: "On the app" }] : []),
    { value: "missing-phone", label: "No phone" },
    { value: "inactive", label: "Inactive" },
    { value: "duplicates", label: "Potential duplicates" },
  ];

  const openId = panelOpen && panelMode === "edit" ? selectedMember?.id : null;

  function toggleSelected(memberId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelectedIds(new Set());
  }

  const selectedPeople = members.filter((member) => selectedIds.has(member.id));
  const allVisibleSelected =
    filteredMembers.length > 0 && filteredMembers.every((member) => selectedIds.has(member.id));

  return (
    <div className={cn("flex w-full flex-col gap-8 pb-28", selecting && selectedIds.size > 0 ? "pb-48 sm:pb-32" : "sm:pb-0")}>
      <PageHeader
        title="People"
        description={PEOPLE_DESCRIPTION}
        action={
          canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin ? (
                <Button type="button" size="lg" variant="outline" data-coach="people-import" onClick={() => setImportOpen(true)}>
                  <FileSpreadsheet aria-hidden />
                  Import spreadsheet
                </Button>
              ) : null}
              <Button
                type="button"
                size="lg"
                className="hidden sm:inline-flex"
                data-coach="people-add"
                onClick={openCreatePanel}
              >
                <Plus aria-hidden />
                Add person
              </Button>
            </div>
          ) : null
        }
      />

      {isAdmin ? (
        <ImportPeopleDialog open={importOpen} onOpenChange={setImportOpen} existingMembers={members} />
      ) : null}

      <PeopleTabs showPrayer={showPrayer} />

      {attention}

      <section aria-label="Find a person" className="flex flex-col gap-5">
        <form
          role="search"
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (shouldAskQuestion(search, instantMembers.length)) smart.ask(search);
          }}
        >
          <div className="relative flex-1" data-coach="people-search">
            <label htmlFor="people-search" className="sr-only">
              Search people
            </label>
            <Search
              className="pointer-events-none absolute left-5 top-1/2 size-6 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              id="people-search"
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                // Typing again goes back to as-you-type matches.
                if (smart.active) smart.reset();
              }}
              maxLength={SMART_SEARCH_QUESTION_MAX}
              placeholder="Search by name or phone, or try “birthdays in June”"
              autoComplete="off"
              className="min-h-14 w-full rounded-2xl border-[1.5px] border-border bg-card pl-14 pr-5 text-lg text-foreground shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-accent focus:ring-2 focus:ring-accent/25"
            />
          </div>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-14"
            onClick={() => smart.ask(search)}
            disabled={smart.phase.kind === "pending" || search.trim().length < 2}
          >
            <Search aria-hidden />
            {smart.phase.kind === "pending" ? "Searching…" : "Search"}
          </Button>
        </form>

        {!smartOpen && search.trim() === "" && members.length > 0 ? (
          <SmartSearchHint onExample={runExample} />
        ) : null}

        {showSuggestions ? (
          <SmartSearchTyping
            text={search}
            instantMatches={instantMembers.length}
            suggestions={suggestions}
            showAsk={offerSearch}
            onAsk={() => smart.ask(search)}
            onPick={(suggestion) =>
              suggestion.filter ? smart.applyFilter(suggestion.filter) : smart.chooseFilters(suggestion.edit)
            }
          />
        ) : null}

        <SmartSearchPanel
          search={smart}
          shownCount={filteredMembers.length}
          onClear={clearSearch}
          onExample={runExample}
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {smartOpen ? null : (
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2" data-coach="people-filters">
            {filters.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-full border px-5 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filter === value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground/80 hover:border-accent hover:text-foreground",
                )}
              >
                {label}
                <span
                  className={cn(
                    "tabular-nums",
                    filter === value ? "text-primary-foreground/80" : "text-muted-foreground",
                  )}
                >
                  {counts[value]}
                </span>
              </button>
            ))}
          </div>
          )}

          {smartOpen ? null : (
          <label className="flex items-center gap-3 text-[15px] font-medium text-muted-foreground">
            <span className="shrink-0">Status</span>
            <Select value={membershipStatus} onChange={event => setMembershipStatus(event.target.value as MembershipStatus | "all")} className="min-h-11 w-auto">
              <option value="all">All statuses</option>
              {MEMBERSHIP_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}
            </Select>
          </label>
          )}
          {canEdit && members.length > 0 ? (
            <Button
              type="button"
              variant={selecting ? "default" : "outline"}
              aria-pressed={selecting}
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            >
              <CheckSquare aria-hidden />
              {selecting ? "Done selecting" : "Select people"}
            </Button>
          ) : null}
          <label className="flex items-center gap-3 text-[15px] font-medium text-muted-foreground">
            <span className="shrink-0">Sort by</span>
            <Select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as PeopleSort)}
              className="min-h-11 w-auto"
            >
              <option value="last-name">Last name</option>
              <option value="first-name">First name</option>
            </Select>
          </label>
        </div>

        {selecting ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/[0.06] px-4 py-3">
            <p className="text-[15px] text-foreground">
              Tap people to select them, then change their status or gender, or add them to the same family.
            </p>
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  if (allVisibleSelected) filteredMembers.forEach((member) => next.delete(member.id));
                  else filteredMembers.forEach((member) => next.add(member.id));
                  return next;
                })
              }
            >
              {allVisibleSelected ? "Unselect all shown" : `Select all shown (${filteredMembers.length})`}
            </Button>
          </div>
        ) : null}

        {filter === "duplicates" && !smartOpen ? (
          <p className="text-[15px] text-muted-foreground">
            These people have matching or similar names, or share a phone number or email.
            Open a name to check their details. Shared family contact details may be correct.
          </p>
        ) : null}

        {!canEdit ? (
          <p className="text-[15px] text-muted-foreground">
            You can view these people. Ask your church admin for People access to edit them.
          </p>
        ) : null}

        {members.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No people yet"
            description="Add the people in your church so you can take attendance, check children in and stay in touch."
            action={
              canEdit ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {isAdmin ? (
                    <Button type="button" size="lg" data-coach="people-import" onClick={() => setImportOpen(true)}>
                      <FileSpreadsheet aria-hidden />
                      Import your member spreadsheet
                    </Button>
                  ) : null}
                  <Button type="button" size="lg" variant={isAdmin ? "outline" : "default"} onClick={openCreatePanel}>
                    <UserPlus aria-hidden />
                    Add your first person
                  </Button>
                </div>
              ) : undefined
            }
          />
        ) : showSuggestions && filteredMembers.length === 0 ? (
          // The suggestions above say what to do; "no one matches" would not.
          null
        ) : smartOpen && filteredMembers.length === 0 ? (
          // The question's own states (waiting, unclear, failed, no one) are
          // drawn by the smart search above.
          null
        ) : filteredMembers.length === 0 ? (
          <EmptyState
            compact
            icon={Search}
            title={search.trim() ? `No one matches “${search.trim()}”` : filter === "duplicates" ? "No potential duplicates" : "No one here"}
            description={
              search.trim()
                ? "Check the spelling, or search by phone number or email."
                : "No one in your church fits this filter right now."
            }
            action={
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                  setMembershipStatus("all");
                }}
              >
                Show everyone
              </Button>
            }
          />
        ) : (
          <>
          <List label="People">
            {filteredMembers.map((member) => {
              const status = personStatus(member, isOnApp(member.id));
              const hasPhone = Boolean(member.phone?.trim());
              return (
                <ListRow
                  key={member.id}
                  onClick={() => (selecting ? toggleSelected(member.id) : openMemberPanel(member))}
                  selected={selecting ? selectedIds.has(member.id) : openId === member.id}
                  aria-label={selecting ? `${selectedIds.has(member.id) ? "Unselect" : "Select"} ${fullName(member)}` : undefined}
                  className={cn(!member.is_active && "opacity-75")}
                  leading={
                    selecting ? (
                      <span
                        className={cn(
                          "flex size-12 items-center justify-center rounded-full border-2",
                          selectedIds.has(member.id)
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-transparent",
                        )}
                        aria-hidden
                      >
                        <Check className="size-6" />
                      </span>
                    ) : (
                    <span
                      className="flex size-12 items-center justify-center overflow-hidden rounded-full bg-primary/[0.08] font-heading text-base font-bold text-primary dark:bg-accent/15 dark:text-accent"
                      aria-hidden
                    >
                      <ProfileAvatar
                        url={appPhotos[member.id] ?? member.photo_url}
                        initials={getInitials(member.first_name, member.last_name)}
                      />
                    </span>
                    )
                  }
                  title={fullName(member)}
                  subtitle={
                    <span className={cn("break-words [overflow-wrap:anywhere]", !hasPhone && "text-amber-800 dark:text-amber-300")}>
                      {personContext(member)}
                    </span>
                  }
                  status={
                    status ? <StatusBadge tone={status.tone}>{status.label}</StatusBadge> : undefined
                  }
                />
              );
            })}
          </List>
          </>
        )}
      </section>

      {selecting ? (
        <PeopleBulkBar
          selected={selectedPeople}
          isAdmin={isAdmin}
          onClear={() => setSelectedIds(new Set())}
          onUpdated={(ids, patch) =>
            setMembers((prev) =>
              prev.map((member) => (ids.includes(member.id) ? { ...member, ...patch } : member)),
            )
          }
        />
      ) : null}

      {canEdit && !(selecting && selectedIds.size > 0) ? (
        <div className="fixed bottom-20 left-0 right-0 z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:hidden">
          <Button
            type="button"
            size="lg"
            className="mx-auto h-14 w-full max-w-2xl text-base"
            data-coach="people-add"
            onClick={openCreatePanel}
          >
            <Plus aria-hidden />
            Add person
          </Button>
        </div>
      ) : null}

      {panelOpen ? (
        <>
          {/*
            The panel slides over the list at every width instead of squeezing
            it: inside the shell's max-w-6xl there is no room for a readable
            list and a readable form side by side, and a list that narrows
            whenever someone is opened is a list that jumps.
          */}
          <div
            aria-hidden
            onClick={closePanel}
            className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 motion-safe:animate-in motion-safe:fade-in-0"
          />
          <aside
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="person-panel-title"
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col overflow-y-auto outline-none border-l border-border bg-card shadow-2xl motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:duration-200"
          >
            <div className="p-6 sm:p-8">
              <MemberFormPanel
                key={panelKey}
                member={panelMode === "edit" ? selectedMember : null}
                isAdmin={isAdmin}
                canEdit={canEdit}
                onClose={closePanel}
                onSaved={handleSaved}
                onDeactivated={handleDeactivated}
                onReactivated={handleReactivated}
                justAdded={Boolean(
                  justAddedId && selectedMember?.id === justAddedId,
                )}
                onAddAnother={openCreatePanel}
                showAppStatus={showAppStatus}
                appConnection={
                  panelMode === "edit" && selectedMember
                    ? appConnections[selectedMember.id] ?? null
                    : null
                }
                photoUrl={
                  panelMode === "edit" && selectedMember
                    ? appPhotos[selectedMember.id] ?? null
                    : null
                }
                moveTargets={members.filter(
                  (member) =>
                    member.is_active &&
                    member.id !== selectedMember?.id &&
                    !appConnections[member.id],
                )}
                onAppConnectionMoved={closePanel}
              />
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
