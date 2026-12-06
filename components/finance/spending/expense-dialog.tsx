"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, SplitSquareHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { recordExpense } from "@/app/dashboard/finance/spending/actions";
import { AccountSelect, Field, FundSelect, MoneyInput } from "@/components/finance/fields";
import { FormError, WarningNotice, type SpendingOptions } from "@/components/finance/spending/shared";
import { ReceiptInput, uploadReceipt } from "@/components/finance/spending/receipt-input";
import { VendorPicker, type VendorChoice } from "@/components/finance/spending/vendor-picker";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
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
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/finance/dates";
import {
  guardrailWarnings,
  remainingLabel,
  splitRemaining,
  validateSplits,
  vendorPrefillLine,
  type SplitDraft,
} from "@/lib/finance/expense-input";
import { centsToInputValue, parseDollarsToCents } from "@/lib/finance/money";
import { PAYMENT_METHOD_LABELS, type PaymentMethod, type Vendor } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

/** What the dialog starts with: a bill to pay, or an expense to record again. */
export type ExpensePrefill = {
  title?: string;
  description?: string;
  billId?: string | null;
  billDueDate?: string | null;
  vendorId?: string | null;
  vendorName?: string | null;
  amountCents?: number | null;
  /** Bills: the amount is an estimate, so focus it. */
  amountIsEstimate?: boolean;
  memo?: string;
  paymentMethod?: PaymentMethod;
  checkNumber?: string;
  paidFromAccountId?: string | null;
  notes?: string;
  date?: string;
  splits?: { accountId: string; fundId: string; ministryId: string | null; amountCents: number }[];
};

type Ctx = { open: (prefill?: ExpensePrefill) => void; canWrite: boolean };
const ExpenseDialogContext = React.createContext<Ctx | null>(null);

/** Opens the one "Add expense" dialog from anywhere under the provider (the header button, Pay on a bill). */
export function useExpenseDialog(): Ctx {
  const ctx = React.useContext(ExpenseDialogContext);
  if (!ctx) throw new Error("useExpenseDialog must be used inside ExpenseDialogProvider");
  return ctx;
}

export function ExpenseDialogProvider({
  options,
  canWrite,
  children,
}: {
  options: SpendingOptions | null;
  canWrite: boolean;
  children: React.ReactNode;
}) {
  const [state, setState] = React.useState<{ open: boolean; prefill: ExpensePrefill; key: number }>({
    open: false,
    prefill: {},
    key: 0,
  });
  const open = React.useCallback(
    (prefill: ExpensePrefill = {}) => setState((s) => ({ open: true, prefill, key: s.key + 1 })),
    [],
  );
  const value = React.useMemo(() => ({ open, canWrite: canWrite && Boolean(options) }), [open, canWrite, options]);

  return (
    <ExpenseDialogContext.Provider value={value}>
      {children}
      {canWrite && options && (
        <Dialog open={state.open} onOpenChange={(next) => setState((s) => ({ ...s, open: next }))}>
          {state.open && (
            <ExpenseForm
              key={state.key}
              options={options}
              prefill={state.prefill}
              onDone={() => setState((s) => ({ ...s, open: false }))}
            />
          )}
        </Dialog>
      )}
    </ExpenseDialogContext.Provider>
  );
}

/** The page's primary action. */
export function AddExpenseButton({ className }: { className?: string }) {
  const { open, canWrite } = useExpenseDialog();
  if (!canWrite) return null;
  return (
    <Button size="lg" className={className} onClick={() => open()}>
      <Plus aria-hidden />
      Add expense
    </Button>
  );
}

const METHODS = Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][];

function ExpenseForm({
  options,
  prefill,
  onDone,
}: {
  options: SpendingOptions;
  prefill: ExpensePrefill;
  onDone: () => void;
}) {
  const router = useRouter();
  const formId = React.useId();
  const fid = (name: string) => `${formId}-${name}`;
  const { accounts, funds, ministries } = options;
  const activeMinistries = ministries.filter((m) => m.isActive);
  const defaultFund = options.generalFundId ?? funds.find((f) => f.isActive)?.id ?? "";

  const initialSplits = prefill.splits?.length ? prefill.splits : null;
  const initialTotal =
    prefill.amountCents ?? (initialSplits ? initialSplits.reduce((s, x) => s + x.amountCents, 0) : null);

  const [date, setDate] = React.useState(prefill.date ?? options.today);
  const [vendor, setVendor] = React.useState<VendorChoice>({
    vendorId: prefill.vendorId ?? null,
    name: prefill.vendorName ?? "",
  });
  const [amount, setAmount] = React.useState(centsToInputValue(initialTotal));
  const [splitMode, setSplitMode] = React.useState(Boolean(initialSplits && initialSplits.length > 1));
  const [rows, setRows] = React.useState<SplitDraft[]>(() =>
    initialSplits
      ? initialSplits.map((s) => ({
          accountId: s.accountId,
          fundId: s.fundId,
          ministryId: s.ministryId ?? "",
          amount: centsToInputValue(s.amountCents),
        }))
      : [{ accountId: "", fundId: defaultFund, ministryId: "", amount: "" }],
  );
  const [method, setMethod] = React.useState<PaymentMethod>(prefill.paymentMethod ?? "check");
  const [checkNumber, setCheckNumber] = React.useState(prefill.checkNumber ?? "");
  const [description, setDescription] = React.useState(prefill.description ?? "");
  const [notes, setNotes] = React.useState(prefill.notes ?? "");
  const [paidFrom, setPaidFrom] = React.useState(
    prefill.paidFromAccountId && options.paidFrom.some((a) => a.id === prefill.paidFromAccountId)
      ? prefill.paidFromAccountId
      : (options.defaultPaidFromId ?? options.paidFrom[0]?.id ?? ""),
  );
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  const touch = <T,>(setter: (value: T) => void) => (value: T) => {
    setDirty(true);
    setter(value);
  };

  const totalCents = parseDollarsToCents(amount);
  const remaining = splitRemaining(totalCents, rows);
  const singleRows: SplitDraft[] = [{ ...rows[0], amount: amount }];
  const effectiveRows = splitMode ? rows : singleRows;

  const warnings = guardrailWarnings({
    splits: effectiveRows.map((r) => ({
      accountId: r.accountId,
      fundId: r.fundId,
      amountCents: parseDollarsToCents(r.amount) ?? 0,
    })),
    funds,
    accounts,
    fundCash: options.fundCash,
  });

  const setRow = (index: number, patch: Partial<SplitDraft>) => {
    setDirty(true);
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const pickVendor = (choice: VendorChoice, picked: Vendor | null) => {
    setDirty(true);
    setVendor(choice);
    // Vendor memory: the line used last time pre-fills, unless a line is already chosen.
    const remembered = vendorPrefillLine(picked, accounts);
    if (remembered && !rows[0].accountId) setRows((current) => current.map((row, i) => (i === 0 ? { ...row, accountId: remembered } : row)));
  };

  const startSplit = () => {
    setDirty(true);
    setRows((current) => [
      { ...current[0], amount: amount },
      { accountId: "", fundId: current[0].fundId || defaultFund, ministryId: "", amount: "" },
    ]);
    setSplitMode(true);
  };

  const stopSplit = () => {
    setRows((current) => [{ ...current[0], amount: "" }]);
    setSplitMode(false);
  };

  const close = () => onDone();

  const requestClose = () => {
    if (!dirty || pending) return pending ? false : undefined;
    void confirmAction({
      title: "Discard this expense?",
      description: "What you typed hasn't been saved.",
      confirmLabel: "Discard expense",
      cancelLabel: "Keep editing",
      destructive: true,
    }).then((ok) => ok && close());
    return false;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!date) return setError("Pick the date it was paid.");
    const checked = validateSplits(totalCents, effectiveRows);
    if (!checked.ok) return setError(checked.error);
    if (!paidFrom) return setError("Choose which account paid for this.");

    setPending(true);
    const result = await recordExpense({
      date,
      vendorId: vendor.vendorId,
      newVendorName: vendor.vendorId ? null : vendor.name.trim() || null,
      description,
      paymentMethod: method,
      checkNumber: method === "check" ? checkNumber : "",
      paidFromAccountId: paidFrom,
      notes,
      billId: prefill.billId ?? null,
      billDueDate: prefill.billId ? (prefill.billDueDate ?? null) : null,
      splits: checked.splits.map((s, i) => ({ ...s, memo: i === 0 && prefill.memo ? prefill.memo : undefined })),
    });
    if (!result.ok) {
      setPending(false);
      setError(result.error);
      return;
    }
    if (file) {
      const uploadError = await uploadReceipt("expense", result.expenseId, file);
      if (uploadError) {
        toast.error(`${result.message} The receipt didn't upload: ${uploadError} Open the expense to add it.`);
      } else {
        toast.success(`${result.message} Receipt attached.`);
      }
    } else {
      toast.success(result.message);
    }
    setPending(false);
    close();
    router.refresh();
  };

  const title = prefill.title ?? "Add expense";
  const showMinistry = activeMinistries.length > 0;

  return (
    <DialogContent
      className="sm:max-w-2xl"
      aria-labelledby={fid("title")}
      onRequestClose={requestClose}
    >
      <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col" noValidate>
        <DialogHeader className="pr-16">
          <DialogTitle id={fid("title")}>{title}</DialogTitle>
          <DialogDescription>
            {prefill.billId && prefill.billDueDate
              ? `Due ${formatDay(prefill.billDueDate)}. Check the amount: it can change from month to month.`
              : "Record money the church paid out. It's saved to the books right away."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-auto space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Date paid" htmlFor={fid("date")}>
              <DatePicker id={fid("date")} value={date} onChange={touch(setDate)} max={options.today} required />
            </Field>
            <Field label="Amount" htmlFor={fid("amount")}>
              <MoneyInput
                id={fid("amount")}
                value={amount}
                autoFocus={Boolean(prefill.amountIsEstimate)}
                onChange={(e) => touch(setAmount)(e.target.value)}
                required
              />
            </Field>
          </div>

          <Field label="Vendor" htmlFor={fid("vendor")} help="Optional. Who the church paid.">
            <VendorPicker id={fid("vendor")} vendors={options.vendors} value={vendor} onChange={pickVendor} />
          </Field>

          {!splitMode ? (
            <div className="space-y-4">
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Line" htmlFor={fid("line")}>
                  <AccountSelect
                    id={fid("line")}
                    accounts={accounts}
                    types={["expense"]}
                    value={rows[0].accountId}
                    onChange={(accountId) => setRow(0, { accountId })}
                    required
                  />
                </Field>
                <Field label="Fund" htmlFor={fid("fund")}>
                  <FundSelect
                    id={fid("fund")}
                    funds={funds}
                    value={rows[0].fundId}
                    onChange={(fundId) => setRow(0, { fundId })}
                  />
                </Field>
              </div>
              <Button type="button" variant="outline" onClick={startSplit} className="w-full sm:w-fit">
                <SplitSquareHorizontal aria-hidden />
                Split across lines or funds
              </Button>
            </div>
          ) : (
            <fieldset className="space-y-3 rounded-2xl border border-border p-4">
              <legend className="px-1 text-[15px] font-semibold text-foreground">Split across lines or funds</legend>
              {rows.map((row, index) => (
                <div key={index} className="space-y-3 rounded-xl bg-muted/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-muted-foreground">Part {index + 1}</span>
                    {rows.length > 2 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDirty(true);
                          setRows((current) => current.filter((_, i) => i !== index));
                        }}
                      >
                        <Trash2 aria-hidden />
                        Remove part {index + 1}
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
                    <Field label="Line" htmlFor={fid(`line-${index}`)}>
                      <AccountSelect
                        id={fid(`line-${index}`)}
                        accounts={accounts}
                        types={["expense"]}
                        value={row.accountId}
                        onChange={(accountId) => setRow(index, { accountId })}
                      />
                    </Field>
                    <Field label="Fund" htmlFor={fid(`fund-${index}`)}>
                      <FundSelect
                        id={fid(`fund-${index}`)}
                        funds={funds}
                        value={row.fundId}
                        onChange={(fundId) => setRow(index, { fundId })}
                      />
                    </Field>
                    <Field label="Amount" htmlFor={fid(`amount-${index}`)}>
                      <MoneyInput
                        id={fid(`amount-${index}`)}
                        value={row.amount}
                        onChange={(e) => setRow(index, { amount: e.target.value })}
                      />
                    </Field>
                  </div>
                  {showMinistry && (
                    <Field label="Ministry (optional)" htmlFor={fid(`ministry-${index}`)}>
                      <Select
                        id={fid(`ministry-${index}`)}
                        value={row.ministryId}
                        onChange={(e) => setRow(index, { ministryId: e.target.value })}
                      >
                        <option value="">No ministry</option>
                        {activeMinistries.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                </div>
              ))}
              <p
                aria-live="polite"
                className={cn(
                  "text-[15px] font-semibold tabular-nums",
                  remaining === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-800 dark:text-amber-200",
                )}
              >
                {totalCents ? remainingLabel(remaining) : "Enter the total amount above first."}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={rows.length >= 50}
                  onClick={() => {
                    setDirty(true);
                    setRows((current) => [
                      ...current,
                      {
                        accountId: "",
                        fundId: defaultFund,
                        ministryId: "",
                        amount: remaining > 0 ? centsToInputValue(remaining) : "",
                      },
                    ]);
                  }}
                >
                  <Plus aria-hidden />
                  Add another part
                </Button>
                <Button type="button" variant="ghost" onClick={stopSplit}>
                  Don&apos;t split
                </Button>
              </div>
            </fieldset>
          )}

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Paid with" htmlFor={fid("method")}>
              <Select id={fid("method")} value={method} onChange={(e) => touch(setMethod)(e.target.value as PaymentMethod)}>
                {METHODS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            {method === "check" && (
              <Field label="Check number (optional)" htmlFor={fid("check")}>
                <Input
                  id={fid("check")}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={20}
                  value={checkNumber}
                  onChange={(e) => touch(setCheckNumber)(e.target.value)}
                />
              </Field>
            )}
          </div>

          <Field label="What it was for (optional)" htmlFor={fid("description")}>
            <Input
              id={fid("description")}
              maxLength={200}
              placeholder="e.g. Paper goods for the fellowship meal"
              value={description}
              onChange={(e) => touch(setDescription)(e.target.value)}
            />
          </Field>

          <Field label="Receipt (optional)" htmlFor={fid("receipt")}>
            <ReceiptInput id={fid("receipt")} file={file} onChange={touch(setFile)} disabled={pending} />
          </Field>

          <AdvancedSection
            title="More options"
            description={showMinistry ? "Ministry, which account paid, notes" : "Which account paid, notes"}
          >
            {showMinistry && !splitMode && (
              <Field label="Ministry" htmlFor={fid("ministry")} help="Optional. For ministry reports.">
                <Select id={fid("ministry")} value={rows[0].ministryId} onChange={(e) => setRow(0, { ministryId: e.target.value })}>
                  <option value="">No ministry</option>
                  {activeMinistries.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Paid from" htmlFor={fid("paid-from")} help="The bank account or card the money came from.">
              <Select id={fid("paid-from")} value={paidFrom} onChange={(e) => touch(setPaidFrom)(e.target.value)}>
                {options.paidFrom.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes" htmlFor={fid("notes")}>
              <Textarea id={fid("notes")} maxLength={2000} value={notes} onChange={(e) => touch(setNotes)(e.target.value)} />
            </Field>
          </AdvancedSection>

          {warnings.length > 0 && (
            <WarningNotice>
              <p className="font-semibold">Before you save</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </WarningNotice>
          )}
          <FormError message={error} />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => (requestClose() === false ? undefined : close())} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {prefill.billId ? "Save payment" : "Save expense"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
