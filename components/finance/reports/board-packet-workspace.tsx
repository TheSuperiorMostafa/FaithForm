"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Loader2, MailX, Presentation, RotateCcw, Send, Sparkles, Undo2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  approveBoardPacket,
  generateBoardPacket,
  returnBoardPacketToDraft,
  saveBoardPacketNarrative,
  sendBoardPacket,
} from "@/app/dashboard/finance/reports/actions";
import { BOARD_PACKET_DESCRIPTION, BOARD_PACKET_TITLE } from "@/components/finance/reports/copy";
import { RecipientsDialog } from "@/components/finance/reports/recipients-dialog";
import { FileDownloadButton } from "@/components/finance/reports/report-downloads";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";

export type WorkspacePacket = {
  id: string;
  status: "draft" | "approved" | "sent";
  narrative: string;
  narrativeNote: string | null;
  builtOn: string | null;
  approvedOn: string | null;
  sentOn: string | null;
  sentTo: { name: string; email: string }[];
};

type Busy = null | "build" | "save" | "approve" | "reopen" | "send";

function Spinner() {
  return <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />;
}

export function BoardPacketWorkspace({
  period,
  monthLabel,
  months,
  packet,
  canWrite,
  recipients,
  emailOn,
  children,
}: {
  period: string;
  monthLabel: string;
  months: { value: string; label: string }[];
  /** Null when there's no packet, or the viewer may not see its draft. */
  packet: WorkspacePacket | null;
  canWrite: boolean;
  recipients: { name: string; email: string }[];
  emailOn: boolean;
  /** The figures, drawn on the server. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = React.useTransition();
  const [busy, setBusy] = React.useState<Busy>(null);
  const [text, setText] = React.useState(packet?.narrative ?? "");
  const [unmatched, setUnmatched] = React.useState<string[]>([]);
  const [note, setNote] = React.useState<string | null>(packet?.narrativeNote ?? null);
  const id = React.useId();

  React.useEffect(() => {
    setText(packet?.narrative ?? "");
    setNote(packet?.narrativeNote ?? null);
    setUnmatched([]);
  }, [packet?.id, packet?.narrative, packet?.narrativeNote]);

  const dirty = packet ? text.trim() !== packet.narrative.trim() : false;
  const editable = canWrite && packet?.status === "draft";

  function refresh() {
    startTransition(() => router.refresh());
  }

  async function build() {
    if (packet && dirty) {
      const ok = await confirmAction({
        title: `Rebuild the ${monthLabel} packet?`,
        description: "This reloads the figures from the books and writes a new summary. Your changes to the summary will be replaced.",
        confirmLabel: "Rebuild packet",
      });
      if (!ok) return;
    }
    setBusy("build");
    const result = await generateBoardPacket({ periodEnd: period });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      result.narrativeSource === "claude"
        ? `The ${monthLabel} packet is ready to review. Every number in the summary was checked against the reports.`
        : `The ${monthLabel} packet is ready to review.`,
    );
    setNote(result.note);
    refresh();
  }

  async function save() {
    if (!packet) return;
    setBusy("save");
    const result = await saveBoardPacketNarrative({ packetId: packet.id, narrative: text });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setUnmatched(result.unmatched);
    toast.success("Summary saved. It's what the board will read.");
    refresh();
  }

  async function approve() {
    if (!packet) return;
    setBusy("approve");
    const result = await approveBoardPacket({ packetId: packet.id, narrative: text });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      recipients.length
        ? `The ${monthLabel} packet is approved. Send it to the board when you're ready.`
        : `The ${monthLabel} packet is approved. Add recipients, then send it to the board.`,
    );
    refresh();
  }

  async function reopen() {
    if (!packet) return;
    setBusy("reopen");
    const result = await returnBoardPacketToDraft({ packetId: packet.id });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`The ${monthLabel} packet is back to draft. Edit it, then approve it again.`);
    refresh();
  }

  async function send() {
    if (!packet) return;
    const n = recipients.length;
    const ok = await confirmAction({
      title: `Send the ${monthLabel} packet?`,
      description: (
        <span className="flex flex-col gap-2">
          <span>Each person gets an email with the PDF attached:</span>
          <span className="font-medium text-foreground">
            {recipients.map((r) => r.name || r.email).join(", ")}
          </span>
        </span>
      ),
      confirmLabel: `Send to ${n} ${n === 1 ? "person" : "people"}`,
    });
    if (!ok) return;
    setBusy("send");
    const result = await sendBoardPacket({ packetId: packet.id });
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    if (result.failed.length) {
      toast.warning(
        `Sent to ${result.sentTo} of ${result.sentTo + result.failed.length}. We couldn't reach ${result.failed.join(", ")}. Check those addresses under Recipients.`,
      );
    } else {
      toast.success(`Sent the ${monthLabel} packet to ${result.sentTo} ${result.sentTo === 1 ? "person" : "people"}.`);
    }
    refresh();
  }

  const download = packet ? (
    <FileDownloadButton
      href={`/api/finance/board-packet/${packet.id}/pdf`}
      label={packet.status === "draft" ? "Download draft PDF" : "Download PDF"}
      kind="pdf"
      what="board packet"
    />
  ) : null;

  let primary: React.ReactNode = null;
  if (canWrite && !packet) {
    primary = (
      <Button size="lg" onClick={build} disabled={busy !== null} aria-busy={busy === "build"}>
        {busy === "build" ? <Spinner /> : <Sparkles className="size-5" aria-hidden />}
        Build the {monthLabel} packet
      </Button>
    );
  } else if (canWrite && packet?.status === "draft") {
    primary = (
      <Button size="lg" onClick={approve} disabled={busy !== null || !text.trim()} aria-busy={busy === "approve"}>
        {busy === "approve" ? <Spinner /> : <CheckCircle2 className="size-5" aria-hidden />}
        Approve packet
      </Button>
    );
  } else if (canWrite && packet && packet.status !== "draft") {
    primary = (
      <Button
        size="lg"
        onClick={send}
        disabled={busy !== null || !emailOn || recipients.length === 0}
        aria-busy={busy === "send"}
      >
        {busy === "send" ? <Spinner /> : <Send className="size-5" aria-hidden />}
        {packet.status === "sent" ? "Send again" : "Send to board"}
      </Button>
    );
  } else if (packet) {
    primary = download;
  }

  const status = packet ? (
    packet.status === "draft" ? (
      <StatusBadge tone="neutral">Draft</StatusBadge>
    ) : packet.status === "approved" ? (
      <StatusBadge tone="ready">Approved{packet.approvedOn ? ` ${packet.approvedOn}` : ""}, not sent</StatusBadge>
    ) : (
      <StatusBadge tone="done">Sent{packet.sentOn ? ` ${packet.sentOn}` : ""}</StatusBadge>
    )
  ) : (
    <StatusBadge tone="neutral">Not built yet</StatusBadge>
  );

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <Link href="/dashboard/finance/reports" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          <ArrowLeft aria-hidden />
          All reports
        </Link>
      </div>
      <SectionHeader title={BOARD_PACKET_TITLE} description={BOARD_PACKET_DESCRIPTION} action={primary} />

      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-card sm:flex-row sm:items-end sm:justify-between sm:p-6 dark:shadow-none">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-[14rem] flex-col gap-2">
            <label htmlFor={`${id}-month`} className="text-[15px] font-semibold text-foreground">
              Month
            </label>
            <Select
              id={`${id}-month`}
              value={period}
              onChange={(e) => startTransition(() => router.replace(`${pathname}?period=${e.target.value}`))}
            >
              {months.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex min-h-11 items-center">{status}</div>
        </div>
        {(canWrite || packet) && (
          <div className="flex flex-wrap gap-2">
            {canWrite && packet && download}
            {canWrite && packet?.status === "draft" && (
              <Button variant="outline" onClick={build} disabled={busy !== null} aria-busy={busy === "build"}>
                {busy === "build" ? <Spinner /> : <RotateCcw aria-hidden />}
                Rebuild from the books
              </Button>
            )}
            {canWrite && packet?.status === "approved" && (
              <Button variant="outline" onClick={reopen} disabled={busy !== null} aria-busy={busy === "reopen"}>
                {busy === "reopen" ? <Spinner /> : <Undo2 aria-hidden />}
                Back to draft
              </Button>
            )}
            {canWrite && <RecipientsDialog recipients={recipients} />}
          </div>
        )}
      </div>

      {canWrite && packet && packet.status !== "draft" && !emailOn && (
        <p role="note" className="flex items-start gap-3 rounded-2xl border border-orange-200 bg-orange-50 px-5 py-4 text-[15px] text-orange-900 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-100">
          <MailX className="mt-0.5 size-5 shrink-0" aria-hidden />
          Finance emails are turned off for your church, so FaithForm can&apos;t send the packet. Download the PDF and email
          it yourself, or ask your church admin to turn Finance emails on.
        </p>
      )}
      {canWrite && packet && packet.status !== "draft" && emailOn && recipients.length === 0 && (
        <p role="note" className="rounded-2xl border border-border bg-muted/50 px-5 py-4 text-[15px] text-foreground/80">
          No one is on the recipient list yet. Use Recipients to add your board, then send.
        </p>
      )}

      <div aria-busy={pending} className={pending ? "opacity-60 transition-opacity motion-reduce:transition-none" : undefined}>
        {!packet ? (
          canWrite ? (
            <EmptyState
              icon={Presentation}
              title={`No packet for ${monthLabel} yet`}
              description="Build it and FaithForm gathers Income & Expense against the budget, fund balances and the statement of financial position, then drafts a plain-English summary. You review it before anyone sees it."
            />
          ) : (
            <EmptyState
              icon={Presentation}
              title={`The ${monthLabel} packet isn't ready yet`}
              description="Your treasurer builds and approves it after the month ends. It shows up here once it's approved."
            />
          )
        ) : (
          <div className="flex flex-col gap-6">
            <Card className="overflow-hidden">
              <div className="flex flex-col gap-1 border-b border-border px-5 py-5 sm:px-6">
                <h3 id={`${id}-summary`} className="font-heading text-xl font-bold text-foreground">
                  Summary for the board
                </h3>
                <p className="text-[15px] text-muted-foreground">
                  {editable
                    ? "Written from the figures below. Every dollar amount and percentage was checked against them. Edit anything before you approve."
                    : packet.status === "draft"
                      ? "A draft for review. The treasurer hasn't approved it yet."
                      : `Approved by the treasurer${packet.approvedOn ? ` on ${packet.approvedOn}` : ""}.`}
                </p>
              </div>
              {note && editable && (
                <p className="border-b border-border bg-muted/50 px-5 py-3 text-[15px] text-foreground/80 sm:px-6">{note}</p>
              )}
              <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
                {editable ? (
                  <>
                    <Textarea
                      aria-labelledby={`${id}-summary`}
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        setUnmatched([]);
                      }}
                      maxLength={8000}
                      rows={12}
                      className="min-h-[280px] text-base leading-relaxed"
                    />
                    {unmatched.length > 0 && (
                      <p role="alert" className="text-[15px] font-medium text-orange-800 dark:text-orange-300">
                        These numbers aren&apos;t in the reports below: {unmatched.join(", ")}. Check them before you approve.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <Button variant="outline" onClick={save} disabled={busy !== null || !dirty} aria-busy={busy === "save"}>
                        {busy === "save" && <Spinner />}
                        Save summary
                      </Button>
                      {dirty && <span className="text-sm text-muted-foreground">Unsaved changes. Approving saves them too.</span>}
                    </div>
                  </>
                ) : (
                  <div className="flex max-w-3xl flex-col gap-4 text-base leading-relaxed text-foreground">
                    {packet.narrative
                      .split(/\n\s*\n/)
                      .filter((p) => p.trim())
                      .map((p, i) => (
                        <p key={i} className="whitespace-pre-line">
                          {p.trim()}
                        </p>
                      ))}
                  </div>
                )}
                {packet.status === "sent" && packet.sentTo.length > 0 && (
                  <p className="text-sm text-muted-foreground">
                    Last sent{packet.sentOn ? ` ${packet.sentOn}` : ""} to {packet.sentTo.map((r) => r.name || r.email).join(", ")}.
                  </p>
                )}
                {packet.builtOn && (
                  <p className="text-sm text-muted-foreground">Figures taken from the books on {packet.builtOn}.</p>
                )}
              </div>
            </Card>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
