"use client";

import { useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/**
 * Fetched rather than linked, so a failure shows a plain sentence instead of
 * a page of raw text, and the file keeps the name the server gave it.
 */
export function FileDownloadButton({
  href,
  label,
  kind,
  what,
}: {
  href: string;
  label: string;
  kind: "pdf" | "csv";
  /** For messages: "Income & Expense report". */
  what: string;
}) {
  const [busy, setBusy] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    const fallback = `We couldn't make the ${what} ${kind === "pdf" ? "PDF" : "spreadsheet"}. Please try again.`;
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        toast.error(typeof body?.error === "string" && body.error.startsWith("We couldn't") ? body.error : fallback);
        return;
      }
      const blob = await res.blob();
      const filename =
        /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `report.${kind}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(
        kind === "pdf"
          ? `Downloaded ${filename}.`
          : `Downloaded ${filename}. Open it in Excel, Numbers or Google Sheets.`,
      );
    } catch {
      toast.error(fallback);
    } finally {
      setBusy(false);
    }
  }

  const Icon = busy ? Loader2 : kind === "pdf" ? FileText : Download;
  return (
    <Button type="button" variant="outline" onClick={download} disabled={busy} aria-busy={busy}>
      <Icon className={busy ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
      {label}
    </Button>
  );
}

export function ReportDownloads({ query, report, what }: { query: string; report: string; what: string }) {
  const base = `/api/finance/reports/${report}?${query}`;
  return (
    <div className="flex flex-wrap gap-2">
      <FileDownloadButton href={`${base}&format=pdf`} label="Download PDF" kind="pdf" what={what} />
      <FileDownloadButton href={`${base}&format=csv`} label="Download spreadsheet (CSV)" kind="csv" what={what} />
    </div>
  );
}
