"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, ExternalLink, FileText, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";

import { voidExpense } from "@/app/dashboard/finance/spending/actions";
import { useExpenseDialog, type ExpensePrefill } from "@/components/finance/spending/expense-dialog";
import { ReceiptInput, uploadReceipt } from "@/components/finance/spending/receipt-input";
import { FormError } from "@/components/finance/spending/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Void, or void and record again. Posted expenses are never edited: the
 * original stays on record, marked void, and a reversing entry is added today.
 */
export function ExpenseVoidActions({ expenseId, label, recordAgain }: { expenseId: string; label: string; recordAgain: ExpensePrefill }) {
  const router = useRouter();
  const { open: openExpense } = useExpenseDialog();
  const [mode, setMode] = React.useState<"void" | "again" | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const reasonId = React.useId();

  const start = (next: "void" | "again") => {
    setReason(next === "again" ? "Recorded again with corrections" : "");
    setError(null);
    setMode(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) return setError("Say why you're voiding it. The reason stays in the history.");
    setPending(true);
    setError(null);
    const result = await voidExpense({ expenseId, reason });
    setPending(false);
    if (!result.ok) return setError(result.error);
    const again = mode === "again";
    setMode(null);
    toast.success(`Voided ${label}. The original stays on record, and a reversing entry was added today.`);
    router.refresh();
    if (again) openExpense(recordAgain);
  };

  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={() => start("again")}>
          <RotateCcw aria-hidden />
          Void and record again
        </Button>
        <Button variant="destructive" onClick={() => start("void")}>
          Void
        </Button>
      </div>
      <Dialog open={mode !== null} onOpenChange={(open) => !open && !pending && setMode(null)}>
        <DialogContent role="alertdialog" aria-labelledby={`${reasonId}-title`} onRequestClose={() => (pending ? false : undefined)}>
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-auto flex-col">
            <DialogHeader className="pr-16">
              <DialogTitle id={`${reasonId}-title`}>{mode === "again" ? `Void ${label} and record it again?` : `Void ${label}?`}</DialogTitle>
              <DialogDescription className="text-base">
                Posted expenses can&apos;t be changed or deleted. Voiding keeps the original on record, marked void, and adds a
                reversing entry dated today, so earlier months stay exactly as they were.
                {mode === "again" ? " Then you can record it again with the right details." : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-auto space-y-3 overflow-y-auto px-6 py-5">
              <label htmlFor={reasonId} className="text-[15px] font-semibold text-foreground">
                Why are you voiding it?
              </label>
              <Textarea
                id={reasonId}
                maxLength={300}
                className="min-h-[80px]"
                placeholder="e.g. Entered twice, wrong amount"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={`${reasonId}-help`}
              />
              <p id={`${reasonId}-help`} className="text-sm text-muted-foreground">
                The reason stays in the history for your board and auditors.
              </p>
              <FormError message={error} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setMode(null)}>
                Go back
              </Button>
              <Button
                type="submit"
                disabled={pending}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90 hover:text-destructive-foreground"
              >
                {pending && <Loader2 className="animate-spin" aria-hidden />}
                {mode === "again" ? "Void and record again" : "Void expense"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export type ReceiptFile = { id: string; fileName: string | null; mime: string };

const PREVIEWABLE = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Receipts on an expense: preview, open, download, and (for the treasurer) add one. */
export function ExpenseReceipts({ expenseId, files, canWrite }: { expenseId: string; files: ReceiptFile[]; canWrite: boolean }) {
  const router = useRouter();
  const [file, setFile] = React.useState<File | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const inputId = React.useId();

  const upload = async () => {
    if (!file) return;
    setPending(true);
    setError(null);
    const problem = await uploadReceipt("expense", expenseId, file);
    setPending(false);
    if (problem) return setError(problem);
    setFile(null);
    toast.success("Receipt added.");
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      {files.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-center text-[15px] text-muted-foreground">
          No receipt yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {files.map((f) => {
            const href = `/api/finance/receipts/${f.id}`;
            return (
              <li key={f.id} className="flex flex-col gap-3 rounded-2xl border border-border p-3">
                {PREVIEWABLE.has(f.mime) ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed link, not optimisable */}
                    <img src={href} alt={`Receipt${f.fileName ? `: ${f.fileName}` : ""}`} className="max-h-72 w-full object-contain" />
                  </a>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl bg-muted/50 px-3 py-3">
                    <FileText className="size-6 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-[15px]">{f.fileName ?? "Receipt"}</span>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <a href={href} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "flex-1")}>
                    <ExternalLink aria-hidden />
                    Open
                  </a>
                  <a href={`${href}?download=1`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                    <Download aria-hidden />
                    Download
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canWrite && (
        <div className="flex flex-col gap-3">
          <ReceiptInput id={inputId} file={file} onChange={setFile} disabled={pending} />
          {file && (
            <Button onClick={upload} disabled={pending} className="sm:w-fit">
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
              {files.length ? "Add this receipt" : "Save receipt"}
            </Button>
          )}
          <FormError message={error} />
        </div>
      )}
    </div>
  );
}
