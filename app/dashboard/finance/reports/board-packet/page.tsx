import Link from "next/link";
import { Presentation } from "lucide-react";

import { BoardPacketWorkspace, type WorkspacePacket } from "@/components/finance/reports/board-packet-workspace";
import { PacketFiguresView } from "@/components/finance/reports/packet-figures";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { isChurchFeatureEmailEnabled } from "@/lib/features/access";
import {
  cleanRecipients,
  isMonthEnd,
  listPackets,
  loadPacket,
  packetNarrative,
  previousMonthEnd,
} from "@/lib/finance/board-packet";
import { addMonths, endOfMonth, formatDay, formatMonth, todayIn, type Ymd } from "@/lib/finance/dates";
import { getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

const STATUS_WORDS = { draft: "Draft", approved: "Approved", sent: "Sent" } as const;

function dayIn(iso: string | null, timeZone: string): string | null {
  if (!iso) return null;
  try {
    return formatDay(todayIn(timeZone, new Date(iso)));
  } catch {
    return null;
  }
}

export default async function BoardPacketPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return null;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) {
    return (
      <EmptyState
        icon={Presentation}
        title="The board packet starts once Finance is set up"
        description="Set up your funds and opening balances first. Then the packet builds itself each month."
        action={
          <Link href="/dashboard/finance" className={buttonVariants({ size: "lg" })}>
            Set up Finance
          </Link>
        }
      />
    );
  }

  const today = todayIn(context.timeZone);
  const latest = previousMonthEnd(today);
  const raw = (await searchParams).period;
  const requested = Array.isArray(raw) ? raw[0] : raw;
  const period: Ymd = isMonthEnd(requested) && requested < today ? requested : latest;

  const [packet, packets, emailOn] = await Promise.all([
    loadPacket(books.admin, context.churchId, period),
    listPackets(books.admin, context.churchId),
    isChurchFeatureEmailEnabled(context.churchId, "finance"),
  ]);

  const settings = books.settings;
  const canWrite = context.canWrite;
  const canSeeDrafts = canWrite || (context.role === "pastor" && Boolean(settings.boardPacket.pastorReview));
  const visible = packet && packet.figures && (packet.status !== "draft" || canSeeDrafts) ? packet : null;

  // Month choices: the last two years of month ends, plus any older packet.
  const statusByMonth = new Map(
    packets
      .filter((p) => p.status !== "draft" || canSeeDrafts)
      .map((p) => [p.periodEnd, STATUS_WORDS[p.status]] as const),
  );
  const ends = new Set<Ymd>();
  for (let i = 0; i < 24; i++) {
    const end = endOfMonth(addMonths(latest, -i));
    if (settings.booksStartDate && end < settings.booksStartDate && i > 0) break;
    ends.add(end);
  }
  for (const p of packets) if (statusByMonth.has(p.periodEnd)) ends.add(p.periodEnd);
  ends.add(period);
  const months = [...ends]
    .sort((a, b) => b.localeCompare(a))
    .map((end) => ({
      value: end,
      label: `${formatMonth(end)}${statusByMonth.has(end) ? ` · ${statusByMonth.get(end)}` : ""}`,
    }));

  const workspacePacket: WorkspacePacket | null = visible
    ? {
        id: visible.id,
        status: visible.status,
        narrative: packetNarrative(visible),
        narrativeNote: visible.figures?.meta?.narrativeNote ?? null,
        builtOn: dayIn(visible.figures?.meta?.generatedAt ?? null, context.timeZone),
        approvedOn: dayIn(visible.approvedAt, context.timeZone),
        sentOn: dayIn(visible.sentAt, context.timeZone),
        sentTo: canWrite ? visible.recipients : [],
      }
    : null;

  return (
    <BoardPacketWorkspace
      key={period}
      period={period}
      monthLabel={formatMonth(period)}
      months={months}
      packet={workspacePacket}
      canWrite={canWrite}
      recipients={canWrite ? cleanRecipients(settings.boardPacket.recipients) : []}
      emailOn={emailOn}
    >
      {visible?.figures && <PacketFiguresView figures={visible.figures} />}
    </BoardPacketWorkspace>
  );
}
