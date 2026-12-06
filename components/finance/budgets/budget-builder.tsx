"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Copy,
  FilePen,
  Gavel,
  Home,
  Loader2,
  Lock,
  Plus,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";

import {
  adoptBudget,
  copyBudget,
  deleteBudget,
  recordHousingAllowance,
  renameBudget,
  saveBudget,
  setBudgetStatus,
} from "@/app/dashboard/finance/budgets/actions";
import { Amount, Field, type FundOption } from "@/components/finance/fields";
import { AddLineDialog, AdoptDialog, HousingAllowanceDialog, RenameDialog } from "@/components/finance/budgets/budget-dialogs";
import { BudgetLinesTable, groupKey } from "@/components/finance/budgets/budget-lines-table";
import { PercentInput } from "@/components/finance/budgets/inputs";
import { BudgetStatusBadge, HOUSING_DISCLAIMER, ReadOnlyNote } from "@/components/finance/budgets/parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { SectionHeader } from "@/components/ui/page-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import { undoToast } from "@/lib/ui/undo-toast";
import { budgetSurplus, buildBudget, lineKey, type BaseLine, type BuiltLine } from "@/lib/finance/budget-math";
import {
  formatPct,
  groupByCategory,
  housingAllowanceBudgeted,
  pruneAssumptions,
  sortBase,
} from "@/lib/finance/budget-builder";
import { formatDay } from "@/lib/finance/dates";
import { formatCents } from "@/lib/finance/money";
import type { Account, BudgetAssumptions, BudgetStatus } from "@/lib/finance/types";

export type BuilderBudget = {
  id: string;
  name: string;
  status: BudgetStatus;
  fiscalYear: number;
  basedOn: "prior_actuals" | "prior_budget" | "blank";
  adoptedOn: string | null;
  adoptionNote: string | null;
  amendsName: string | null;
};

export type BudgetBuilderProps = {
  budget: BuilderBudget;
  yearLabel: string;
  monthLabels: string[];
  accounts: Account[];
  funds: FundOption[];
  generalFundId: string | null;
  initialBase: BaseLine[];
  initialAssumptions: BudgetAssumptions;
  canWrite: boolean;
  housing: { ministerName: string; amountCents: number; designatedOn: string }[];
  /** Name of the budget already adopted for this year (not this one). */
  adoptedSibling: string | null;
  /** Another budget of the same year, for "Compare". */
  compareWithId: string | null;
  today: string;
};

const BASED_ON: Record<BuilderBudget["basedOn"], string> = {
  prior_actuals: "Started from last year's actuals",
  prior_budget: "Started from last year's budget",
  blank: "Started blank",
};

type Draft = { base: BaseLine[]; assumptions: BudgetAssumptions; version: number };

/** Debounced autosave that never drops input: queued, retried on demand, flushed on leave. */
function useAutosave(budgetId: string, draft: Draft, enabled: boolean) {
  const draftRef = React.useRef(draft);
  const savedVersion = React.useRef(0);
  const inFlight = React.useRef<Promise<boolean> | null>(null);
  const disposed = React.useRef(false);
  const [savedAt, setSavedAt] = React.useState<{ version: number; at: string | null }>({ version: 0, at: null });
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const saveNow = React.useCallback(async (): Promise<boolean> => {
    while (inFlight.current) await inFlight.current;
    const snapshot = draftRef.current;
    if (snapshot.version === savedVersion.current || disposed.current) return true;
    setSaving(true);
    const run = (async () => {
      try {
        const result = await saveBudget({ budgetId, base: snapshot.base, assumptions: snapshot.assumptions });
        if (!result.ok) {
          setError(result.error);
          return false;
        }
        savedVersion.current = snapshot.version;
        setSavedAt({ version: snapshot.version, at: result.savedAt });
        setError(null);
        return true;
      } catch {
        setError("We couldn't save the budget. Check your connection, then try again.");
        return false;
      } finally {
        setSaving(false);
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, [budgetId]);

  React.useEffect(() => {
    if (!enabled || draft.version === savedVersion.current) return;
    const timer = window.setTimeout(() => void saveNow(), 1200);
    return () => window.clearTimeout(timer);
  }, [draft.version, enabled, saveNow]);

  // Warn before closing the tab with unsaved changes; save on in-app navigation.
  React.useEffect(() => {
    const latest = draftRef;
    const saved = savedVersion;
    const gone = disposed;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (latest.current.version !== saved.current && !gone.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      const snapshot = latest.current;
      if (enabled && snapshot.version !== saved.current && !gone.current) {
        void saveBudget({ budgetId, base: snapshot.base, assumptions: snapshot.assumptions });
      }
    };
  }, [budgetId, enabled]);

  const dirty = draft.version !== savedAt.version;
  return { saveNow, saving, error, dirty, savedAt: savedAt.at, dispose: () => (disposed.current = true) };
}

export function BudgetBuilder(props: BudgetBuilderProps) {
  const { budget, canWrite, yearLabel } = props;
  const router = useRouter();
  const editable = canWrite && (budget.status === "draft" || budget.status === "proposed");
  const accounts = React.useMemo(() => new Map(props.accounts.map((a) => [a.id, a])), [props.accounts]);
  const fundOrder = React.useMemo(() => props.funds.map((f) => f.id), [props.funds]);
  const fundNames = React.useMemo(() => new Map(props.funds.map((f) => [f.id, f.name])), [props.funds]);
  const fundLabel = React.useCallback(
    (fundId: string) => (fundId === props.generalFundId ? null : (fundNames.get(fundId) ?? "Another fund")),
    [fundNames, props.generalFundId],
  );

  const [draft, setDraft] = React.useState<Draft>({
    base: props.initialBase,
    assumptions: props.initialAssumptions,
    version: 0,
  });
  const { base, assumptions } = draft;
  const autosave = useAutosave(budget.id, draft, editable);

  const built = React.useMemo(() => buildBudget({ base, accounts, assumptions }), [base, accounts, assumptions]);
  const totals = budgetSurplus(built, accounts);
  const groups = React.useMemo(() => groupByCategory(built, accounts), [built, accounts]);
  const lastYear = React.useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const line of base) {
      const type = accounts.get(line.accountId)?.type;
      if (type === "income") income += line.annualCents;
      else if (type === "expense") expense += line.annualCents;
    }
    return { income, expense };
  }, [base, accounts]);
  const housingCents = housingAllowanceBudgeted(built, accounts);

  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
  const [view, setView] = React.useState<"year" | "months">("year");
  const [dialog, setDialog] = React.useState<null | "rename" | "adopt" | "add" | "housing">(null);
  const [busy, startBusy] = React.useTransition();

  // Sticky header offset under the summary bar.
  const barRef = React.useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = React.useState(0);
  React.useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setBarHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // ---- edits ---------------------------------------------------------------

  const editAssumptions = (change: (a: BudgetAssumptions) => BudgetAssumptions) =>
    setDraft((d) => ({ ...d, assumptions: change(d.assumptions), version: d.version + 1 }));

  const setRecord = (field: "categoryPct" | "linePct" | "lineAmounts", key: string, value: number | undefined) =>
    editAssumptions((a) => {
      const record = { ...(a[field] ?? {}) };
      if (value === undefined) delete record[key];
      else record[key] = value;
      const next: BudgetAssumptions = { ...a, [field]: record };
      if (!Object.keys(record).length) delete next[field];
      return next;
    });

  const toggleLock = (key: string) =>
    editAssumptions((a) => {
      const locked = new Set(a.locked ?? []);
      if (locked.has(key)) locked.delete(key);
      else locked.add(key);
      const next: BudgetAssumptions = { ...a, locked: [...locked] };
      if (!locked.size) delete next.locked;
      return next;
    });

  const removeLine = (line: BuiltLine) => {
    const original = base.find((l) => lineKey(l.accountId, l.fundId) === line.key);
    if (!original) return;
    const rules = {
      amount: assumptions.lineAmounts?.[line.key],
      pct: assumptions.linePct?.[line.key],
      locked: (assumptions.locked ?? []).includes(line.key),
    };
    setDraft((d) => {
      const nextBase = d.base.filter((l) => lineKey(l.accountId, l.fundId) !== line.key);
      return { base: nextBase, assumptions: pruneAssumptions(d.assumptions, nextBase), version: d.version + 1 };
    });
    const name = accounts.get(line.accountId)?.name ?? "The line";
    const fund = fundLabel(line.fundId);
    undoToast(`Removed ${name}${fund ? ` (${fund})` : ""} from this budget.`, () => {
      setDraft((d) => {
        if (d.base.some((l) => lineKey(l.accountId, l.fundId) === line.key)) return d;
        const a = { ...d.assumptions };
        if (rules.amount !== undefined) a.lineAmounts = { ...(a.lineAmounts ?? {}), [line.key]: rules.amount };
        if (rules.pct !== undefined) a.linePct = { ...(a.linePct ?? {}), [line.key]: rules.pct };
        if (rules.locked) a.locked = [...(a.locked ?? []), line.key];
        return { base: sortBase([...d.base, original], accounts, fundOrder), assumptions: a, version: d.version + 1 };
      });
    }, { undoneMessage: `${name} is back in the budget.` });
  };

  const addLine = (accountId: string, fundId: string) => {
    setDraft((d) => ({
      ...d,
      base: sortBase([...d.base, { accountId, fundId, annualCents: 0 }], accounts, fundOrder),
      version: d.version + 1,
    }));
    const account = accounts.get(accountId);
    const parent = account?.parentId ?? null;
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(groupKey({ type: account?.type === "income" ? "income" : "expense", categoryId: parent }));
      return next;
    });
    toast.success(`Added ${account?.name ?? "the line"}. Type this year's amount in the table.`);
  };

  // ---- budget actions --------------------------------------------------------

  const flush = async (): Promise<boolean> => {
    if (!editable) return true;
    const ok = await autosave.saveNow();
    if (!ok) toast.error("Your latest changes aren't saved yet. Save them first, then try again.");
    return ok;
  };

  const makeCopy = () =>
    startBusy(async () => {
      if (!(await flush())) return;
      const result = await copyBudget({ budgetId: budget.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`Made ${result.name}. You're editing the copy now; the original hasn't changed.`);
      router.push(`/dashboard/finance/budgets/${result.budgetId}`);
    });

  const changeStatus = (next: "draft" | "proposed") =>
    startBusy(async () => {
      if (!(await flush())) return;
      const previous = budget.status === "proposed" ? "proposed" : "draft";
      const result = await setBudgetStatus({ budgetId: budget.id, status: next });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      router.refresh();
      undoToast(
        next === "proposed" ? `${budget.name} is marked as proposed for the board.` : `${budget.name} is back to draft.`,
        async () => {
          const undone = await setBudgetStatus({ budgetId: budget.id, status: previous });
          router.refresh();
          return undone.ok ? null : undone.error;
        },
      );
    });

  const remove = () =>
    startBusy(async () => {
      const ok = await confirmAction({
        title: `Delete ${budget.name}?`,
        description: "This budget and all its lines are removed for good. Other budgets and your books aren't affected.",
        confirmLabel: "Delete budget",
        destructive: true,
      });
      if (!ok) return;
      autosave.dispose();
      const result = await deleteBudget({ budgetId: budget.id });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`Deleted ${budget.name}.`);
      router.push("/dashboard/finance/budgets");
    });

  const openAdopt = () =>
    startBusy(async () => {
      if (await flush()) setDialog("adopt");
    });

  // ---- render ------------------------------------------------------------------

  const primary = !canWrite ? null : editable ? (
    <Button size="lg" onClick={openAdopt} disabled={busy}>
      <Gavel aria-hidden />
      Adopt budget
    </Button>
  ) : (
    <Button size="lg" onClick={makeCopy} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Copy aria-hidden />}
      {budget.status === "adopted" ? "Make an amended copy" : "Make a copy"}
    </Button>
  );

  const needsHousing = housingCents > 0 && props.housing.length === 0 && budget.status !== "archived";

  return (
    <div className="flex w-full flex-col gap-8">
      <div className="flex flex-col gap-4">
        <Link
          href="/dashboard/finance/budgets"
          className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-3 w-fit")}
        >
          <ArrowLeft aria-hidden />
          All budgets
        </Link>
        <SectionHeader
          title={budget.name}
          description={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <BudgetStatusBadge status={budget.status} />
              <span>
                {yearLabel} · {BASED_ON[budget.basedOn]}
                {budget.amendsName ? ` · Amends ${budget.amendsName}` : ""}
              </span>
            </span>
          }
          action={primary}
        />
        {(editable || props.compareWithId) && (
          <div className="flex flex-wrap gap-3">
            {editable && (
              <>
                <Button variant="outline" size="sm" onClick={makeCopy} disabled={busy}>
                  <Copy aria-hidden />
                  Make a copy
                </Button>
                {budget.status === "draft" ? (
                  <Button variant="outline" size="sm" onClick={() => changeStatus("proposed")} disabled={busy}>
                    <Send aria-hidden />
                    Mark as proposed
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => changeStatus("draft")} disabled={busy}>
                    <Undo2 aria-hidden />
                    Move back to draft
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setDialog("rename")} disabled={busy}>
                  <FilePen aria-hidden />
                  Rename
                </Button>
              </>
            )}
            {props.compareWithId && (
              <Link
                href={`/dashboard/finance/budgets/compare?a=${budget.id}&b=${props.compareWithId}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <ArrowLeftRight aria-hidden />
                Compare
              </Link>
            )}
            {editable && (
              <Button variant="destructive" size="sm" onClick={remove} disabled={busy}>
                <Trash2 aria-hidden />
                Delete budget
              </Button>
            )}
          </div>
        )}
      </div>

      {!canWrite && <ReadOnlyNote />}
      {budget.status === "adopted" && (
        <Notice icon={Lock}>
          <p className="font-semibold text-foreground">
            Adopted {budget.adoptedOn ? formatDay(budget.adoptedOn) : ""}
            {budget.adoptionNote ? ` · ${budget.adoptionNote}` : ""}
          </p>
          <p>
            This budget is locked. It&apos;s what your reports compare against for {yearLabel}. To change it mid-year,
            make an amended copy and adopt that; this one is kept as archived.
          </p>
        </Notice>
      )}
      {budget.status === "archived" && (
        <Notice icon={Lock}>
          <p className="font-semibold text-foreground">Archived</p>
          <p>
            A later version was adopted for {yearLabel}. This one is kept, unchanged, for the record
            {budget.adoptedOn ? ` (it was adopted ${formatDay(budget.adoptedOn)})` : ""}.
          </p>
        </Notice>
      )}

      {/* Live totals, kept in view while editing. */}
      <div
        ref={barRef}
        className="sticky top-0 z-20 rounded-2xl border border-border bg-card/95 px-5 py-3 shadow-card backdrop-blur supports-[backdrop-filter]:bg-card/85 dark:shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
          <dl className="grid min-w-0 flex-1 grid-cols-3 gap-4">
            <SummaryFigure label="Income" cents={totals.incomeCents} />
            <SummaryFigure label="Expenses" cents={totals.expenseCents} />
            <SummaryFigure label="Surplus / (Deficit)" cents={totals.surplusCents} signed />
          </dl>
          {editable && (
            <SaveStatus
              saving={autosave.saving}
              error={autosave.error}
              dirty={autosave.dirty}
              onSave={() => void autosave.saveNow()}
            />
          )}
        </div>
      </div>

      {needsHousing && (
        <Notice icon={Home}>
          <p className="font-semibold text-foreground">
            Has your board designated the {yearLabel} housing allowance?
          </p>
          <p>
            This budget has {formatCents(housingCents, { whole: true })} for the pastor&apos;s housing allowance. It has
            to be designated before the year it applies to. {HOUSING_DISCLAIMER}
          </p>
          {canWrite && (
            <Button variant="outline" size="sm" className="mt-1 w-fit" onClick={() => setDialog("housing")}>
              Record the designation
            </Button>
          )}
        </Notice>
      )}
      {props.housing.length > 0 && housingCents > 0 && (
        <p className="flex items-center gap-2 text-[15px] text-muted-foreground">
          <Check aria-hidden className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          {yearLabel} housing allowance designated:{" "}
          {props.housing
            .map((h) => `${formatCents(h.amountCents, { whole: true })} for ${h.ministerName} on ${formatDay(h.designatedOn)}`)
            .join("; ")}
          .
        </p>
      )}

      {editable ? (
        <Card className="p-6">
          <div className="space-y-1">
            <h3 className="font-heading text-lg font-bold text-foreground">How this year changes</h3>
            <p className="text-[15px] text-muted-foreground">
              Last year: {formatCents(lastYear.income, { whole: true })} income and{" "}
              {formatCents(lastYear.expense, { whole: true })} expenses. Change everything by a percentage here, then
              adjust any line below.
            </p>
          </div>
          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <Field label="Income change" htmlFor="budget-income-pct" help="For example, 8 for 8% more than last year.">
              <PercentInput
                id="budget-income-pct"
                value={assumptions.incomePct}
                placeholder="0"
                onCommit={(value) => editAssumptions((a) => ({ ...a, incomePct: value }))}
              />
            </Field>
            <Field label="Expense change" htmlFor="budget-expense-pct" help="For example, 4 for costs 4% higher.">
              <PercentInput
                id="budget-expense-pct"
                value={assumptions.expensePct}
                placeholder="0"
                onCommit={(value) => editAssumptions((a) => ({ ...a, expensePct: value }))}
              />
            </Field>
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">Spread over the months</span>
              <SegmentedControl
                label="Spread over the months"
                value={assumptions.seasonality ?? "even"}
                options={[
                  { value: "even", label: "Spread evenly" },
                  { value: "prior_year", label: "Follow last year's pattern" },
                ]}
                onChange={(value) => editAssumptions((a) => ({ ...a, seasonality: value }))}
              />
              <p className="text-sm text-muted-foreground">
                Last year&apos;s pattern keeps summer dips and December&apos;s spike in each month. Lines with no
                months last year are spread evenly.
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <p className="text-[15px] text-muted-foreground">
          Income {formatPct(assumptions.incomePct ?? 0)} and expenses {formatPct(assumptions.expensePct ?? 0)} from last
          year, {assumptions.seasonality === "prior_year" ? "following last year's monthly pattern" : "spread evenly over the months"}.
        </p>
      )}

      <section aria-labelledby="budget-lines-heading" className="flex flex-col gap-4">
        <SectionHeader
          id="budget-lines-heading"
          title="Lines"
          description={
            editable
              ? "Type an amount to fix a line, or give it its own %. Lock a line to keep last year's amount: the % changes won't touch it."
              : "Last year's amount and this year's, line by line."
          }
          action={
            <SegmentedControl
              label="Show"
              value={view}
              options={[
                { value: "year", label: "Year totals" },
                { value: "months", label: "Each month" },
              ]}
              onChange={setView}
            />
          }
        />
        {groups.length ? (
          <BudgetLinesTable
            groups={groups}
            accounts={accounts}
            assumptions={assumptions}
            fundLabel={fundLabel}
            editable={editable}
            view={view}
            monthLabels={props.monthLabels}
            yearLabel={yearLabel}
            collapsed={collapsed}
            onToggleGroup={(key) =>
              setCollapsed((current) => {
                const next = new Set(current);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            onCategoryPct={(id, value) => setRecord("categoryPct", id, value)}
            onLinePct={(key, value) => setRecord("linePct", key, value)}
            onLineAmount={(key, value) => setRecord("lineAmounts", key, value)}
            onToggleLock={toggleLock}
            onRemove={removeLine}
            stickyTop={barHeight}
          />
        ) : (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-[15px] text-muted-foreground">
            This budget has no lines yet.{editable ? " Add one to start." : ""}
          </p>
        )}
        {editable && (
          <Button variant="outline" className="w-fit" onClick={() => setDialog("add")}>
            <Plus aria-hidden />
            Add a line
          </Button>
        )}
      </section>

      {dialog === "rename" && (
        <RenameDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          currentName={budget.name}
          onRename={async (name) => {
            const result = await renameBudget({ budgetId: budget.id, name });
            if (!result.ok) return result.error;
            toast.success(`Renamed to ${name}.`);
            router.refresh();
            return null;
          }}
        />
      )}
      {dialog === "adopt" && (
        <AdoptDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          budgetName={budget.name}
          yearLabel={yearLabel}
          replacing={props.adoptedSibling}
          today={props.today}
          onAdopt={async ({ adoptedOn, note }) => {
            if (!(await autosave.saveNow())) return "Your latest changes aren't saved yet. Save them, then adopt.";
            const result = await adoptBudget({ budgetId: budget.id, adoptedOn, note });
            if (!result.ok) return result.error;
            toast.success(`${budget.name} is adopted. Reports now compare ${yearLabel} against it.`);
            router.refresh();
            return null;
          }}
        />
      )}
      {dialog === "add" && (
        <AddLineDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          accounts={props.accounts}
          funds={props.funds}
          defaultFundId={props.generalFundId ?? props.funds.find((f) => f.isActive)?.id ?? ""}
          hasLine={(accountId, fundId) => base.some((l) => l.accountId === accountId && l.fundId === fundId)}
          onAdd={addLine}
        />
      )}
      {dialog === "housing" && (
        <HousingAllowanceDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          yearLabel={yearLabel}
          suggestedCents={housingCents}
          today={props.today}
          onRecord={async (input) => {
            const result = await recordHousingAllowance({ fiscalYear: budget.fiscalYear, ...input });
            if (!result.ok) return result.error;
            toast.success(`Recorded the ${yearLabel} housing allowance for ${input.ministerName}.`);
            router.refresh();
            return null;
          }}
        />
      )}
    </div>
  );
}

function SummaryFigure({ label, cents, signed }: { label: string; cents: number; signed?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-sm text-muted-foreground">{label}</dt>
      <dd className="font-heading text-base font-bold text-foreground sm:text-xl">
        <Amount cents={cents} whole tone={signed ? "signed" : "plain"} />
      </dd>
    </div>
  );
}

function SaveStatus({
  saving,
  error,
  dirty,
  onSave,
}: {
  saving: boolean;
  error: string | null;
  dirty: boolean;
  onSave: () => void;
}) {
  return (
    <div aria-live="polite" className="flex min-h-11 items-center gap-3 text-[15px]">
      {saving ? (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          Saving…
        </span>
      ) : error ? (
        <>
          <span className="flex items-center gap-2 font-medium text-destructive">
            <AlertCircle aria-hidden className="size-4 shrink-0" />
            Not saved. {error}
          </span>
          <Button size="sm" variant="outline" onClick={onSave}>
            Try again
          </Button>
        </>
      ) : dirty ? (
        <>
          <span className="text-muted-foreground">Unsaved changes</span>
          <Button size="sm" variant="outline" onClick={onSave}>
            Save now
          </Button>
        </>
      ) : (
        <span className="flex items-center gap-2 text-muted-foreground">
          <Check aria-hidden className="size-4 text-emerald-600 dark:text-emerald-400" />
          All changes saved
        </span>
      )}
    </div>
  );
}

function Notice({ icon: Icon, children }: { icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 rounded-2xl border border-border bg-card px-5 py-4 shadow-card dark:shadow-none">
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/[0.07] text-primary dark:bg-accent/15 dark:text-accent"
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-1 text-[15px] leading-relaxed text-muted-foreground">{children}</div>
    </div>
  );
}
