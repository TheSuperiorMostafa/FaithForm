import "server-only";

import { Document, Page, StyleSheet, Text, View, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import React, { type ReactElement } from "react";

import { formatDay, formatMonth, type Ymd } from "@/lib/finance/dates";
import { formatCents } from "@/lib/finance/money";
import type { PacketFigures } from "@/lib/finance/board-packet";
import {
  CASH_BASIS_NOTE,
  REPORT_TITLES,
  type BalanceSheetFigures,
  type ExpenseDetailFigures,
  type FundBalancesFigures,
  type FundTotals,
  type LineFigures,
  type ReportResult,
  type StatementFigures,
} from "@/lib/finance/report-data";
import { RESTRICTION_LABELS } from "@/lib/finance/types";

/**
 * Report PDFs the way a CPA expects them: church name, report title, period,
 * "Prepared {date}", the cash-basis note, right-aligned money columns with
 * negatives in parentheses, ruled totals. Built-in Helvetica, black on white,
 * so it prints cleanly on any office printer.
 */

const INK = "#111827";
const MUTED = "#4B5563";
const RULE = "#111827";
const HAIRLINE = "#D1D5DB";
const SHADE = "#F3F4F6";
const NAVY = "#002D5F";

const styles = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingHorizontal: 40,
    paddingBottom: 56,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: INK,
    lineHeight: 1.3,
  },
  church: { fontFamily: "Helvetica-Bold", fontSize: 11, textAlign: "center" },
  title: { fontFamily: "Helvetica-Bold", fontSize: 15, textAlign: "center", marginTop: 3 },
  subtitle: { fontSize: 10, textAlign: "center", marginTop: 3, color: MUTED },
  headerRule: { borderBottomWidth: 1.25, borderBottomColor: RULE, marginTop: 10, marginBottom: 10 },
  note: { fontSize: 8.5, color: MUTED, marginBottom: 8 },
  sectionTitle: { fontFamily: "Helvetica-Bold", fontSize: 11, marginTop: 14, marginBottom: 6 },
  row: { flexDirection: "row", paddingVertical: 2.5, alignItems: "flex-end" },
  headRow: {
    flexDirection: "row",
    paddingBottom: 4,
    borderBottomWidth: 0.75,
    borderBottomColor: RULE,
    alignItems: "flex-end",
  },
  headCell: { fontFamily: "Helvetica-Bold", fontSize: 8, color: MUTED, textAlign: "right" },
  label: { flex: 1, paddingRight: 6 },
  money: { textAlign: "right" },
  bold: { fontFamily: "Helvetica-Bold" },
  categoryRow: { backgroundColor: SHADE },
  subtotalRow: { borderTopWidth: 0.5, borderTopColor: HAIRLINE },
  totalRow: { borderTopWidth: 0.75, borderTopColor: RULE },
  grandTotalRow: { borderTopWidth: 0.75, borderTopColor: RULE, borderBottomWidth: 2, borderBottomColor: RULE },
  struck: { textDecoration: "line-through", color: MUTED },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: MUTED,
    borderTopWidth: 0.5,
    borderTopColor: HAIRLINE,
    paddingTop: 5,
  },
  watermark: {
    position: "absolute",
    top: 330,
    left: 0,
    right: 0,
    textAlign: "center",
    fontFamily: "Helvetica-Bold",
    fontSize: 110,
    color: "#9CA3AF",
    opacity: 0.18,
    transform: "rotate(-35deg)",
  },
  paragraph: { fontSize: 10.5, lineHeight: 1.5, marginBottom: 9 },
  coverWrap: { flexGrow: 1, justifyContent: "center", alignItems: "center" },
  coverChurch: { fontFamily: "Helvetica-Bold", fontSize: 22, color: NAVY, textAlign: "center" },
  coverTitle: { fontFamily: "Helvetica-Bold", fontSize: 30, marginTop: 14, textAlign: "center" },
  coverMonth: { fontSize: 18, marginTop: 8, color: MUTED, textAlign: "center" },
  coverMeta: { fontSize: 11, marginTop: 4, color: MUTED, textAlign: "center" },
  coverRule: { width: 120, borderBottomWidth: 2, borderBottomColor: "#C5A059", marginVertical: 22 },
});

const MONEY_W = 74;
const PCT_W = 50;

function m(cents: number): string {
  return formatCents(cents);
}

function pct(value: number | null): string {
  if (value === null) return "—";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded < 0 ? "(" : ""}${Math.abs(rounded).toFixed(1)}%${rounded < 0 ? ")" : ""}`;
}

type RowStyle = "line" | "category" | "subtotal" | "total" | "grand";

function rowStyles(kind: RowStyle) {
  if (kind === "category") return [styles.row, styles.categoryRow, styles.bold];
  if (kind === "subtotal") return [styles.row, styles.subtotalRow, styles.bold];
  if (kind === "total") return [styles.row, styles.totalRow, styles.bold];
  if (kind === "grand") return [styles.row, styles.grandTotalRow, styles.bold];
  return [styles.row];
}

function MoneyRow({
  label,
  cells,
  kind = "line",
  indent = 0,
  struck,
}: {
  label: string;
  cells: { text: string; width: number }[];
  kind?: RowStyle;
  indent?: number;
  struck?: boolean;
}) {
  return (
    <View style={rowStyles(kind)} wrap={false}>
      <Text style={[styles.label, { paddingLeft: 4 + indent }, ...(struck ? [styles.struck] : [])]}>{label}</Text>
      {cells.map((cell, i) => (
        <Text key={i} style={[styles.money, { width: cell.width }, ...(struck ? [styles.struck] : [])]}>
          {cell.text}
        </Text>
      ))}
    </View>
  );
}

function HeadRow({ first, columns }: { first: string; columns: { text: string; width: number }[] }) {
  return (
    <View style={styles.headRow} fixed>
      <Text style={[styles.headCell, styles.label, { textAlign: "left", paddingLeft: 4 }]}>{first}</Text>
      {columns.map((c, i) => (
        <Text key={i} style={[styles.headCell, { width: c.width }]}>
          {c.text}
        </Text>
      ))}
    </View>
  );
}

function Header({ churchName, title, subtitle }: { churchName: string; title: string; subtitle: string }) {
  return (
    <View>
      <Text style={styles.church}>{churchName}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      <View style={styles.headerRule} />
    </View>
  );
}

function Footer({ churchName, preparedOn }: { churchName: string; preparedOn: Ymd }) {
  return (
    <View style={styles.footer} fixed>
      <Text>
        {churchName} · Prepared {formatDay(preparedOn)} · {CASH_BASIS_NOTE}
      </Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function Watermark() {
  return (
    <Text style={styles.watermark} fixed>
      DRAFT
    </Text>
  );
}

// ---------------------------------------------------------------------------
// Report bodies
// ---------------------------------------------------------------------------

function statementCells(l: Pick<LineFigures, "actualCents" | "budgetCents" | "varianceCents" | "variancePct">, budget: boolean) {
  if (!budget) return [{ text: m(l.actualCents), width: MONEY_W }];
  return [
    { text: m(l.actualCents), width: MONEY_W },
    { text: m(l.budgetCents), width: MONEY_W },
    { text: m(l.varianceCents), width: MONEY_W },
    { text: pct(l.variancePct), width: PCT_W },
  ];
}

function StatementBody({ data, collapse = false }: { data: StatementFigures; collapse?: boolean }) {
  const budget = data.hasBudget;
  const columns = budget
    ? [
        { text: "Actual", width: MONEY_W },
        { text: "Budget", width: MONEY_W },
        { text: "Variance $", width: MONEY_W },
        { text: "Variance %", width: PCT_W },
      ]
    : [{ text: "Actual", width: MONEY_W }];
  const section = (label: string, blocks: StatementFigures["income"], total: LineFigures) => (
    <View>
      <MoneyRow label={label} cells={[]} kind="category" />
      {blocks.map((block) =>
        collapse ? (
          <MoneyRow key={block.key} label={block.name} cells={statementCells(block, budget)} indent={8} />
        ) : (
          <View key={block.key}>
            <MoneyRow label={block.name} cells={[]} indent={8} kind="line" />
            {block.lines.map((line) => (
              <MoneyRow key={line.key} label={line.name} cells={statementCells(line, budget)} indent={18} />
            ))}
            <MoneyRow label={`Total ${block.name}`} cells={statementCells(block, budget)} indent={8} kind="subtotal" />
          </View>
        ),
      )}
      <MoneyRow label={total.name} cells={statementCells(total, budget)} kind="total" />
    </View>
  );
  return (
    <View>
      {data.budgetNote && <Text style={styles.note}>{data.budgetNote}</Text>}
      <HeadRow first="" columns={columns} />
      {section("Income", data.income, data.totalIncome)}
      <View style={{ height: 8 }} />
      {section("Expenses", data.expense, data.totalExpense)}
      <View style={{ height: 8 }} />
      <MoneyRow
        label="Net Surplus / (Deficit)"
        kind="grand"
        cells={
          budget
            ? [
                { text: m(data.net.actualCents), width: MONEY_W },
                { text: m(data.net.budgetCents), width: MONEY_W },
                { text: m(data.net.varianceCents), width: MONEY_W },
                { text: "", width: PCT_W },
              ]
            : [{ text: m(data.net.actualCents), width: MONEY_W }]
        }
      />
    </View>
  );
}

const FUND_W = 66;

function fundCells(t: FundTotals, adj: boolean) {
  return [
    { text: m(t.beginningCents), width: FUND_W },
    { text: m(t.incomeCents), width: FUND_W },
    { text: m(t.expenseCents), width: FUND_W },
    { text: m(t.transfersCents), width: FUND_W },
    ...(adj ? [{ text: m(t.adjustmentsCents), width: FUND_W }] : []),
    { text: m(t.endingCents), width: FUND_W },
  ];
}

function FundBody({ data }: { data: FundBalancesFigures }) {
  const adj = data.showAdjustments;
  const columns = [
    { text: "Beginning", width: FUND_W },
    { text: "+ Income", width: FUND_W },
    { text: "− Expenses", width: FUND_W },
    { text: "± Transfers", width: FUND_W },
    ...(adj ? [{ text: "Opening bal. & adj.", width: FUND_W }] : []),
    { text: "= Ending", width: FUND_W },
  ];
  return (
    <View>
      <HeadRow first="Fund" columns={columns} />
      {data.funds.map((fund) => (
        <MoneyRow
          key={fund.key}
          label={`${fund.name}${fund.restriction === "unrestricted" ? "" : ` (${RESTRICTION_LABELS[fund.restriction]})`}`}
          cells={fundCells(fund, adj)}
        />
      ))}
      <MoneyRow label="Available for anything" cells={fundCells(data.available, adj)} kind="subtotal" />
      <MoneyRow label="Set aside" cells={fundCells(data.setAside, adj)} kind="line" />
      <MoneyRow label="Total, all funds" cells={fundCells(data.total, adj)} kind="grand" />
    </View>
  );
}

function BalanceBody({ data }: { data: BalanceSheetFigures }) {
  const one = (cents: number) => [{ text: m(cents), width: MONEY_W + 20 }];
  return (
    <View>
      <HeadRow first="" columns={[{ text: "Amount", width: MONEY_W + 20 }]} />
      <MoneyRow label="Assets" cells={[]} kind="category" />
      {data.assets.length === 0 && <MoneyRow label="No cash recorded" cells={one(0)} indent={10} />}
      {data.assets.map((a) => (
        <MoneyRow key={a.key} label={a.name} cells={one(a.cents)} indent={10} />
      ))}
      <MoneyRow label="Total assets" cells={one(data.totalAssetsCents)} kind="total" />
      <View style={{ height: 10 }} />
      <MoneyRow label="Liabilities" cells={[]} kind="category" />
      {data.liabilities.length === 0 && <MoneyRow label="None" cells={one(0)} indent={10} />}
      {data.liabilities.map((a) => (
        <MoneyRow key={a.key} label={a.name} cells={one(a.cents)} indent={10} />
      ))}
      <MoneyRow label="Total liabilities" cells={one(data.totalLiabilitiesCents)} kind="total" />
      <View style={{ height: 10 }} />
      <MoneyRow label="Net assets" cells={[]} kind="category" />
      <MoneyRow label="Unrestricted (available for anything)" cells={one(data.unrestrictedCents)} indent={10} />
      <MoneyRow label="Restricted (set aside)" cells={one(data.restrictedCents)} indent={10} />
      <MoneyRow label="Total net assets" cells={one(data.totalNetAssetsCents)} kind="total" />
      <View style={{ height: 10 }} />
      <MoneyRow
        label="Total liabilities and net assets"
        cells={one(data.totalLiabilitiesCents + data.totalNetAssetsCents)}
        kind="grand"
      />
    </View>
  );
}

function ExpenseBody({ data }: { data: ExpenseDetailFigures }) {
  const cols = [
    { text: "Date", width: 58 },
    { text: "Line", width: 120 },
    { text: "Fund", width: 86 },
    { text: "Receipt", width: 40 },
    { text: "Amount", width: MONEY_W },
  ];
  return (
    <View>
      {data.voidCount > 0 && (
        <Text style={styles.note}>Voided expenses are struck through and are not counted in the totals.</Text>
      )}
      <View style={styles.headRow} fixed>
        <Text style={[styles.headCell, { width: cols[0].width, textAlign: "left", paddingLeft: 4 }]}>Date</Text>
        <Text style={[styles.headCell, styles.label, { textAlign: "left" }]}>Vendor / description</Text>
        {cols.slice(1).map((c) => (
          <Text key={c.text} style={[styles.headCell, { width: c.width, textAlign: c.text === "Amount" ? "right" : "left" }]}>
            {c.text}
          </Text>
        ))}
      </View>
      {data.groups.map((group) => (
        <View key={group.key}>
          <MoneyRow label={group.name} cells={[]} kind="category" />
          {group.rows.map((r) => {
            const strike = r.isVoid ? [styles.struck] : [];
            return (
              <View key={r.key} style={styles.row} wrap={false}>
                <Text style={[{ width: cols[0].width, paddingLeft: 4 }, ...strike]}>{formatDay(r.date)}</Text>
                <Text style={[styles.label, ...strike]}>
                  {[r.vendor, r.description].filter(Boolean).join(" · ") || "—"}
                  {r.isVoid ? " (void)" : ""}
                </Text>
                <Text style={[{ width: cols[1].width, paddingRight: 4 }, ...strike]}>{r.line}</Text>
                <Text style={[{ width: cols[2].width, paddingRight: 4 }, ...strike]}>{r.fund}</Text>
                <Text style={[{ width: cols[3].width }, ...strike]}>{r.hasReceipt ? "Yes" : "No"}</Text>
                <Text style={[styles.money, { width: cols[4].width }, ...strike]}>{m(r.amountCents)}</Text>
              </View>
            );
          })}
          <MoneyRow label={`Total ${group.name}`} cells={[{ text: m(group.totalCents), width: MONEY_W }]} kind="subtotal" />
        </View>
      ))}
      <View style={{ height: 8 }} />
      <MoneyRow label="Total expenses" cells={[{ text: m(data.totalCents), width: MONEY_W }]} kind="grand" />
    </View>
  );
}

function ReportBody({ result }: { result: ReportResult }) {
  switch (result.kind) {
    case "income-expense":
      return <StatementBody data={result.data} />;
    case "fund-balances":
      return <FundBody data={result.data} />;
    case "balance-sheet":
      return <BalanceBody data={result.data} />;
    case "expense-detail":
      return <ExpenseBody data={result.data} />;
  }
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export type ReportPdfInput = {
  churchName: string;
  result: ReportResult;
  subtitle: string;
  preparedOn: Ymd;
};

function ReportDocument({ churchName, result, subtitle, preparedOn }: ReportPdfInput) {
  const title = REPORT_TITLES[result.kind];
  return (
    <Document title={`${title} · ${churchName}`} author={churchName} creator="FaithForm" producer="FaithForm">
      <Page size="LETTER" style={styles.page}>
        <Header churchName={churchName} title={title} subtitle={subtitle} />
        <ReportBody result={result} />
        <Footer churchName={churchName} preparedOn={preparedOn} />
      </Page>
    </Document>
  );
}

export async function renderReportPdf(input: ReportPdfInput): Promise<Buffer> {
  const element = React.createElement(ReportDocument, input) as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(element);
}

export type BoardPacketPdfInput = {
  churchName: string;
  figures: PacketFigures;
  narrative: string;
  preparedBy: string;
  preparedOn: Ymd;
  draft: boolean;
};

function PacketPage({
  churchName,
  preparedOn,
  draft,
  title,
  subtitle,
  children,
}: {
  churchName: string;
  preparedOn: Ymd;
  draft: boolean;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <Page size="LETTER" style={styles.page}>
      {draft && <Watermark />}
      <Header churchName={churchName} title={title} subtitle={subtitle} />
      {children}
      <Footer churchName={churchName} preparedOn={preparedOn} />
    </Page>
  );
}

function BoardPacketDocument({ churchName, figures, narrative, preparedBy, preparedOn, draft }: BoardPacketPdfInput) {
  const month = formatMonth(figures.periodEnd);
  const reconciled = figures.reconciledThrough
    ? `Books reconciled through ${formatDay(figures.reconciledThrough)}`
    : "Not reconciled yet";
  const paragraphs = narrative
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const common = { churchName, preparedOn, draft };
  return (
    <Document title={`Board packet · ${month} · ${churchName}`} author={churchName} creator="FaithForm" producer="FaithForm">
      <Page size="LETTER" style={styles.page}>
        {draft && <Watermark />}
        <View style={styles.coverWrap}>
          <Text style={styles.coverChurch}>{churchName}</Text>
          <Text style={styles.coverTitle}>Board Finance Packet</Text>
          <Text style={styles.coverMonth}>{month}</Text>
          <View style={styles.coverRule} />
          <Text style={styles.coverMeta}>Prepared by {preparedBy}</Text>
          <Text style={styles.coverMeta}>{formatDay(preparedOn)}</Text>
          <Text style={[styles.coverMeta, { marginTop: 16 }]}>{reconciled}</Text>
          {draft && <Text style={[styles.coverMeta, styles.bold, { marginTop: 16 }]}>Draft: not yet approved by the treasurer</Text>}
        </View>
        <Footer churchName={churchName} preparedOn={preparedOn} />
      </Page>
      <PacketPage {...common} title="Summary" subtitle={month}>
        {paragraphs.length ? (
          paragraphs.map((p, i) => (
            <Text key={i} style={styles.paragraph}>
              {p}
            </Text>
          ))
        ) : (
          <Text style={styles.paragraph}>No summary was written for this month.</Text>
        )}
        <Text style={[styles.note, { marginTop: 8 }]}>{reconciled}.</Text>
      </PacketPage>
      <PacketPage {...common} title="Income & Expense" subtitle={`${month} · compared with the budget`}>
        <StatementBody data={figures.month} collapse />
      </PacketPage>
      <PacketPage {...common} title="Income & Expense" subtitle={`${figures.fiscalYearLabel} year to date through ${formatDay(figures.periodEnd)}`}>
        <StatementBody data={figures.ytd} collapse />
      </PacketPage>
      <PacketPage {...common} title="Fund Balances" subtitle={month}>
        <FundBody data={figures.fundBalances} />
      </PacketPage>
      <PacketPage {...common} title="Statement of Financial Position" subtitle={`As of ${formatDay(figures.periodEnd)}`}>
        <BalanceBody data={figures.balanceSheet} />
        <Text style={[styles.note, { marginTop: 14 }]}>{reconciled}.</Text>
      </PacketPage>
    </Document>
  );
}

export async function renderBoardPacketPdf(input: BoardPacketPdfInput): Promise<Buffer> {
  const element = React.createElement(BoardPacketDocument, input) as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(element);
}
