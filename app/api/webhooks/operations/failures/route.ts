import { NextResponse } from "next/server";
import { runFailureDetectors } from "@/lib/operations/failure-detectors";
import { compareSecret } from "@/lib/security/compare-secret";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(request: Request): boolean {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  return compareSecret(provided, process.env.CRON_SECRET);
}

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Cron (every 15 minutes): records church problems for the FaithForm team and closes fixed ones. */
export async function GET(request: Request) {
  if (!authorized(request)) return response({ error: "Unauthorized" }, 401);
  try {
    const summary = await runFailureDetectors();
    return response(summary, summary.ok ? 200 : 503);
  } catch {
    return response({ ok: false, error: "Failure detectors unavailable" }, 503);
  }
}
