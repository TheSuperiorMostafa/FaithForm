import { NextResponse } from "next/server";

import { isUserFacingError, toUserError } from "@/lib/errors/user-error";
import { isUuid, RECEIPT_MAX_BYTES, RECEIPT_TYPES, receiptMime } from "@/lib/finance/expense-input";
import { requireTreasurer } from "@/lib/finance/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "finance-files";
/** Room for the multipart envelope around a file that is itself within the cap. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const OWNER_TABLES = { expense: "finance_expenses", bill: "finance_bills" } as const;

/**
 * Attaches a receipt (photo or PDF) to an expense or a bill.
 *
 * multipart/form-data: owner_type ("expense" | "bill"), owner_id, file.
 * Only treasurers may upload. The owner row must belong to the caller's
 * church; the file goes to the private `finance-files` bucket under the
 * church's folder, written with the service role, and is read back only
 * through short signed links (GET /api/finance/receipts/[attachmentId]).
 */
export async function POST(request: Request) {
  let context: Awaited<ReturnType<typeof requireTreasurer>>;
  try {
    context = await requireTreasurer();
  } catch (error) {
    const message = isUserFacingError(error) ? error.message : "Please sign in again.";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  try {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > RECEIPT_MAX_BYTES + MULTIPART_OVERHEAD_BYTES) {
      return NextResponse.json({ error: "Receipts must be 4MB or smaller." }, { status: 413 });
    }

    const form = await request.formData();
    const ownerType = form.get("owner_type");
    const ownerId = form.get("owner_id");
    const file = form.get("file");
    if ((ownerType !== "expense" && ownerType !== "bill") || !isUuid(ownerId)) {
      return NextResponse.json({ error: "We couldn't tell what this receipt is for. Refresh and try again." }, { status: 400 });
    }
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Choose a photo or PDF of the receipt." }, { status: 400 });
    }
    if (file.size > RECEIPT_MAX_BYTES) {
      return NextResponse.json({ error: "Receipts must be 4MB or smaller." }, { status: 413 });
    }
    const mime = receiptMime(file);
    if (!mime) {
      return NextResponse.json({ error: "Receipts can be a photo (JPG, PNG, WebP, HEIC) or a PDF." }, { status: 415 });
    }

    const { admin, churchId } = context;
    const { data: owner, error: ownerError } = await admin
      .from(OWNER_TABLES[ownerType])
      .select("id")
      .eq("church_id", churchId)
      .eq("id", ownerId)
      .maybeSingle();
    if (ownerError) throw ownerError;
    if (!owner) {
      return NextResponse.json({ error: "We couldn't find that. Refresh and try again." }, { status: 404 });
    }

    const folder = ownerType === "expense" ? "expenses" : "bills";
    const storagePath = `${churchId}/${folder}/${ownerId}/${crypto.randomUUID()}.${RECEIPT_TYPES[mime]}`;
    const storage = admin.storage.from(BUCKET);
    const { error: uploadError } = await storage.upload(storagePath, Buffer.from(await file.arrayBuffer()), {
      contentType: mime,
      upsert: false,
    });
    if (uploadError) {
      console.error("[finance] receipt upload failed:", uploadError.message);
      return NextResponse.json({ error: "That receipt couldn't be saved. Please try again." }, { status: 500 });
    }

    const fileName = file.name ? file.name.slice(0, 200) : null;
    const { data: attachment, error: insertError } = await admin
      .from("finance_attachments")
      .insert({
        church_id: churchId,
        owner_type: ownerType,
        owner_id: ownerId,
        storage_path: storagePath,
        file_name: fileName,
        mime,
        size_bytes: file.size,
        uploaded_by: context.auth.userId,
      })
      .select("id")
      .single();
    if (insertError) {
      await storage.remove([storagePath]);
      throw insertError;
    }

    return NextResponse.json({ id: attachment.id as string, fileName });
  } catch (error) {
    return NextResponse.json({ error: toUserError(error, "That receipt couldn't be uploaded") }, { status: 500 });
  }
}
