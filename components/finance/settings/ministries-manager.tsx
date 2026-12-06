"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus, Power, Users } from "lucide-react";
import { toast } from "sonner";

import { addMinistry, renameMinistry, setMinistryActive } from "@/app/dashboard/finance/settings/actions";
import { Field } from "@/components/finance/fields";
import { GroupLabel, PanelHeader } from "@/components/finance/settings/panel";
import { PANEL_COPY } from "@/components/finance/settings/sections";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { List, ListRow } from "@/components/ui/list-row";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Ministry } from "@/lib/finance/types";
import { undoToast } from "@/lib/ui/undo-toast";

export function MinistriesManager({ ministries, canWrite }: { ministries: Ministry[]; canWrite: boolean }) {
  const { pending, run } = useSettingsAction();
  const [toggling, startToggle] = useTransition();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [renaming, setRenaming] = useState<Ministry | null>(null);
  const active = ministries.filter((m) => m.isActive);
  const inactive = ministries.filter((m) => !m.isActive);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) {
      setError("Give the ministry a name.");
      return;
    }
    setError(undefined);
    const ok = await run(() => addMinistry(clean), `${clean} added. You can tag spending and budgets with it.`);
    if (ok) setName("");
  };

  const toggle = (ministry: Ministry) =>
    startToggle(async () => {
      const result = await setMinistryActive(ministry.id, !ministry.isActive);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (ministry.isActive) {
        undoToast(
          `${ministry.name} is turned off. Past amounts tagged with it stay in your reports.`,
          async () => {
            const undo = await setMinistryActive(ministry.id, true);
            return undo.ok ? undefined : undo.error;
          },
          { undoneMessage: `${ministry.name} is on again.` },
        );
      } else {
        toast.success(`${ministry.name} is on again.`);
      }
    });

  const row = (ministry: Ministry) => (
    <ListRow
      key={ministry.id}
      compact
      title={ministry.name}
      status={ministry.isActive ? undefined : <StatusBadge tone="neutral">Off</StatusBadge>}
      trailing={
        canWrite ? (
          <>
            {ministry.isActive && (
              <Button variant="ghost" size="sm" onClick={() => setRenaming(ministry)} aria-label={`Rename ${ministry.name}`}>
                <Pencil aria-hidden />
                Rename
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={toggling}
              onClick={() => toggle(ministry)}
              aria-label={ministry.isActive ? `Turn off ${ministry.name}` : `Turn on ${ministry.name}`}
            >
              <Power aria-hidden />
              {ministry.isActive ? "Turn off" : "Turn on"}
            </Button>
          </>
        ) : undefined
      }
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <PanelHeader
        title={PANEL_COPY.ministries.title}
        description={PANEL_COPY.ministries.description}
      />
      {canWrite && (
        <Card className="p-5 sm:p-6">
          <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row sm:items-start" noValidate>
            <Field label="New ministry" htmlFor="ministry-name" error={error} className="flex-1">
              <Input
                id="ministry-name"
                value={name}
                maxLength={80}
                autoComplete="off"
                placeholder="For example, Youth"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Button type="submit" size="lg" className="sm:mt-[30px]" disabled={pending}>
              <Plus aria-hidden />
              Add ministry
            </Button>
          </form>
        </Card>
      )}
      {active.length === 0 ? (
        <EmptyState
          compact
          icon={Users}
          title="No ministries yet"
          description={
            canWrite
              ? "Add one above if you'd like to see spending by ministry. Many churches don't need this."
              : "Your treasurer hasn't added any ministries."
          }
        />
      ) : (
        <List label="Ministries">{active.map(row)}</List>
      )}
      {inactive.length > 0 && (
        <div className="flex flex-col gap-3">
          <GroupLabel>Turned off</GroupLabel>
          <List label="Ministries that are turned off">{inactive.map(row)}</List>
        </div>
      )}
      {canWrite && renaming && <RenameDialog ministry={renaming} onClose={() => setRenaming(null)} />}
    </div>
  );
}

function RenameDialog({ ministry, onClose }: { ministry: Ministry; onClose: () => void }) {
  const { pending, run } = useSettingsAction();
  const [name, setName] = useState(ministry.name);
  const [error, setError] = useState<string | undefined>();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean) {
      setError("Give the ministry a name.");
      return;
    }
    const ok = await run(() => renameMinistry(ministry.id, clean), `${ministry.name} is now called ${clean}.`);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col" noValidate>
          <DialogHeader>
            <DialogTitle>{`Rename ${ministry.name}`}</DialogTitle>
            <DialogDescription>Everything already tagged with it keeps the tag.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-6 overflow-y-auto px-6 py-5">
            <Field label="Name" htmlFor="ministry-rename" error={error}>
              <Input
                id="ministry-rename"
                value={name}
                maxLength={80}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save name"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
