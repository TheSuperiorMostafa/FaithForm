"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { completeFinanceSetup, type SetupInput } from "@/app/dashboard/finance/actions";
import { FINANCE_LIABILITY_NOTE } from "@/components/finance/copy";
import { Field, MoneyInput } from "@/components/finance/fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { DENOMINATIONS, type Denomination } from "@/lib/finance/chart";
import { addDays, formatDay, isYmd } from "@/lib/finance/dates";
import { centsToInputValue, formatCents, parseDollarsToCents } from "@/lib/finance/money";
import type { FundRestriction } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const RESTRICTION_OPTIONS: { value: FundRestriction; label: string }[] = [
  { value: "unrestricted", label: "For anything" },
  { value: "board_designated", label: "Board set aside" },
  { value: "donor_restricted", label: "Given for a purpose" },
];

type FundDraft = { key: string; id: string | null; name: string; restriction: FundRestriction; opening: string };

const STEPS = ["Your year", "Your funds", "Starting balances", "Review"] as const;

/**
 * The ≤15-minute setup (spec §6.1). Four short steps, one write at the end.
 * Opening balances are the step that matters most: without them fund reports
 * are wrong forever, so the totals must match before Finish is enabled.
 */
export function FinanceSetupWizard({
  initialFunds,
  today,
}: {
  initialFunds: { id: string; name: string; restriction: FundRestriction }[];
  today: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [fiscalStart, setFiscalStart] = useState(1);
  const [booksStart, setBooksStart] = useState(`${today.slice(0, 7)}-01`);
  const [denomination, setDenomination] = useState<Denomination>("nazarene");
  const [funds, setFunds] = useState<FundDraft[]>(() =>
    initialFunds.map((f, i) => ({ key: `f${i}`, id: f.id, name: f.name, restriction: f.restriction, opening: "" })),
  );
  const [checking, setChecking] = useState("");
  const [savings, setSavings] = useState("");

  const generalKey = funds.find((f) => f.restriction === "unrestricted")?.key ?? funds[0]?.key;
  const bankCents = (parseDollarsToCents(checking, { allowZero: true }) ?? 0) + (parseDollarsToCents(savings, { allowZero: true }) ?? 0);
  const fundCents = funds.map((f) => parseDollarsToCents(f.opening, { allowZero: true }) ?? 0);
  const fundedCents = fundCents.reduce((s, c) => s + c, 0);
  const difference = bankCents - fundedCents;
  const badAmounts =
    [checking, savings, ...funds.map((f) => f.opening)].some(
      (v) => v.trim() !== "" && parseDollarsToCents(v, { allowZero: true }) === null,
    );

  const stepError = useMemo(() => {
    if (step === 0) {
      if (!isYmd(booksStart)) return "Pick the date your books start.";
      if (booksStart > today) return "The start date can't be in the future.";
    }
    if (step === 1) {
      if (!funds.length) return "Keep at least one fund.";
      if (funds.some((f) => !f.name.trim())) return "Name each fund.";
      const names = funds.map((f) => f.name.trim().toLowerCase());
      if (new Set(names).size !== names.length) return "Two funds have the same name.";
      if (!funds.some((f) => f.restriction === "unrestricted")) return "Keep one fund available for anything (usually General).";
    }
    if (step === 2) {
      if (badAmounts) return "Amounts look like 1250.00.";
      if (difference !== 0) return "Your funds need to add up to what's in the bank.";
    }
    return null;
  }, [step, booksStart, today, funds, badAmounts, difference]);

  function updateFund(key: string, patch: Partial<FundDraft>) {
    setFunds((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }

  function putRestInGeneral() {
    if (!generalKey) return;
    const general = funds.find((f) => f.key === generalKey)!;
    const current = parseDollarsToCents(general.opening, { allowZero: true }) ?? 0;
    const next = current + difference;
    if (next < 0) return;
    updateFund(generalKey, { opening: centsToInputValue(next) });
  }

  function finish() {
    setError(null);
    const input: SetupInput = {
      fiscalYearStartMonth: fiscalStart,
      booksStartDate: booksStart,
      denomination,
      funds: funds.map((f, i) => ({ id: f.id, name: f.name.trim(), restriction: f.restriction, openingCents: fundCents[i] })),
      checkingCents: parseDollarsToCents(checking, { allowZero: true }) ?? 0,
      savingsCents: parseDollarsToCents(savings, { allowZero: true }) ?? 0,
    };
    startTransition(async () => {
      const result = await completeFinanceSetup(input);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success("Finance is set up. Your Overview is ready.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <ol aria-label="Setup steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, index) => {
          const done = index < step;
          const current = index === step;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2 text-[15px] font-semibold",
                current && "border-primary/40 bg-primary/[0.05] text-foreground dark:border-accent/50 dark:bg-accent/10",
                done && "border-border bg-card text-foreground",
                !current && !done && "border-dashed border-border text-muted-foreground",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-sm",
                  done ? "bg-emerald-600 text-white" : current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <Check className="size-4" /> : index + 1}
              </span>
              {label}
            </li>
          );
        })}
      </ol>

      <Card className="flex flex-col gap-6 p-5 sm:p-8">
        {step === 0 && (
          <div className="flex flex-col gap-6">
            <StepHeading title="Your church year" description="Most churches run January to December. We only support cash basis: money counts when it moves." />
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Your financial year starts in" htmlFor="fy-start">
                <Select id="fy-start" value={String(fiscalStart)} onChange={(e) => setFiscalStart(Number(e.target.value))}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Start keeping books in FaithForm on"
                htmlFor="books-start"
                help="Usually the first day of this month or this year. Gifts from Giving on or after this date come in automatically."
              >
                <Input id="books-start" type="date" value={booksStart} max={today} onChange={(e) => setBooksStart(e.target.value)} />
              </Field>
              <Field
                label="Denomination"
                htmlFor="denomination"
                help="Names a few lines the way your denomination's reports do, like apportionments."
                className="sm:col-span-2"
              >
                <Select id="denomination" value={denomination} onChange={(e) => setDenomination(e.target.value as Denomination)}>
                  {DENOMINATIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-6">
            <StepHeading
              title="Do you hold money for a specific purpose?"
              description="A building fund, a missions trip, benevolence. Money given for a purpose can only be spent on it, and the books will show it. These are the same funds people give to in Giving."
            />
            <ul className="flex flex-col gap-3">
              {funds.map((fund) => (
                <li key={fund.key} className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 sm:flex-row sm:items-center">
                  <label className="sr-only" htmlFor={`fund-${fund.key}`}>
                    Fund name
                  </label>
                  <Input
                    id={`fund-${fund.key}`}
                    value={fund.name}
                    onChange={(e) => updateFund(fund.key, { name: e.target.value })}
                    className="sm:max-w-56"
                  />
                  <SegmentedControl
                    label={`What ${fund.name || "this fund"} is for`}
                    value={fund.restriction}
                    options={RESTRICTION_OPTIONS}
                    onChange={(value) => updateFund(fund.key, { restriction: value })}
                    className="flex-1"
                  />
                  {!fund.id && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setFunds((list) => list.filter((f) => f.key !== fund.key))}
                    >
                      <Trash2 className="size-4" aria-hidden />
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() =>
                setFunds((list) => [
                  ...list,
                  { key: `new${Date.now()}`, id: null, name: "", restriction: "donor_restricted", opening: "" },
                ])
              }
            >
              <Plus className="size-4" aria-hidden />
              Add a fund
            </Button>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-6">
            <StepHeading
              title={`What did you have on ${formatDay(addDays(booksStart, -1))}?`}
              description="Your bank balance the day before you start, and how much of it belongs to each fund. Check your last bank statement."
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Checking account" htmlFor="checking">
                <MoneyInput id="checking" value={checking} onChange={(e) => setChecking(e.target.value)} />
              </Field>
              <Field label="Savings account" htmlFor="savings" help="Leave blank if you don't have one.">
                <MoneyInput id="savings" value={savings} onChange={(e) => setSavings(e.target.value)} />
              </Field>
            </div>
            <div className="flex flex-col gap-3">
              <h3 className="text-base font-semibold">How much of that belongs to each fund</h3>
              <ul className="divide-y divide-border rounded-2xl border border-border">
                {funds.map((fund) => (
                  <li key={fund.key} className="flex items-center justify-between gap-4 px-4 py-3">
                    <label htmlFor={`open-${fund.key}`} className="min-w-0">
                      <span className="block truncate font-semibold">{fund.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {RESTRICTION_OPTIONS.find((o) => o.value === fund.restriction)?.label}
                      </span>
                    </label>
                    <MoneyInput
                      id={`open-${fund.key}`}
                      value={fund.opening}
                      onChange={(e) => updateFund(fund.key, { opening: e.target.value })}
                      className="w-40 shrink-0"
                    />
                  </li>
                ))}
              </ul>
              <div
                role="status"
                className={cn(
                  "flex flex-col gap-3 rounded-2xl px-4 py-3 text-[15px] sm:flex-row sm:items-center sm:justify-between",
                  difference === 0
                    ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200"
                    : "bg-amber-50 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100",
                )}
              >
                <span>
                  {difference === 0 ? (
                    <>
                      <Check className="mr-1.5 inline size-4" aria-hidden />
                      Funds match the bank: {formatCents(bankCents)}
                    </>
                  ) : difference > 0 ? (
                    <>{formatCents(difference)} in the bank isn&apos;t in a fund yet.</>
                  ) : (
                    <>Funds are {formatCents(-difference)} more than the bank holds.</>
                  )}
                </span>
                {difference > 0 && generalKey && (
                  <Button type="button" variant="outline" size="sm" onClick={putRestInGeneral}>
                    Put the rest in {funds.find((f) => f.key === generalKey)?.name || "General"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-6">
            <StepHeading title="Ready to start" description="You can change lines, funds and settings any time in Finance settings." />
            <dl className="grid gap-4 sm:grid-cols-2">
              <Summary label="Year starts in" value={MONTHS[fiscalStart - 1]} />
              <Summary label="Books start" value={formatDay(booksStart)} />
              <Summary label="Denomination" value={DENOMINATIONS.find((d) => d.value === denomination)?.label ?? ""} />
              <Summary label="In the bank" value={formatCents(bankCents)} />
            </dl>
            <ul className="divide-y divide-border rounded-2xl border border-border">
              {funds.map((fund, i) => (
                <li key={fund.key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <span>
                    <span className="font-semibold">{fund.name}</span>{" "}
                    <span className="text-muted-foreground">· {RESTRICTION_OPTIONS.find((o) => o.value === fund.restriction)?.label}</span>
                  </span>
                  <span className="tabular-nums font-semibold">{formatCents(fundCents[i])}</span>
                </li>
              ))}
            </ul>
            <p className="rounded-2xl bg-muted/60 px-4 py-3 text-[15px] text-muted-foreground">{FINANCE_LIABILITY_NOTE}</p>
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-[15px] font-medium text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          {step > 0 ? (
            <Button type="button" variant="ghost" onClick={() => setStep(step - 1)} disabled={pending}>
              <ArrowLeft className="size-4" aria-hidden />
              Back
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col items-stretch gap-2 sm:items-end">
            {stepError && <p className="text-sm text-muted-foreground">{stepError}</p>}
            {step < STEPS.length - 1 ? (
              <Button type="button" size="lg" onClick={() => setStep(step + 1)} disabled={Boolean(stepError)}>
                Continue
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            ) : (
              <Button type="button" size="lg" onClick={finish} disabled={pending}>
                {pending ? "Setting up…" : "Set up Finance"}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function StepHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="space-y-1.5">
      <h2 className="font-heading text-xl font-semibold leading-tight">{title}</h2>
      <p className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-background px-4 py-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold">{value}</dd>
    </div>
  );
}
