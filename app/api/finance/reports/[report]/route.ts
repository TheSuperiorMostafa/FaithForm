import { NextResponse } from "next/server";

import { todayIn } from "@/lib/finance/dates";
import { reportCsv } from "@/lib/finance/report-csv";
import {
  REPORT_KINDS,
  REPORT_TITLES,
  loadReport,
  loadReportBooks,
  parseReportQuery,
  reportFileName,
  reportSubtitle,
  type ReportKind,
} from "@/lib/finance/report-data";
import { renderReportPdf } from "@/lib/finance/report-pdf";
import { isSetUp, requireFinance } from "@/lib/finance/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/finance/reports/:report?format=pdf|csv&…the Reports page's params
 *
 *   report   income-expense | fund-balances | expense-detail | balance-sheet
 *
 * Any finance role (treasurer, pastor, board) may download. Access is checked
 * again here and the figures are rebuilt from the books, never taken from the
 * browser. Aggregate only: no donor appears in any report.
 */
export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  if (!(REPORT_KINDS as readonly string[]).includes(report)) {
    return NextResponse.json({ error: "We couldn't find that report." }, { status: 404 });
  }

  let context;
  try {
    context = await requireFinance();
  } catch {
    return NextResponse.json(
      { error: "We couldn't make this report: you don't have access to Finance. Ask your church admin." },
      { status: 403 },
    );
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "pdf";

  try {
    const books = await loadReportBooks(context.admin, context.churchId);
    if (!isSetUp(books.settings)) {
      return NextResponse.json(
        { error: "We couldn't make this report: Finance isn't set up yet." },
        { status: 409 },
      );
    }
    const today = todayIn(context.timeZone);
    const params = new URLSearchParams(url.searchParams);
    params.set("report", report as ReportKind);
    const query = parseReportQuery(params, { today, startMonth: books.settings.fiscalYearStartMonth });
    const result = await loadReport(context.admin, context.churchId, books, query);
    const churchName = context.auth.churchName?.trim() || "Your church";
    const subtitle = reportSubtitle(result);
    const filename = reportFileName(query.report, query.range, format);

    if (format === "csv") {
      const csv = reportCsv(result, { churchName, title: REPORT_TITLES[query.report], subtitle, preparedOn: today });
      return new NextResponse(`﻿${csv}`, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const pdf = await renderReportPdf({ churchName, result, subtitle, preparedOn: today });
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[finance] report export failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: `We couldn't make the ${format === "csv" ? "spreadsheet" : "PDF"}. Please try again.` },
      { status: 500 },
    );
  }
}
