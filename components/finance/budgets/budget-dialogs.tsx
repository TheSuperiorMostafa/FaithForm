"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";

import { AccountSelect, Field, FundSelect, MoneyInput, type AccountOption, type FundOption } from "@/components/finance/fields";
import { HOUSING_DISCLAIMER } from "@/components/finance/budgets/parts";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { centsToInputValue, parseDollarsToCents } from "@/lib/finance/money";

/**
 * The builder's dialogs. Each follows the Safari sizing chain from AGENTS.md:
 * the form is `flex min-h-0 flex-auto flex-col`, the body is the scroll owner
 * (`min-h-0 flex-auto overflow-y-auto`), and the header and footer stay put.
 */

function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  pending,
  error,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  const titleId = React.useId();
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent aria-labelledby={titleId} className="max-w-lg">
        <form
          className="flex min-h-0 flex-auto flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader className="pr-14">
            <DialogTitle id={titleId}>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="min-h-0 flex-auto space-y-5 overflow-y-auto px-6 py-5">
            {children}
            {error && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RenameDialog({
  open,
  onOpenChange,
  currentName,
  onRename,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentName: string;
  onRename: (name: string) => Promise<string | null>;
}) {
  const id = React.useId();
  const [name, setName] = React.useState(currentName);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Rename budget"
      submitLabel="Save name"
      pending={pending}
      error={error}
      onSubmit={() => {
        const trimmed = name.trim();
        if (!trimmed) return setError("Give the budget a name.");
        startTransition(async () => {
          const failed = await onRename(trimmed);
          if (failed) setError(failed);
          else onOpenChange(false);
        });
      }}
    >
      <Field label="Name" htmlFor={`${id}-name`} help='For example "2027 Budget: Conservative".'>
        <Input id={`${id}-name`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
    </FormDialog>
  );
}

export function AdoptDialog({
  open,
  onOpenChange,
  budgetName,
  yearLabel,
  replacing,
  today,
  onAdopt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  budgetName: string;
  yearLabel: string;
  /** The budget already adopted for this year, if any. */
  replacing: string | null;
  today: string;
  onAdopt: (input: { adoptedOn: string; note: string }) => Promise<string | null>;
}) {
  const id = React.useId();
  const [adoptedOn, setAdoptedOn] = React.useState(today);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Adopt ${budgetName}?`}
      description={`Adopting locks this budget and makes it the ${yearLabel} budget your reports compare against.`}
      submitLabel="Adopt budget"
      pending={pending}
      error={error}
      onSubmit={() => {
        if (!adoptedOn) return setError("Pick the date the board approved it.");
        startTransition(async () => {
          const failed = await onAdopt({ adoptedOn, note: note.trim() });
          if (failed) setError(failed);
          else onOpenChange(false);
        });
      }}
    >
      <div className="space-y-2 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-[15px] leading-relaxed text-muted-foreground">
        <p>
          After this, the lines can&apos;t be changed. If the board changes the budget mid-year, make an amended copy
          and adopt that; this one is kept as archived, so the record stays.
        </p>
        {replacing && (
          <p className="font-medium text-foreground">
            {replacing} is adopted for {yearLabel} now. It will be kept as archived.
          </p>
        )}
      </div>
      <Field label="Date the board approved it" htmlFor={`${id}-date`}>
        <DatePicker id={`${id}-date`} value={adoptedOn} onChange={setAdoptedOn} required />
      </Field>
      <Field label="Note" htmlFor={`${id}-note`} help="Optional. Shown with the budget and in its history.">
        <Input
          id={`${id}-note`}
          value={note}
          maxLength={300}
          placeholder="Board approved 11/17"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}

export function AddLineDialog({
  open,
  onOpenChange,
  accounts,
  funds,
  defaultFundId,
  hasLine,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: AccountOption[];
  funds: FundOption[];
  defaultFundId: string;
  hasLine: (accountId: string, fundId: string) => boolean;
  onAdd: (accountId: string, fundId: string) => void;
}) {
  const id = React.useId();
  const [accountId, setAccountId] = React.useState("");
  const [fundId, setFundId] = React.useState(defaultFundId);
  const [error, setError] = React.useState<string | null>(null);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a line"
      description="Pick the line and fund, then type this year's amount in the table."
      submitLabel="Add line"
      pending={false}
      error={error}
      onSubmit={() => {
        if (!accountId) return setError("Choose a line.");
        if (!fundId) return setError("Choose a fund.");
        if (hasLine(accountId, fundId)) return setError("That line and fund are already in this budget.");
        onAdd(accountId, fundId);
        onOpenChange(false);
      }}
    >
      <Field label="Line" htmlFor={`${id}-account`}>
        <AccountSelect
          id={`${id}-account`}
          accounts={accounts}
          types={["income", "expense"]}
          value={accountId}
          onChange={setAccountId}
        />
      </Field>
      <Field label="Fund" htmlFor={`${id}-fund`} help="Most lines use the General fund.">
        <FundSelect id={`${id}-fund`} funds={funds} value={fundId} onChange={setFundId} />
      </Field>
    </FormDialog>
  );
}

export function HousingAllowanceDialog({
  open,
  onOpenChange,
  yearLabel,
  suggestedCents,
  today,
  onRecord,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  yearLabel: string;
  suggestedCents: number;
  today: string;
  onRecord: (input: { ministerName: string; amountCents: number; designatedOn: string; minutesNote: string }) => Promise<string | null>;
}) {
  const id = React.useId();
  const [ministerName, setMinisterName] = React.useState("");
  const [amount, setAmount] = React.useState(suggestedCents > 0 ? centsToInputValue(suggestedCents) : "");
  const [designatedOn, setDesignatedOn] = React.useState(today);
  const [minutesNote, setMinutesNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Record the ${yearLabel} housing allowance`}
      description={HOUSING_DISCLAIMER}
      submitLabel="Record designation"
      pending={pending}
      error={error}
      onSubmit={() => {
        const cents = parseDollarsToCents(amount, { allowZero: true });
        if (!ministerName.trim()) return setError("Add the minister's name.");
        if (cents === null) return setError("Use an amount like 24,000.");
        if (!designatedOn) return setError("Pick the date the board designated it.");
        startTransition(async () => {
          const failed = await onRecord({
            ministerName: ministerName.trim(),
            amountCents: cents,
            designatedOn,
            minutesNote: minutesNote.trim(),
          });
          if (failed) setError(failed);
          else onOpenChange(false);
        });
      }}
    >
      <Field label="Minister's name" htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={ministerName}
          maxLength={120}
          autoComplete="off"
          onChange={(e) => setMinisterName(e.target.value)}
        />
      </Field>
      <Field label="Amount the board designated" htmlFor={`${id}-amount`}>
        <MoneyInput id={`${id}-amount`} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="Date the board designated it" htmlFor={`${id}-date`}>
        <DatePicker id={`${id}-date`} value={designatedOn} onChange={setDesignatedOn} required />
      </Field>
      <Field label="Minutes note" htmlFor={`${id}-note`} help="Optional. For example, where it is in the minutes.">
        <Textarea
          id={`${id}-note`}
          value={minutesNote}
          maxLength={500}
          rows={3}
          placeholder="Board minutes, November 17, item 4"
          onChange={(e) => setMinutesNote(e.target.value)}
        />
      </Field>
    </FormDialog>
  );
}
