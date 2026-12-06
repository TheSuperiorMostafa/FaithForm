"use server";

import { z } from "zod";

import { UserFacingError } from "@/lib/errors/user-error";
import { requireChurchFeatureEmailEnabled } from "@/lib/features/access";
import {
  PacketLockedError,
  checkNarrativeFigures,
  churchName,
  cleanRecipients,
  emailPacket,
  generatePacketDraft,
  isMonthEnd,
  loadPacketById,
  packetFileName,
  packetStoragePath,
  renderPacketPdf,
} from "@/lib/finance/board-packet";
import { formatMonth, todayIn } from "@/lib/finance/dates";
import { audit, financeError, loadSettings, requireTreasurer, revalidateFinance } from "@/lib/finance/server";

/**
 * Board packet actions. Each is a public POST endpoint: the caller is checked
 * first (treasurer for every write), then the service role writes scoped to
 * their church. Approve and send are enforced here, not only in the page.
 */

type Fail = { ok: false; error: string };
type Ok<T = object> = { ok: true } & T;

const Id = z.string().uuid();
const NARRATIVE_MAX = 8000;

function fail(error: unknown, fallback: string): Fail {
  if (error instanceof PacketLockedError) {
    return {
      ok: false,
      error: "This packet was already approved, so it can't be rebuilt. Return it to draft first if it hasn't been sent.",
    };
  }
  if (error instanceof z.ZodError) return { ok: false, error: fallback };
  return { ok: false, error: financeError(error, fallback) };
}

export async function generateBoardPacket(input: {
  periodEnd: string;
}): Promise<Ok<{ packetId: string; narrativeSource: "claude" | "rules"; note: string | null }> | Fail> {
  try {
    const ctx = await requireTreasurer();
    const { periodEnd } = z.object({ periodEnd: z.string() }).parse(input);
    if (!isMonthEnd(periodEnd)) throw new UserFacingError("Pick a month from the list.");
    if (periodEnd >= todayIn(ctx.timeZone)) {
      throw new UserFacingError("That month hasn't ended yet. Build its packet once the month is over.");
    }
    const { packet, narrative, created } = await generatePacketDraft(ctx.admin, {
      churchId: ctx.churchId,
      periodEnd,
      actorId: ctx.auth.userId,
    });
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: created ? "board_packet.generate" : "board_packet.regenerate",
      entityType: "board_packet",
      entityId: packet.id,
      after: { periodEnd, status: "draft", narrativeSource: narrative.source },
    });
    revalidateFinance();
    return { ok: true, packetId: packet.id, narrativeSource: narrative.source, note: narrative.note };
  } catch (error) {
    return fail(error, "We couldn't build the board packet. Nothing was changed. Try again.");
  }
}

export async function saveBoardPacketNarrative(input: {
  packetId: string;
  narrative: string;
}): Promise<Ok<{ unmatched: string[] }> | Fail> {
  try {
    const ctx = await requireTreasurer();
    const { packetId, narrative } = z
      .object({ packetId: Id, narrative: z.string().max(NARRATIVE_MAX) })
      .parse(input);
    const packet = await loadPacketById(ctx.admin, ctx.churchId, packetId);
    if (!packet) throw new UserFacingError("We couldn't find that packet. Refresh and try again.");
    if (packet.status !== "draft") {
      throw new UserFacingError("This packet was approved, so its summary is locked. Return it to draft to edit it.");
    }
    const text = narrative.replace(/\r\n/g, "\n").trim();
    const { error } = await ctx.admin
      .from("finance_board_packets")
      .update({ narrative_final: text })
      .eq("church_id", ctx.churchId)
      .eq("id", packetId)
      .eq("status", "draft");
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "board_packet.edit_summary",
      entityType: "board_packet",
      entityId: packetId,
      before: { narrative: packet.narrativeFinal ?? packet.narrativeDraft },
      after: { narrative: text },
    });
    revalidateFinance();
    const unmatched = packet.figures ? checkNarrativeFigures(text, packet.figures).unmatched : [];
    return { ok: true, unmatched };
  } catch (error) {
    return fail(error, "We couldn't save the summary. Your text is still on the page. Try again.");
  }
}

export async function approveBoardPacket(input: { packetId: string; narrative?: string }): Promise<Ok | Fail> {
  try {
    const ctx = await requireTreasurer();
    const { packetId, narrative } = z
      .object({ packetId: Id, narrative: z.string().max(NARRATIVE_MAX).optional() })
      .parse(input);
    const packet = await loadPacketById(ctx.admin, ctx.churchId, packetId);
    if (!packet) throw new UserFacingError("We couldn't find that packet. Refresh and try again.");
    if (packet.status !== "draft") throw new UserFacingError("This packet is already approved.");
    const final = (narrative ?? packet.narrativeFinal ?? packet.narrativeDraft ?? "").replace(/\r\n/g, "\n").trim();
    if (!final) throw new UserFacingError("Write a summary for the board before approving.");
    const approvedAt = new Date().toISOString();
    const { data, error } = await ctx.admin
      .from("finance_board_packets")
      .update({
        status: "approved",
        narrative_final: final,
        approved_by: ctx.auth.userId,
        approved_at: approvedAt,
      })
      .eq("church_id", ctx.churchId)
      .eq("id", packetId)
      .eq("status", "draft")
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new UserFacingError("Someone else changed this packet. Refresh and try again.");
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "board_packet.approve",
      entityType: "board_packet",
      entityId: packetId,
      before: { status: "draft" },
      after: { status: "approved", approvedAt, periodEnd: packet.periodEnd },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return fail(error, "We couldn't approve the packet. Nothing was changed. Try again.");
  }
}

/** An approved packet that hasn't gone out can go back to draft for changes. */
export async function returnBoardPacketToDraft(input: { packetId: string }): Promise<Ok | Fail> {
  try {
    const ctx = await requireTreasurer();
    const { packetId } = z.object({ packetId: Id }).parse(input);
    const { data, error } = await ctx.admin
      .from("finance_board_packets")
      .update({ status: "draft", approved_by: null, approved_at: null })
      .eq("church_id", ctx.churchId)
      .eq("id", packetId)
      .eq("status", "approved")
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new UserFacingError("Only an approved packet that hasn't been sent can go back to draft.");
    }
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "board_packet.reopen",
      entityType: "board_packet",
      entityId: packetId,
      before: { status: "approved" },
      after: { status: "draft" },
    });
    revalidateFinance();
    return { ok: true };
  } catch (error) {
    return fail(error, "We couldn't return the packet to draft. Try again.");
  }
}

export async function sendBoardPacket(input: {
  packetId: string;
}): Promise<Ok<{ sentTo: number; failed: string[] }> | Fail> {
  try {
    const ctx = await requireTreasurer();
    const { packetId } = z.object({ packetId: Id }).parse(input);
    const packet = await loadPacketById(ctx.admin, ctx.churchId, packetId);
    if (!packet) throw new UserFacingError("We couldn't find that packet. Refresh and try again.");
    // Never before approval, whatever the page shows.
    if (packet.status === "draft" || !packet.approvedAt) {
      throw new UserFacingError("Approve the packet before sending it to the board.");
    }
    const settings = await loadSettings(ctx.admin, ctx.churchId);
    const recipients = cleanRecipients(settings?.boardPacket.recipients);
    if (!recipients.length) throw new UserFacingError("Add who gets the packet first, under Recipients.");
    const emailOn = await requireChurchFeatureEmailEnabled(ctx.churchId, "finance", ctx.admin);
    if (!emailOn) {
      throw new UserFacingError(
        "Finance emails are turned off for your church, so nothing was sent. Download the PDF and email it yourself, or ask your admin to turn Finance emails on.",
      );
    }
    if (!process.env.RESEND_API_KEY?.trim()) {
      throw new UserFacingError("Email isn't available right now, so nothing was sent. Download the PDF and email it yourself.");
    }

    const today = todayIn(ctx.timeZone);
    const pdf = await renderPacketPdf(ctx.admin, ctx.churchId, packet, { today });
    const path = packetStoragePath(ctx.churchId, packet.periodEnd);
    const upload = await ctx.admin.storage
      .from("finance-files")
      .upload(path, pdf, { contentType: "application/pdf", upsert: false });
    if (upload.error) throw upload.error;

    const name = await churchName(ctx.admin, ctx.churchId);
    const result = await emailPacket({
      churchName: name,
      monthLabel: formatMonth(packet.periodEnd),
      periodEnd: packet.periodEnd,
      pdf,
      recipients,
      idempotencyPrefix: `board-packet:${packet.id}:${path}`,
    });
    if (!result.sent.length) {
      await ctx.admin.storage.from("finance-files").remove([path]);
      throw new UserFacingError("We couldn't send the packet to anyone. Nothing was sent. Check the addresses and try again.");
    }

    const sentAt = new Date().toISOString();
    const { error } = await ctx.admin
      .from("finance_board_packets")
      .update({ status: "sent", sent_at: sentAt, recipients: result.sent, pdf_path: path })
      .eq("church_id", ctx.churchId)
      .eq("id", packet.id)
      .in("status", ["approved", "sent"]);
    if (error) throw error;
    // Every sent version stays on file.
    const { error: attachError } = await ctx.admin.from("finance_attachments").insert({
      church_id: ctx.churchId,
      owner_type: "board_packet",
      owner_id: packet.id,
      storage_path: path,
      file_name: packetFileName(packet.periodEnd, false),
      mime: "application/pdf",
      size_bytes: pdf.length,
      uploaded_by: ctx.auth.userId,
    });
    if (attachError) console.error("[finance] board packet copy not recorded:", attachError.message);
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "board_packet.send",
      entityType: "board_packet",
      entityId: packet.id,
      before: { status: packet.status },
      after: { status: "sent", sentAt, recipients: result.sent, failed: result.failed, pdfPath: path },
    });
    revalidateFinance();
    return { ok: true, sentTo: result.sent.length, failed: result.failed };
  } catch (error) {
    return fail(error, "We couldn't send the packet. Try again, or download the PDF and email it yourself.");
  }
}

const RecipientSchema = z.object({
  name: z.string().max(80),
  email: z.string().max(254),
});

export async function saveBoardPacketRecipients(input: {
  recipients: { name: string; email: string }[];
}): Promise<Ok<{ recipients: { name: string; email: string }[] }> | Fail> {
  try {
    const ctx = await requireTreasurer();
    const parsed = z.object({ recipients: z.array(RecipientSchema).max(50) }).parse(input);
    const recipients = cleanRecipients(parsed.recipients);
    const invalid = parsed.recipients.filter((r) => r.email.trim()).length - recipients.length;
    if (invalid > 0) {
      throw new UserFacingError("One of those email addresses doesn't look right, or is listed twice. Check them and try again.");
    }
    const settings = await loadSettings(ctx.admin, ctx.churchId);
    if (!settings) throw new UserFacingError("Finance isn't set up yet. Finish setup first.");
    const before = settings.boardPacket;
    const after = { ...before, recipients };
    const { error } = await ctx.admin
      .from("finance_settings")
      .update({ board_packet: after })
      .eq("church_id", ctx.churchId);
    if (error) throw error;
    await audit(ctx.admin, {
      churchId: ctx.churchId,
      actorId: ctx.auth.userId,
      action: "settings.board_packet_recipients",
      entityType: "finance_settings",
      entityId: null,
      before: { recipients: before.recipients ?? [] },
      after: { recipients },
    });
    revalidateFinance();
    return { ok: true, recipients };
  } catch (error) {
    return fail(error, "We couldn't save the recipients. Nothing was changed. Try again.");
  }
}
