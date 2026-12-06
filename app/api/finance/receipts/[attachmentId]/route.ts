import { NextResponse } from "next/server";

import { isUuid } from "@/lib/finance/expense-input";
import { requireFinance } from "@/lib/finance/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Long enough to open the file, short enough that a copied link soon stops working. */
const SIGNED_SECONDS = 60;

/**
 * Opens a receipt. Any Finance role may view. Access is checked on every
 * request, then the browser is sent to a one-minute signed link, so a link to
 * this route is useless to anyone without Finance access to the church.
 * `?download=1` asks the browser to save the file instead of showing it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ attachmentId: string }> }) {
  const { attachmentId } = await params;
  let context: Awaited<ReturnType<typeof requireFinance>>;
  try {
    context = await requireFinance();
  } catch {
    return NextResponse.json({ error: "You don't have access to Finance." }, { status: 403 });
  }
  if (!isUuid(attachmentId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: file, error } = await context.admin
    .from("finance_attachments")
    .select("storage_path, file_name")
    .eq("church_id", context.churchId)
    .eq("id", attachmentId)
    .maybeSingle();
  if (error || !file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const download = new URL(request.url).searchParams.get("download") === "1";
  const { data, error: signError } = await context.admin.storage
    .from("finance-files")
    .createSignedUrl(file.storage_path as string, SIGNED_SECONDS, download ? { download: (file.file_name as string | null) || true } : undefined);
  if (signError || !data?.signedUrl) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const response = NextResponse.redirect(data.signedUrl, 302);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
