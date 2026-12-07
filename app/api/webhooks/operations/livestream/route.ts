import { NextResponse } from "next/server";
import { runLivestreamChecks } from "@/lib/operations/livestream-alerts";
import { compareSecret } from "@/lib/security/compare-secret";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function authorized(request: Request): boolean {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  return compareSecret(provided, process.env.CRON_SECRET);
}

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Cron (every minute): urgent alert once per live stream that drops or never starts. */
export async function GET(request: Request) {
  if (!authorized(request)) return response({ error: "Unauthorized" }, 401);
  try {
    const summary = await runLivestreamChecks();
    return response(summary, summary.ok ? 200 : 503);
  } catch {
    return response({ ok: false, error: "Live stream checks unavailable" }, 503);
  }
}
