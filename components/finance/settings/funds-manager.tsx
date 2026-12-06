"use client";

import { useState } from "react";
import { Landmark, Pencil, Plus, Power } from "lucide-react";

import { addFund, setFundActive, updateFund, type FundInput } from "@/app/dashboard/finance/settings/actions";
import { AccountSelect, Field, MoneyInput, type AccountOption } from "@/components/finance/fields";
import { GroupLabel, PanelHeader } from "@/components/finance/settings/panel";
import { PANEL_COPY } from "@/components/finance/settings/sections";
import { restrictionBlock } from "@/components/finance/settings/rules";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { centsToInputValue, formatCents, parseDollarsToCents } from "@/lib/finance/money";
import { RESTRICTION_LABELS, type Fund, type FundRestriction } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

const RESTRICTION_HELP: Record<FundRestriction, string> = {
  unrestricted: "For the church's everyday work. Counts toward Available to spend.",
  board_designated: "The board set this money aside for something. The board can release it later.",
  donor_restricted: "Givers gave it for a purpose, so it can only be spent on that purpose.",
};

const RESTRICTIONS: FundRestriction[] = ["unrestricted", "board_designated", "donor_restricted"];

const GIVING_NOTE =
  "This fund also appears in Giving, so givers can choose it on your online giving page. It isn't shown in the app until you publish it there.";

function fundSubtitle(fund: Fund, incomeName: string | null): string {
  const parts: string[] = [RESTRICTION_LABELS[fund.restriction]];
  if (fund.targetCents) parts.push(`Goal ${formatCents(fund.targetCents, { whole: fund.targetCents % 100 === 0 })}`);
  if (incomeName) parts.push(`Gifts count as ${incomeName}`);
  return parts.join(" · ");
}

export function FundsManager({
  funds,
  accounts,
  canWrite,
}: {
  funds: Fund[];
  accounts: AccountOption[];
  canWrite: boolean;
}) {
  const [editing, setEditing] = useState<Fund | "new" | null>(null);
  const { pending, run } = useSettingsAction();
  const active = funds.filter((f) => f.isActive);
  const inactive = funds.filter((f) => !f.isActive);
  const accountName = (accountId: string | null) => accounts.find((a) => a.id === accountId)?.name ?? null;

  const reactivate = (fund: Fund) =>
    run(() => setFundActive(fund.id, true), `${fund.name} is on again. Givers can choose it on your giving page.`);

  const row = (fund: Fund) => (
    <ListRow
      key={fund.id}
      leading={
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-2xl bg-primary/[0.07] text-primary dark:bg-accent/15 dark:text-accent"
        >
          <Landmark className="size-5" />
        </span>
      }
      title={fund.name}
      subtitle={
        <>
          <span className="block truncate">{fundSubtitle(fund, accountName(fund.incomeAccountId))}</span>
          {fund.description && <span className="mt-0.5 block truncate text-sm">{fund.description}</span>}
        </>
      }
      status={
        fund.isDefault ? (
          <StatusBadge tone="neutral">Main fund</StatusBadge>
        ) : !fund.isActive ? (
          <StatusBadge tone="neutral">Off</StatusBadge>
        ) : undefined
      }
      trailing={
        canWrite ? (
          fund.isActive ? (
            <Button variant="outline" size="sm" onClick={() => setEditing(fund)} aria-label={`Edit ${fund.name}`}>
              <Pencil aria-hidden />
              Edit
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={pending} onClick={() => reactivate(fund)}>
              <Power aria-hidden />
              Turn on
            </Button>
          )
        ) : undefined
      }
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <PanelHeader
        title={PANEL_COPY.funds.title}
        description={PANEL_COPY.funds.description}
        action={
          canWrite ? (
            <Button size="lg" onClick={() => setEditing("new")}>
              <Plus aria-hidden />
              Add a fund
            </Button>
          ) : undefined
        }
      />
      {active.length === 0 ? (
        <EmptyState
          compact
          icon={Landmark}
          title="No funds yet"
          description="Add your General Fund and any money you hold for a purpose, like a building fund."
        />
      ) : (
        <List label="Funds">{active.map(row)}</List>
      )}
      {inactive.length > 0 && (
        <div className="flex flex-col gap-3">
          <GroupLabel>Turned off</GroupLabel>
          <List label="Funds that are turned off">{inactive.map(row)}</List>
        </div>
      )}
      {canWrite && editing && (
        <FundDialog
          fund={editing === "new" ? null : editing}
          accounts={accounts}
          otherActive={active.filter((f) => editing === "new" || f.id !== editing.id).length}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function FundDialog({
  fund,
  accounts,
  otherActive,
  onClose,
}: {
  fund: Fund | null;
  accounts: AccountOption[];
  otherActive: number;
  onClose: () => void;
}) {
  const { pending, run } = useSettingsAction();
  const [name, setName] = useState(fund?.name ?? "");
  const [restriction, setRestriction] = useState<FundRestriction>(fund?.restriction ?? "donor_restricted");
  const [description, setDescription] = useState(fund?.description ?? "");
  const [target, setTarget] = useState(centsToInputValue(fund?.targetCents));
  const [incomeAccountId, setIncomeAccountId] = useState(fund?.incomeAccountId ?? "");
  const [errors, setErrors] = useState<{ name?: string; target?: string }>({});

  const isDefault = Boolean(fund?.isDefault);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    const cleanName = name.replace(/\s+/g, " ").trim();
    if (!cleanName) nextErrors.name = "Give the fund a name.";
    let targetCents: number | null = null;
    if (target.trim()) {
      targetCents = parseDollarsToCents(target);
      if (targetCents === null) nextErrors.target = "Enter an amount like 25,000 or leave it blank.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    const input: FundInput = {
      name: cleanName,
      restriction,
      description: description.trim() || null,
      targetCents,
      incomeAccountId: incomeAccountId || null,
    };
    let message = `${cleanName} saved.`;
    if (!fund) message = `${cleanName} added.`;
    else if (fund.restriction !== restriction) message = `${cleanName} is now ${RESTRICTION_LABELS[restriction].toLowerCase()}.`;
    else if (fund.name !== cleanName) message = `${fund.name} is now called ${cleanName}.`;
    const ok = await run(() => (fund ? updateFund(fund.id, input) : addFund(input)), message);
    if (ok) onClose();
  };

  const turnOff = async () => {
    if (!fund) return;
    const confirmed = await confirmAction({
      title: `Turn off ${fund.name}?`,
      description:
        "Givers won't be able to choose it on your giving page. Its gifts, spending and balance stay in your books and reports, and you can turn it back on later.",
      confirmLabel: "Turn off fund",
    });
    if (!confirmed) return;
    const ok = await run(() => setFundActive(fund.id, false), `${fund.name} is turned off.`);
    if (ok) onClose();
  };

  const canTurnOff = fund && !fund.isDefault && otherActive > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col" noValidate>
          <DialogHeader>
            <DialogTitle>{fund ? `Edit ${fund.name}` : "Add a fund"}</DialogTitle>
            <DialogDescription>
              {fund ? "Changes show everywhere this fund appears, including Giving." : GIVING_NOTE}
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-6 overflow-y-auto px-6 py-5">
            <Field label="Name" htmlFor="fund-name" error={errors.name}>
              <Input
                id="fund-name"
                value={name}
                maxLength={80}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-[15px] font-semibold text-foreground">How this money can be spent</legend>
              {RESTRICTIONS.map((value) => {
                const blocked = fund ? restrictionBlock(fund, value) : null;
                const checked = restriction === value;
                return (
                  <label
                    key={value}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-[1.5px] border-border px-4 py-3 transition-colors",
                      checked && "border-accent bg-accent/[0.06]",
                      blocked && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <input
                      type="radio"
                      name="fund-restriction"
                      value={value}
                      checked={checked}
                      disabled={Boolean(blocked)}
                      onChange={() => setRestriction(value)}
                      className="mt-1 size-4 accent-accent"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-[15px] font-semibold text-foreground">{RESTRICTION_LABELS[value]}</span>
                      <span className="block text-sm text-muted-foreground">{RESTRICTION_HELP[value]}</span>
                    </span>
                  </label>
                );
              })}
              {isDefault && fund && (
                <p className="text-sm text-muted-foreground">{restrictionBlock(fund, "board_designated")}</p>
              )}
            </fieldset>
            <Field label="Description (optional)" htmlFor="fund-description" help="What this fund is for, in a sentence.">
              <Textarea
                id="fund-description"
                value={description}
                maxLength={500}
                rows={2}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
            <Field
              label="Goal (optional)"
              htmlFor="fund-target"
              help="For a campaign like a new roof. Leave blank if there's no goal."
              error={errors.target}
            >
              <MoneyInput id="fund-target" value={target} onChange={(event) => setTarget(event.target.value)} />
            </Field>
            <div className="flex flex-col gap-2">
              <Field
                label="Gifts to this fund count as"
                htmlFor="fund-income"
                help="Leave on automatic and online gifts count as Online Giving, cash as Loose Plate/Cash and checks as General Tithes & Offerings."
              >
                <AccountSelect
                  id="fund-income"
                  accounts={accounts}
                  types={["income"]}
                  value={incomeAccountId}
                  onChange={setIncomeAccountId}
                  placeholder="Automatic"
                  includeInactiveId={fund?.incomeAccountId}
                />
              </Field>
              {incomeAccountId && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => setIncomeAccountId("")}
                >
                  Use automatic instead
                </Button>
              )}
            </div>
            {canTurnOff && (
              <div className="flex flex-col gap-2 rounded-xl border border-border p-4">
                <p className="text-[15px] font-semibold text-foreground">Turn off this fund</p>
                <p className="text-sm text-muted-foreground">
                  For a fund you no longer use. Its history stays in your reports.
                </p>
                <Button type="button" variant="outline" size="sm" className="self-start" disabled={pending} onClick={turnOff}>
                  <Power aria-hidden />
                  Turn off fund
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : fund ? "Save fund" : "Add fund"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
