"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { createBudget, getBudgetSources, type BudgetSourcesInfo } from "@/app/dashboard/finance/budgets/actions";
import { Field } from "@/components/finance/fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/finance/money";
import type { BudgetSource } from "@/lib/finance/budget-builder";

export type YearChoice = { value: number; label: string; defaultName: string };

/** "Start a budget": the page's one primary action. */
export function StartBudgetButton({ years, defaultYear }: { years: YearChoice[]; defaultYear: number }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        Start a budget
      </Button>
      {open && <StartBudgetDialog open={open} onOpenChange={setOpen} years={years} defaultYear={defaultYear} />}
    </>
  );
}

type SourcesState = { year: number; info: BudgetSourcesInfo | null; error: string | null };

function StartBudgetDialog({
  open,
  onOpenChange,
  years,
  defaultYear,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  years: YearChoice[];
  defaultYear: number;
}) {
  const router = useRouter();
  const formId = React.useId();
  const [fiscalYear, setFiscalYear] = React.useState(defaultYear);
  const choice = years.find((y) => y.value === fiscalYear) ?? years[0];
  const [name, setName] = React.useState(choice.defaultName);
  const [nameEdited, setNameEdited] = React.useState(false);
  const [source, setSource] = React.useState<BudgetSource | null>(null);
  const [sources, setSources] = React.useState<SourcesState | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, startTransition] = React.useTransition();

  // Look up what last year has to offer whenever the year changes.
  React.useEffect(() => {
    let cancelled = false;
    getBudgetSources(fiscalYear)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          setSources({ year: fiscalYear, info: null, error: result.error });
          return;
        }
        setSources({ year: fiscalYear, info: result.sources, error: null });
        setSource((current) => {
          if (current === "prior_actuals" && result.sources.actuals.lines) return current;
          if (current === "prior_budget" && result.sources.priorBudget) return current;
          if (current === "blank") return current;
          if (result.sources.actuals.lines) return "prior_actuals";
          if (result.sources.priorBudget) return "prior_budget";
          return "blank";
        });
      })
      .catch(() => {
        if (!cancelled) setSources({ year: fiscalYear, info: null, error: "We couldn't look up last year's numbers." });
      });
    return () => {
      cancelled = true;
    };
  }, [fiscalYear]);

  const current = sources?.year === fiscalYear ? sources : null;
  const info = current?.info ?? null;
  const loading = !current;
  const actualsReady = Boolean(info?.actuals.lines);
  const priorReady = Boolean(info?.priorBudget);

  const changeYear = (value: number) => {
    setFiscalYear(value);
    const next = years.find((y) => y.value === value);
    if (next && !nameEdited) setName(next.defaultName);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the budget a name.");
      return;
    }
    const startFrom = source ?? "blank";
    startTransition(async () => {
      const result = await createBudget({ fiscalYear, name: trimmed, startFrom });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(`${trimmed} is ready. Set the percentages or change any line; it saves as you go.`);
      onOpenChange(false);
      router.push(`/dashboard/finance/budgets/${result.budgetId}`);
    });
  };

  const priorLabel = info?.priorLabel ?? "last year";
  const options: { value: BudgetSource; title: string; description: React.ReactNode; disabled: boolean }[] = [
    {
      value: "prior_actuals",
      title: "Last year's actuals",
      description: loading
        ? "Looking up what came in and went out last year…"
        : actualsReady
          ? `What really happened in ${priorLabel}: ${formatCents(info!.actuals.incomeCents, { whole: true })} came in, ${formatCents(info!.actuals.expenseCents, { whole: true })} went out.`
          : `Nothing was recorded for ${priorLabel}, so there's nothing to start from. Start blank instead.`,
      disabled: !actualsReady,
    },
    {
      value: "prior_budget",
      title: "Last year's budget",
      description: loading
        ? "Looking for last year's adopted budget…"
        : info?.priorBudget
          ? `${info.priorBudget.name}: ${formatCents(info.priorBudget.incomeCents, { whole: true })} income, ${formatCents(info.priorBudget.expenseCents, { whole: true })} expenses.`
          : `${priorLabel} has no adopted budget.`,
      disabled: !priorReady,
    },
    {
      value: "blank",
      title: "Blank",
      description: "Every income and expense line at $0 in the General fund. You type in each amount.",
      disabled: false,
    },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent aria-labelledby={`${formId}-title`} className="max-w-xl">
        <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col">
          <DialogHeader className="pr-14">
            <DialogTitle id={`${formId}-title`}>Start a budget</DialogTitle>
            <DialogDescription>
              Pick the year and where the numbers start. You can change every line afterwards.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-auto space-y-6 overflow-y-auto px-6 py-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Year" htmlFor={`${formId}-year`}>
                <Select
                  id={`${formId}-year`}
                  value={String(fiscalYear)}
                  onChange={(e) => changeYear(Number(e.target.value))}
                >
                  {years.map((y) => (
                    <option key={y.value} value={y.value}>
                      {y.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Name" htmlFor={`${formId}-name`}>
                <Input
                  id={`${formId}-name`}
                  value={name}
                  maxLength={80}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameEdited(true);
                  }}
                />
              </Field>
            </div>
            <fieldset className="space-y-3">
              <legend className="mb-2 text-[15px] font-semibold text-foreground">Start from</legend>
              {current?.error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {current.error} You can still start blank.
                </p>
              )}
              {options.map((option) => {
                const checked = source === option.value;
                return (
                  <label
                    key={option.value}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-border bg-card px-4 py-3 transition-colors",
                      checked && "border-accent bg-accent/[0.06] ring-1 ring-accent/40",
                      option.disabled && "cursor-not-allowed opacity-70",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${formId}-source`}
                      value={option.value}
                      checked={checked}
                      disabled={option.disabled}
                      onChange={() => setSource(option.value)}
                      className="mt-1 size-5 shrink-0 accent-primary"
                    />
                    <span className="space-y-0.5">
                      <span className="block text-[15px] font-semibold text-foreground">{option.title}</span>
                      <span className="block text-sm text-muted-foreground">{option.description}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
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
            <Button type="submit" disabled={pending || loading || !source}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              Start budget
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
