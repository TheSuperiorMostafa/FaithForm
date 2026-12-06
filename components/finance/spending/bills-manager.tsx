"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarClock, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { saveBill, setBillActive } from "@/app/dashboard/finance/spending/actions";
import { AccountSelect, Amount, Field, FundSelect, MoneyInput } from "@/components/finance/fields";
import { BackToSpending, FormError, SubsectionHeader, lineName, type SpendingOptions } from "@/components/finance/spending/shared";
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
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { List } from "@/components/ui/list-row";
import { SectionHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { undoToast } from "@/lib/ui/undo-toast";
import { formatDay } from "@/lib/finance/dates";
import { vendorPrefillLine } from "@/lib/finance/expense-input";
import { centsToInputValue, parseDollarsToCents } from "@/lib/finance/money";
import {
  BILL_FREQUENCY_LABELS,
  PAYMENT_METHOD_LABELS,
  type Bill,
  type BillFrequency,
  type PaymentMethod,
  type Vendor,
} from "@/lib/finance/types";
import { cn } from "@/lib/utils";

export type LastSettled = Record<string, { dueDate: string; amountCents: number | null; status: "paid" | "skipped" }>;

export function BillsManager({
  title,
  description,
  bills,
  lastSettled,
  options,
  canWrite,
  defaultReminderDays,
  startAdding,
  children,
}: {
  title: string;
  description: string;
  bills: Bill[];
  lastSettled: LastSettled;
  options: SpendingOptions | null;
  canWrite: boolean;
  defaultReminderDays: number;
  startAdding: boolean;
  /** Rendered between the header and the list (the read-only note). */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [editing, setEditing] = React.useState<{ bill: Bill | null; key: number } | null>(
    canWrite && options && startAdding ? { bill: null, key: 0 } : null,
  );
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    // "Add a bill" from the Spending page opens the dialog once; drop ?add=1 so a refresh doesn't reopen it.
    if (startAdding) router.replace(pathname, { scroll: false });
  }, [startAdding, router, pathname]);

  const active = bills.filter((b) => b.isActive);
  const stopped = bills.filter((b) => !b.isActive);
  const openEditor = (bill: Bill | null) => setEditing((e) => ({ bill, key: (e?.key ?? 0) + 1 }));

  const setActive = async (bill: Bill, activeNow: boolean) => {
    setBusy(bill.id);
    const result = await setBillActive({ billId: bill.id, active: activeNow });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    router.refresh();
    if (!activeNow) {
      undoToast(
        `Stopped ${bill.name}. It won't show in Bills coming up or send reminders.`,
        async () => {
          const undo = await setBillActive({ billId: bill.id, active: true });
          router.refresh();
          return undo.ok ? null : undo.error;
        },
        { undoneMessage: `${bill.name} is back on.` },
      );
    } else {
      toast.success(`${bill.name} is back on.`);
    }
  };

  const row = (bill: Bill) => {
    const settled = lastSettled[bill.id];
    const details = [
      BILL_FREQUENCY_LABELS[bill.frequency],
      bill.isActive ? (bill.nextDueDate ? `Next due ${formatDay(bill.nextDueDate)}` : "No more due dates") : null,
      bill.vendorName,
      options ? lineName(options.accounts, bill.accountId) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      <li key={bill.id} className="flex flex-col gap-3 rounded-2xl px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4">
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-base font-semibold text-foreground", !bill.isActive && "text-muted-foreground")}>{bill.name}</p>
          <p className="text-[15px] text-muted-foreground">{details}</p>
          {settled && (
            <p className="text-sm text-muted-foreground">
              {settled.status === "paid"
                ? `Last paid for ${formatDay(settled.dueDate)}`
                : `Skipped ${formatDay(settled.dueDate)}`}
            </p>
          )}
          {(bill.autopay || !bill.isActive) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {!bill.isActive && <StatusBadge tone="neutral">Stopped</StatusBadge>}
              {bill.autopay && <StatusBadge tone="done">Paid automatically</StatusBadge>}
            </div>
          )}
        </div>
        <p className="text-base font-semibold text-foreground sm:text-right">
          {bill.isVariable && <span className="font-normal text-muted-foreground">about </span>}
          <Amount cents={bill.amountCents} />
        </p>
        {canWrite && options && (
          <div className="flex flex-wrap gap-2 sm:flex-nowrap">
            <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => openEditor(bill)} disabled={busy === bill.id}>
              <Pencil aria-hidden />
              Edit
            </Button>
            <Button
              variant="ghost"
              className="flex-1 sm:flex-none"
              onClick={() => setActive(bill, !bill.isActive)}
              disabled={busy === bill.id}
            >
              {busy === bill.id && <Loader2 className="animate-spin" aria-hidden />}
              {bill.isActive ? "Stop this bill" : "Start again"}
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        <BackToSpending />
        <SectionHeader
          title={title}
          description={description}
          action={
            canWrite && options ? (
              <Button size="lg" onClick={() => openEditor(null)}>
                <Plus aria-hidden />
                Add a bill
              </Button>
            ) : undefined
          }
        />
      </div>
      {children}
      {active.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={stopped.length ? "No bills are on right now" : "No bills yet"}
          description="Add the church's regular bills, like electric, water, insurance or the mortgage. FaithForm shows what's coming due and reminds you before each one."
          action={
            canWrite && options ? (
              <Button onClick={() => openEditor(null)}>
                <Plus aria-hidden />
                Add a bill
              </Button>
            ) : undefined
          }
        />
      ) : (
        <List label="Bills">{active.map(row)}</List>
      )}
      {stopped.length > 0 && (
        <section aria-labelledby="stopped-bills" className="flex flex-col gap-4">
          <SubsectionHeader
            id="stopped-bills"
            title="Stopped bills"
            description="Their paid history stays on record. Start one again any time."
          />
          <List label="Stopped bills">{stopped.map(row)}</List>
        </section>
      )}

      {canWrite && options && (
        <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
          {editing && (
            <BillForm
              key={editing.key}
              bill={editing.bill}
              options={options}
              defaultReminderDays={defaultReminderDays}
              onDone={() => setEditing(null)}
            />
          )}
        </Dialog>
      )}
    </>
  );
}

const FREQUENCIES = Object.entries(BILL_FREQUENCY_LABELS) as [BillFrequency, string][];
const METHODS = Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][];

function BillForm({
  bill,
  options,
  defaultReminderDays,
  onDone,
}: {
  bill: Bill | null;
  options: SpendingOptions;
  defaultReminderDays: number;
  onDone: () => void;
}) {
  const router = useRouter();
  const formId = React.useId();
  const fid = (name: string) => `${formId}-${name}`;
  const activeMinistries = options.ministries.filter((m) => m.isActive || m.id === bill?.ministryId);

  const [name, setName] = React.useState(bill?.name ?? "");
  const [vendor, setVendor] = React.useState<VendorChoice>({ vendorId: bill?.vendorId ?? null, name: bill?.vendorName ?? "" });
  const [accountId, setAccountId] = React.useState(bill?.accountId ?? "");
  const [fundId, setFundId] = React.useState(bill?.fundId ?? options.generalFundId ?? options.funds.find((f) => f.isActive)?.id ?? "");
  const [ministryId, setMinistryId] = React.useState(bill?.ministryId ?? "");
  const [amount, setAmount] = React.useState(centsToInputValue(bill?.amountCents));
  const [isVariable, setIsVariable] = React.useState(bill?.isVariable ?? false);
  const [frequency, setFrequency] = React.useState<BillFrequency>(bill?.frequency ?? "monthly");
  const [firstDue, setFirstDue] = React.useState(bill?.firstDueDate ?? "");
  const [endDate, setEndDate] = React.useState(bill?.endDate ?? "");
  const [method, setMethod] = React.useState<PaymentMethod>(bill?.paymentMethod ?? "check");
  const [autopay, setAutopay] = React.useState(bill?.autopay ?? false);
  const [reminder, setReminder] = React.useState(bill?.reminderDays === null || bill?.reminderDays === undefined ? "" : String(bill.reminderDays));
  const [notes, setNotes] = React.useState(bill?.notes ?? "");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  const touch = <T,>(setter: (value: T) => void) => (value: T) => {
    setDirty(true);
    setter(value);
  };

  const pickVendor = (choice: VendorChoice, picked: Vendor | null) => {
    setDirty(true);
    setVendor(choice);
    const remembered = vendorPrefillLine(picked, options.accounts);
    if (remembered && !accountId) setAccountId(remembered);
  };

  const requestClose = () => {
    if (pending) return false;
    if (!dirty) return;
    void confirmAction({
      title: bill ? "Discard your changes?" : "Discard this bill?",
      description: "What you typed hasn't been saved.",
      confirmLabel: bill ? "Discard changes" : "Discard bill",
      cancelLabel: "Keep editing",
      destructive: true,
    }).then((ok) => ok && onDone());
    return false;
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Give the bill a name, like Electric or Insurance.");
    const cents = parseDollarsToCents(amount);
    if (!cents) return setError(isVariable ? "Enter about how much it usually is." : "Enter the amount, more than $0.");
    if (!accountId) return setError("Choose a line for this bill.");
    if (!fundId) return setError("Choose a fund.");
    if (!firstDue) return setError("Pick the first due date.");
    if (endDate && endDate < firstDue) return setError("The last due date can't be before the first one.");
    const reminderDays = reminder.trim() === "" ? null : Number(reminder);
    if (reminderDays !== null && (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 30)) {
      return setError("Reminders can be 0 to 30 days before. Leave it blank to use your church's setting.");
    }

    setPending(true);
    const result = await saveBill({
      id: bill?.id ?? null,
      name,
      vendorId: vendor.vendorId,
      newVendorName: vendor.vendorId ? null : vendor.name.trim() || null,
      accountId,
      fundId,
      ministryId: ministryId || null,
      amountCents: cents,
      isVariable,
      frequency,
      firstDueDate: firstDue,
      endDate: frequency === "once" ? null : endDate || null,
      paymentMethod: method,
      autopay,
      reminderDays,
      notes,
    });
    setPending(false);
    if (!result.ok) return setError(result.error);
    toast.success(result.message);
    onDone();
    router.refresh();
  };

  return (
    <DialogContent className="sm:max-w-2xl" aria-labelledby={fid("title")} onRequestClose={requestClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-auto flex-col">
        <DialogHeader className="pr-16">
          <DialogTitle id={fid("title")}>{bill ? `Edit ${bill.name}` : "Add a bill"}</DialogTitle>
          <DialogDescription>
            {bill
              ? "Changing the schedule keeps every payment already made."
              : "A bill the church pays regularly. Nothing goes in the books until you mark it paid."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-auto space-y-5 overflow-y-auto px-6 py-5">
          <Field label="Name" htmlFor={fid("name")}>
            <Input
              id={fid("name")}
              maxLength={120}
              placeholder="e.g. Electric, Property insurance, Mortgage"
              value={name}
              onChange={(e) => touch(setName)(e.target.value)}
              required
            />
          </Field>
          <Field label="Vendor" htmlFor={fid("vendor")} help="Optional. Who the church pays.">
            <VendorPicker id={fid("vendor")} vendors={options.vendors} value={vendor} onChange={pickVendor} />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Line" htmlFor={fid("line")}>
              <AccountSelect
                id={fid("line")}
                accounts={options.accounts}
                types={["expense"]}
                value={accountId}
                includeInactiveId={bill?.accountId}
                onChange={touch(setAccountId)}
              />
            </Field>
            <Field label="Fund" htmlFor={fid("fund")}>
              <FundSelect id={fid("fund")} funds={options.funds} value={fundId} includeInactiveId={bill?.fundId} onChange={touch(setFundId)} />
            </Field>
          </div>
          <div className="space-y-3">
            <Field label={isVariable ? "About how much" : "Amount"} htmlFor={fid("amount")}>
              <MoneyInput id={fid("amount")} value={amount} onChange={(e) => touch(setAmount)(e.target.value)} />
            </Field>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="checkbox"
                className="size-5 accent-primary"
                checked={isVariable}
                onChange={(e) => touch(setIsVariable)(e.target.checked)}
              />
              Amount changes each time (like electric or water)
            </label>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="How often" htmlFor={fid("frequency")}>
              <Select id={fid("frequency")} value={frequency} onChange={(e) => touch(setFrequency)(e.target.value as BillFrequency)}>
                {FREQUENCIES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={frequency === "once" ? "Due date" : "First due date"}
              htmlFor={fid("first-due")}
              help={frequency === "once" ? undefined : "Later due dates follow from this one."}
            >
              <DatePicker id={fid("first-due")} value={firstDue} onChange={touch(setFirstDue)} required />
            </Field>
          </div>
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
            <div className="flex flex-col justify-end">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={autopay}
                  onChange={(e) => touch(setAutopay)(e.target.checked)}
                />
                Paid automatically (no reminder)
              </label>
            </div>
          </div>

          <AdvancedSection title="More options" description="Last due date, reminders, ministry, notes">
            {frequency !== "once" && (
              <Field label="Last due date (optional)" htmlFor={fid("end")} help="For a loan or contract that ends.">
                <DatePicker id={fid("end")} value={endDate} onChange={touch(setEndDate)} min={firstDue || undefined} clearable />
              </Field>
            )}
            <Field
              label="Remind me this many days before"
              htmlFor={fid("reminder")}
              help={`Leave blank to use your church's setting (${defaultReminderDays} ${defaultReminderDays === 1 ? "day" : "days"}).`}
            >
              <Input
                id={fid("reminder")}
                inputMode="numeric"
                className="sm:w-40"
                placeholder={String(defaultReminderDays)}
                value={reminder}
                onChange={(e) => touch(setReminder)(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
              />
            </Field>
            {activeMinistries.length > 0 && (
              <Field label="Ministry (optional)" htmlFor={fid("ministry")}>
                <Select id={fid("ministry")} value={ministryId} onChange={(e) => touch(setMinistryId)(e.target.value)}>
                  <option value="">No ministry</option>
                  {activeMinistries.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Notes" htmlFor={fid("notes")}>
              <Textarea
                id={fid("notes")}
                maxLength={2000}
                placeholder="Account number hint, who to call, anything that helps"
                value={notes}
                onChange={(e) => touch(setNotes)(e.target.value)}
              />
            </Field>
          </AdvancedSection>
          <FormError message={error} />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={() => (requestClose() === false ? undefined : onDone())}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {bill ? "Save changes" : "Add bill"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
