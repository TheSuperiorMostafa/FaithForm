import { NextResponse } from "next/server";

import { compareSecret } from "@/lib/security/compare-secret";
import { sendDailySupportDigest } from "@/lib/support/daily-digest";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Daily: email the support inbox when any support requests are still open. */
export async function GET(request: Request) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!compareSecret(provided, process.env.CRON_SECRET)) return response({ error: "Unauthorized" }, 401);
  try {
    const result = await sendDailySupportDigest();
    return response({ ok: result.reason !== "send_failed", ...result }, result.reason === "send_failed" ? 503 : 200);
  } catch {
    return response({ ok: false, error: "Support digest unavailable" }, 503);
  }
}
