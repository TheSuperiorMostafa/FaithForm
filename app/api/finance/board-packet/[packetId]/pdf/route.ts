import { NextResponse } from "next/server";

import { loadPacketById, packetFileName, renderPacketPdf } from "@/lib/finance/board-packet";
import { todayIn } from "@/lib/finance/dates";
import { loadSettings, requireFinance } from "@/lib/finance/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/finance/board-packet/:packetId/pdf
 *
 * Treasurers download any packet (drafts carry a "Draft" watermark). Board
 * members and pastors download approved and sent packets; pastors also see
 * drafts when the church turned on pastor review. A sent packet is served
 * exactly as it was emailed.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ packetId: string }> }) {
  const { packetId } = await params;
  if (!UUID.test(packetId)) return NextResponse.json({ error: "We couldn't find that packet." }, { status: 404 });

  let context;
  try {
    context = await requireFinance();
  } catch {
    return NextResponse.json(
      { error: "We couldn't make this PDF: you don't have access to Finance. Ask your church admin." },
      { status: 403 },
    );
  }

  try {
    const packet = await loadPacketById(context.admin, context.churchId, packetId);
    if (!packet || !packet.figures) {
      return NextResponse.json({ error: "We couldn't find that packet." }, { status: 404 });
    }
    if (packet.status === "draft" && context.role !== "treasurer") {
      const settings = await loadSettings(context.admin, context.churchId);
      const pastorMaySee = context.role === "pastor" && Boolean(settings?.boardPacket.pastorReview);
      if (!pastorMaySee) {
        return NextResponse.json(
          { error: "We couldn't make this PDF: the packet isn't approved yet." },
          { status: 403 },
        );
      }
    }

    let bytes: Uint8Array | null = null;
    if (packet.status === "sent" && packet.pdfPath) {
      const { data } = await context.admin.storage.from("finance-files").download(packet.pdfPath);
      if (data) bytes = new Uint8Array(await data.arrayBuffer());
    }
    if (!bytes) {
      bytes = new Uint8Array(
        await renderPacketPdf(context.admin, context.churchId, packet, { today: todayIn(context.timeZone) }),
      );
    }

    return new NextResponse(bytes as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${packetFileName(packet.periodEnd, packet.status === "draft")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[finance] board packet pdf failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "We couldn't make the PDF. Please try again." }, { status: 500 });
  }
}
