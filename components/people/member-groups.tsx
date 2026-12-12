"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getMemberGroups, type MemberGroup, type MemberGroupsResult } from "@/app/dashboard/people/group-actions";
import { ChevronRight, Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { SkeletonContainer, SkeletonText } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Each group gets its own tint, picked from its id so it stays the same
 * everywhere, which tells one group's box from the next at a glance.
 */
const GROUP_TINTS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200",
] as const;

export function groupTint(id: string): string {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) >>> 0;
  return GROUP_TINTS[hash % GROUP_TINTS.length];
}

export function MemberGroupList({ groups }: { groups: MemberGroup[] }) {
  return groups.length ? <ul className="grid gap-3 sm:grid-cols-2">
    {groups.map(group => <li key={group.id}>
      <Link
        href={`/dashboard/groups/${group.id}`}
        className={cn(
          "flex min-h-16 items-center gap-3 rounded-xl border-[1.5px] border-border bg-card p-3 text-[15px] font-semibold text-foreground shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:border-accent/50",
          group.archived && "border-dashed bg-muted/30 shadow-none",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg font-heading text-base font-bold",
            group.archived ? "bg-muted text-muted-foreground" : groupTint(group.id),
          )}
        >
          {group.name.trim().charAt(0).toUpperCase() || "G"}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="break-words">{group.name}</span>
          {group.archived ? <span className="text-sm font-normal text-muted-foreground">Archived</span> : null}
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </li>)}
  </ul> : <p className="text-[15px] text-muted-foreground">Not in any groups yet.</p>;
}

export function MemberGroups({ memberId }: { memberId: string }) {
  const [state, setState] = useState<{ memberId: string; result: MemberGroupsResult } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null);
    void getMemberGroups(memberId).then(result => {
      if (active) setState({ memberId, result });
    }).catch(() => {
      if (active) setState({ memberId, result: { ok: false, error: "We couldn't load this person's groups. Try again." } });
    });
    return () => { active = false; };
  }, [memberId, retry]);
  const result = state?.memberId === memberId ? state.result : null;
  if (result?.ok && !result.available) {
    return <p className="text-[15px] text-muted-foreground">Groups aren&apos;t turned on for your church yet.</p>;
  }
  return <section aria-label="Groups" className="flex flex-col gap-4 rounded-2xl border border-border p-4">
    <h3 className="text-base font-semibold">Groups</h3>
    {!result ? <SkeletonContainer label="groups"><SkeletonText lines={2} /></SkeletonContainer>
      : result.ok ? <>
        <MemberGroupList groups={result.groups} />
        {/* Below the groups, bottom right: the list reads first, then the action. */}
        <div className="flex justify-end border-t border-border pt-4">
          <Link href="/dashboard/groups" className={buttonVariants({ variant: "outline" })}>
            <Plus aria-hidden className="size-5" />
            Add to a group
          </Link>
        </div>
      </>
        : <div role="alert" className="space-y-3">
          <p className="text-[15px] text-muted-foreground">{result.error}</p>
          <Button type="button" variant="outline" onClick={() => { setState(null); setRetry(value => value + 1); }}>Try again</Button>
        </div>}
  </section>;
}
