"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Landmark, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { recordBankDeposit, syncGivingNow, transferBetweenFunds } from "@/app/dashboard/finance/actions";
import { Field, FundSelect, MoneyInput, type FundOption } from "@/components/finance/fields";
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
import { formatCents, parseDollarsToCents } from "@/lib/finance/money";

function DialogBody({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-0 flex-auto flex-col gap-5 overflow-y-auto px-6 py-5">{children}</div>;
}

/** Cash and checks from Giving wait in Undeposited Funds until this. */
export function DepositButton({ undepositedCents, today }: { undepositedCents: number; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await recordBankDeposit({ date });
      if (!result.ok) return setError(result.error);
      toast.success(`Recorded a ${formatCents(result.cents)} deposit to checking.`);
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Landmark className="size-4" aria-hidden />
        Record deposit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col">
            <DialogHeader className="shrink-0">
              <DialogTitle>Record a bank deposit</DialogTitle>
              <DialogDescription>
                {formatCents(undepositedCents)} in cash and checks from Giving hasn&apos;t been deposited yet. This moves
                it to checking, each fund keeping its share.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Field label="Deposit date" htmlFor="deposit-date" error={error}>
                <Input id="deposit-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </DialogBody>
            <DialogFooter className="shrink-0">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Recording…" : `Record ${formatCents(undepositedCents)} deposit`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A first-class interfund transfer (spec §7). */
export function TransferButton({ funds, today }: { funds: FundOption[]; today: string }) {
  const router = useRouter();
  const active = funds.filter((f) => f.isActive);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(active[0]?.id ?? "");
  const [to, setTo] = useState(active[1]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (active.length < 2) return null;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const cents = parseDollarsToCents(amount);
    if (!cents) return setError("Enter an amount like 500.00.");
    startTransition(async () => {
      const result = await transferBetweenFunds({ fromFundId: from, toFundId: to, amountCents: cents, date, note });
      if (!result.ok) return setError(result.error);
      const names = (id: string) => funds.find((f) => f.id === id)?.name ?? "the fund";
      toast.success(`Moved ${formatCents(cents)} from ${names(from)} to ${names(to)}.`);
      setOpen(false);
      setAmount("");
      setNote("");
      router.refresh();
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <ArrowLeftRight className="size-4" aria-hidden />
        Move money
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={submit} className="flex min-h-0 flex-auto flex-col">
            <DialogHeader className="shrink-0">
              <DialogTitle>Move money between funds</DialogTitle>
              <DialogDescription>
                For when the board moves money, like setting aside part of General for the building. The bank balance
                doesn&apos;t change; what each fund holds does.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="From" htmlFor="transfer-from">
                  <FundSelect id="transfer-from" funds={funds} value={from} onChange={setFrom} />
                </Field>
                <Field label="To" htmlFor="transfer-to">
                  <FundSelect id="transfer-to" funds={funds} value={to} onChange={setTo} />
                </Field>
                <Field label="Amount" htmlFor="transfer-amount">
                  <MoneyInput id="transfer-amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
                <Field label="Date" htmlFor="transfer-date">
                  <Input id="transfer-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
              </div>
              <Field label="Note (optional)" htmlFor="transfer-note" help="For example: Board vote, Nov 17." error={error}>
                <Input id="transfer-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </DialogBody>
            <DialogFooter className="shrink-0">
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || from === to}>
                {pending ? "Moving…" : "Move money"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SyncGivingButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await syncGivingNow();
          if (!result.ok) return void toast.error(result.error);
          toast.success(result.posted ? `Brought in ${result.posted} new entries from Giving.` : "Giving is up to date.");
          router.refresh();
        })
      }
    >
      <RefreshCw className={pending ? "size-4 animate-spin motion-reduce:animate-none" : "size-4"} aria-hidden />
      {pending ? "Checking Giving…" : "Bring in new gifts"}
    </Button>
  );
}
