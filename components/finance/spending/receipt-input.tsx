"use client";

import * as React from "react";
import { FileText, Paperclip, X } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { RECEIPT_ACCEPT, receiptProblem } from "@/lib/finance/expense-input";
import { cn } from "@/lib/utils";

/** Uploads one receipt. Resolves to an error sentence, or null when it worked. */
export async function uploadReceipt(ownerType: "expense" | "bill", ownerId: string, file: File): Promise<string | null> {
  const body = new FormData();
  body.set("owner_type", ownerType);
  body.set("owner_id", ownerId);
  body.set("file", file);
  try {
    const response = await fetch("/api/finance/receipts", { method: "POST", body });
    if (response.ok) return null;
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    return payload?.error ?? "That receipt couldn't be uploaded. Please try again.";
  } catch {
    return "That receipt couldn't be uploaded. Check your connection and try again.";
  }
}

/** Choose a receipt photo or PDF (checked here, and again on the server). */
export function ReceiptInput({
  id,
  file,
  onChange,
  disabled,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}) {
  const [problem, setProblem] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2">
      {file ? (
        <div className="flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-background px-4 py-2">
          <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[15px]">{file.name || "Receipt"}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => {
              onChange(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
          >
            <X aria-hidden />
            Remove
          </Button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className={cn(
            buttonVariants({ variant: "outline" }),
            "w-full cursor-pointer focus-within:ring-2 focus-within:ring-ring sm:w-fit",
            disabled && "pointer-events-none opacity-50",
          )}
        >
          <Paperclip aria-hidden />
          Add a photo or PDF
        </label>
      )}
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={RECEIPT_ACCEPT}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const chosen = event.target.files?.[0] ?? null;
          if (!chosen) return;
          const issue = receiptProblem(chosen);
          setProblem(issue);
          if (issue) {
            event.target.value = "";
            return;
          }
          onChange(chosen);
        }}
      />
      {problem ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {problem}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">A photo or PDF, up to 4MB. Only your Finance team can see it.</p>
      )}
    </div>
  );
}
