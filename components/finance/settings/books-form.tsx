"use client";

import { useState } from "react";
import { EyeOff, Save } from "lucide-react";

import { updateFinanceSettings, type FinanceSettingsPatch } from "@/app/dashboard/finance/settings/actions";
import { Field } from "@/components/finance/fields";
import { MONTH_NAMES, monthName } from "@/components/finance/settings/rules";
import { BOOKS_FIELDS, PASTOR_GIVING_COPY } from "@/components/finance/settings/sections";
import { useSettingsAction } from "@/components/finance/settings/use-settings-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DENOMINATIONS } from "@/lib/finance/chart";
import { formatDay } from "@/lib/finance/dates";

export type BooksSettings = {
  fiscalYearStartMonth: number;
  denomination: string | null;
  reconciledThrough: string | null;
  committedHorizonDays: number;
  billReminderDays: number;
  pastorSeesIndividualGiving: boolean;
};

const BASIS_NOTE = BOOKS_FIELDS.basis.help;
const PASTOR_GIVING_HELP = PASTOR_GIVING_COPY.help;

function denominationLabel(value: string | null): string {
  return DENOMINATIONS.find((d) => d.value === value)?.label ?? "Not chosen";
}

function successMessage(patch: FinanceSettingsPatch): string {
  const keys = Object.keys(patch) as (keyof FinanceSettingsPatch)[];
  if (keys.length !== 1) return "Your books settings are saved.";
  switch (keys[0]) {
    case "fiscalYearStartMonth":
      return `Your fiscal year now starts in ${monthName(patch.fiscalYearStartMonth ?? 1)}.`;
    case "denomination":
      return patch.denomination ? `Denomination set to ${denominationLabel(patch.denomination)}.` : "Denomination cleared.";
    case "reconciledThrough":
      return patch.reconciledThrough
        ? `Books marked reconciled through ${formatDay(patch.reconciledThrough)}.`
        : "Reconciled date cleared.";
    case "committedHorizonDays":
      return `Bills now count as committed for the next ${patch.committedHorizonDays} days.`;
    case "billReminderDays":
      return patch.billReminderDays === 0
        ? "Bill reminders now come on the day they're due."
        : `Bill reminders now come ${patch.billReminderDays} days before they're due.`;
    default:
      return "Your books settings are saved.";
  }
}

export function BooksForm({ settings, canWrite, today }: { settings: BooksSettings; canWrite: boolean; today: string }) {
  if (!canWrite) return <BooksReadOnly settings={settings} />;
  return (
    <div className="flex flex-col gap-6">
      <BooksEditor settings={settings} today={today} />
      <PastorGivingCard initial={settings.pastorSeesIndividualGiving} />
    </div>
  );
}

function BooksEditor({ settings, today }: { settings: BooksSettings; today: string }) {
  const { pending, run } = useSettingsAction();
  const [month, setMonth] = useState(String(settings.fiscalYearStartMonth));
  const [denomination, setDenomination] = useState(settings.denomination ?? "");
  const [reconciled, setReconciled] = useState(settings.reconciledThrough ?? "");
  const [horizon, setHorizon] = useState(String(settings.committedHorizonDays));
  const [reminder, setReminder] = useState(String(settings.billReminderDays));
  const [errors, setErrors] = useState<{ horizon?: string; reminder?: string }>({});

  const patch: FinanceSettingsPatch = {};
  if (Number(month) !== settings.fiscalYearStartMonth) patch.fiscalYearStartMonth = Number(month);
  if ((denomination || null) !== settings.denomination) {
    patch.denomination = (denomination || null) as FinanceSettingsPatch["denomination"];
  }
  if ((reconciled || null) !== settings.reconciledThrough) patch.reconciledThrough = reconciled || null;
  if (horizon.trim() !== String(settings.committedHorizonDays)) patch.committedHorizonDays = Number(horizon);
  if (reminder.trim() !== String(settings.billReminderDays)) patch.billReminderDays = Number(reminder);
  const dirty = Object.keys(patch).length > 0;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    const h = Number(horizon);
    const r = Number(reminder);
    if (!Number.isInteger(h) || h < 7 || h > 120) nextErrors.horizon = "Enter a number of days from 7 to 120.";
    if (!Number.isInteger(r) || r < 0 || r > 30) nextErrors.reminder = "Enter a number of days from 0 to 30.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (patch.fiscalYearStartMonth !== undefined) {
      const ok = await confirmAction({
        title: `Start your fiscal year in ${monthName(patch.fiscalYearStartMonth)}?`,
        description:
          "Budgets and reports are by fiscal year, so this changes which months each budget and report covers. Your recorded amounts don't change.",
        confirmLabel: "Change fiscal year",
      });
      if (!ok) return;
    }
    await run(() => updateFinanceSettings(patch), successMessage(patch));
  };

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={save} className="flex flex-col gap-6" noValidate>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field
            label={BOOKS_FIELDS.fiscal.label}
            htmlFor="fiscal-month"
            help={BOOKS_FIELDS.fiscal.help}
          >
            <Select id="fiscal-month" value={month} onChange={(event) => setMonth(event.target.value)}>
              {MONTH_NAMES.map((label, index) => (
                <option key={label} value={String(index + 1)}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-col gap-2">
            <p className="text-[15px] font-semibold text-foreground">{BOOKS_FIELDS.basis.label}</p>
            <p className="flex min-h-11 items-center rounded-[10px] border-[1.5px] border-dashed border-border px-4 py-3 text-[15px] text-foreground">
              Cash basis
            </p>
            <p className="text-sm text-muted-foreground">{BASIS_NOTE}</p>
          </div>
          <Field
            label={BOOKS_FIELDS.denomination.label}
            htmlFor="denomination"
            help={BOOKS_FIELDS.denomination.help}
          >
            <Select id="denomination" value={denomination} onChange={(event) => setDenomination(event.target.value)}>
              <option value="">Not chosen</option>
              {DENOMINATIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={BOOKS_FIELDS.reconciled.label}
            htmlFor="reconciled-through"
            help={BOOKS_FIELDS.reconciled.help}
          >
            <DatePicker
              id="reconciled-through"
              value={reconciled}
              onChange={setReconciled}
              max={today}
              clearable
              placeholder="Not reconciled yet"
            />
          </Field>
          <Field
            label={BOOKS_FIELDS.horizon.label}
            htmlFor="committed-days"
            help={BOOKS_FIELDS.horizon.help}
            error={errors.horizon}
          >
            <Input
              id="committed-days"
              type="number"
              inputMode="numeric"
              min={7}
              max={120}
              value={horizon}
              onChange={(event) => setHorizon(event.target.value)}
            />
          </Field>
          <Field
            label={BOOKS_FIELDS.reminder.label}
            htmlFor="reminder-days"
            help={BOOKS_FIELDS.reminder.help}
            error={errors.reminder}
          >
            <Input
              id="reminder-days"
              type="number"
              inputMode="numeric"
              min={0}
              max={30}
              value={reminder}
              onChange={(event) => setReminder(event.target.value)}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
          {dirty && <p className="text-sm text-muted-foreground">You have changes that aren&apos;t saved yet.</p>}
          <Button type="submit" size="lg" disabled={!dirty || pending}>
            <Save aria-hidden />
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PastorGivingCard({ initial }: { initial: boolean }) {
  const { pending, run } = useSettingsAction();
  const [on, setOn] = useState(initial);

  const toggle = async (next: boolean) => {
    setOn(next);
    const ok = await run(
      () => updateFinanceSettings({ pastorSeesIndividualGiving: next }),
      next ? "Pastors can now see individual giving in Giving." : "Individual giving is now hidden from pastors.",
    );
    if (!ok) setOn(!next);
  };

  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-start gap-4">
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/[0.07] text-primary dark:bg-accent/15 dark:text-accent"
        >
          <EyeOff className="size-5" />
        </span>
        <div className="min-w-0 space-y-1">
          <p id="pastor-giving-label" className="text-base font-semibold text-foreground">
            {PASTOR_GIVING_COPY.label}
          </p>
          <p id="pastor-giving-help" className="text-[15px] text-muted-foreground">
            {PASTOR_GIVING_HELP}
          </p>
        </div>
      </div>
      <div className="flex min-h-11 items-center gap-3 self-end sm:self-center">
        <span className="text-[15px] font-semibold text-foreground" aria-hidden>
          {on ? "On" : "Off"}
        </span>
        <Switch
          checked={on}
          disabled={pending}
          onCheckedChange={toggle}
          aria-labelledby="pastor-giving-label"
          aria-describedby="pastor-giving-help"
        />
      </div>
    </Card>
  );
}

function BooksReadOnly({ settings }: { settings: BooksSettings }) {
  const rows: { label: string; value: string; help?: string }[] = [
    { label: "Fiscal year starts in", value: monthName(settings.fiscalYearStartMonth) },
    { label: "How your books are kept", value: "Cash basis", help: BASIS_NOTE },
    { label: "Denomination", value: denominationLabel(settings.denomination) },
    {
      label: "Books reconciled through",
      value: settings.reconciledThrough ? formatDay(settings.reconciledThrough) : "Not reconciled yet",
    },
    { label: "Bills count as committed for the next", value: `${settings.committedHorizonDays} days` },
    {
      label: "Bill reminders",
      value:
        settings.billReminderDays === 0
          ? "On the day they're due"
          : `${settings.billReminderDays} days before they're due`,
    },
    {
      label: "Pastor can see individual giving",
      value: settings.pastorSeesIndividualGiving ? "On" : "Off",
      help: PASTOR_GIVING_HELP,
    },
  ];
  return (
    <Card className="p-5 sm:p-6">
      <dl className="grid gap-6 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <dt className="text-[15px] font-semibold text-foreground">{row.label}</dt>
            <dd className="text-[15px] text-foreground">{row.value}</dd>
            {row.help && <dd className="text-sm text-muted-foreground">{row.help}</dd>}
          </div>
        ))}
      </dl>
    </Card>
  );
}
