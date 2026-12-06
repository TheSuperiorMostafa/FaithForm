"use client";

import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Users } from "lucide-react";

import { setFinanceRole } from "@/app/dashboard/finance/settings/actions";
import { PanelHeader } from "@/components/finance/settings/panel";
import { PANEL_COPY } from "@/components/finance/settings/sections";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { InitialsAvatar, List, ListRow } from "@/components/ui/list-row";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import type { FinanceRole } from "@/lib/finance/types";

export type FinancePersonView = {
  userId: string;
  name: string | null;
  email: string | null;
  isChurchAdmin: boolean;
  role: FinanceRole;
};

export const ROLE_LABELS: Record<FinanceRole, string> = {
  treasurer: "Treasurer",
  pastor: "Pastor",
  board: "Board member",
};

const ROLE_HELP: Record<FinanceRole, string> = {
  treasurer: "Records gifts and spending, builds budgets, closes the books and changes these settings.",
  pastor: "Sees the Overview, budgets and reports. Can't change anything.",
  board: "Reads budgets, reports and the board packet. Can't change anything.",
};

const ROLE_WITH_ARTICLE: Record<FinanceRole, string> = {
  treasurer: "a treasurer",
  pastor: "a pastor",
  board: "a board member",
};

const ROLES: FinanceRole[] = ["treasurer", "pastor", "board"];

const TEAM_LINK = "/dashboard/settings?tab=team";

export function RoleGuide() {
  return (
    <Card className="p-5 sm:p-6">
      <dl className="grid gap-4 sm:grid-cols-3">
        {ROLES.map((role) => (
          <div key={role} className="space-y-1">
            <dt className="text-[15px] font-semibold text-foreground">{ROLE_LABELS[role]}</dt>
            <dd className="text-sm text-muted-foreground">{ROLE_HELP[role]}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function PeopleManager({
  people,
  myRole,
  canWrite,
  isChurchAdmin,
}: {
  /** Null for read-only roles: only treasurers see who else has access. */
  people: FinancePersonView[] | null;
  myRole: FinanceRole;
  canWrite: boolean;
  isChurchAdmin: boolean;
}) {
  const accessHelp = isChurchAdmin
    ? "To give someone Finance access, turn on Finance for them in Your Team. They start as a board member."
    : "A church admin gives someone Finance access in Settings, under Your Team. They start as a board member.";

  return (
    <div className="flex flex-col gap-5">
      <PanelHeader
        title={PANEL_COPY.people.title}
        description={PANEL_COPY.people.description}
        action={
          isChurchAdmin ? (
            <Link href={TEAM_LINK} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <ExternalLink className="size-5" aria-hidden />
              Open Your Team
            </Link>
          ) : undefined
        }
      />
      <RoleGuide />
      {people === null ? (
        <Card className="p-5 sm:p-6">
          <p className="text-[15px] text-foreground">
            Your role in Finance: <span className="font-semibold">{ROLE_LABELS[myRole]}</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{ROLE_HELP[myRole]} Your treasurer can change roles.</p>
        </Card>
      ) : people.length === 0 ? (
        <EmptyState compact icon={Users} title="No one has Finance access yet" description={accessHelp} />
      ) : (
        <List label="People with Finance access">
          {people.map((person) => (
            <PersonRow key={person.userId} person={person} canWrite={canWrite} />
          ))}
        </List>
      )}
      <p className="px-1 text-sm text-muted-foreground">{accessHelp}</p>
    </div>
  );
}

function PersonRow({ person, canWrite }: { person: FinancePersonView; canWrite: boolean }) {
  const { pending, run } = useSettingsAction();
  const [role, setRole] = useState<FinanceRole>(person.role);
  const display = person.name ?? person.email ?? "Team member";
  const selectId = `finance-role-${person.userId}`;

  const change = async (next: FinanceRole) => {
    if (next === role) return;
    if (next === "treasurer") {
      const ok = await confirmAction({
        title: `Make ${display} a treasurer?`,
        description:
          "Treasurers can record gifts and spending, change budgets, close the books and change these settings.",
        confirmLabel: "Make treasurer",
      });
      if (!ok) return;
    }
    const previous = role;
    setRole(next);
    const ok = await run(() => setFinanceRole(person.userId, next), `${display} is now ${ROLE_WITH_ARTICLE[next]} in Finance.`);
    if (!ok) setRole(previous);
  };

  const editable = canWrite && !person.isChurchAdmin;

  return (
    <ListRow
      leading={<InitialsAvatar name={person.name ?? person.email ?? "?"} className="size-11" />}
      title={display}
      subtitle={person.name && person.email ? person.email : person.isChurchAdmin ? "Church admin" : "Team member"}
      status={
        editable ? undefined : (
          <StatusBadge tone="neutral">
            {person.isChurchAdmin ? "Treasurer (church admin)" : ROLE_LABELS[role]}
          </StatusBadge>
        )
      }
      trailing={
        editable ? (
          <div className="w-44">
            <label htmlFor={selectId} className="sr-only">
              {`Finance role for ${display}`}
            </label>
            <Select
              id={selectId}
              value={role}
              disabled={pending}
              onChange={(event) => change(event.target.value as FinanceRole)}
            >
              {ROLES.map((value) => (
                <option key={value} value={value}>
                  {ROLE_LABELS[value]}
                </option>
              ))}
            </Select>
          </div>
        ) : undefined
      }
    />
  );
}
