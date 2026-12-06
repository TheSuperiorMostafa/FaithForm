import { formatDay } from "@/lib/finance/dates";
import type {
  BalanceSheetFigures,
  ExpenseDetailFigures,
  FundBalancesFigures,
  FundTotals,
  ReportResult,
  StatementFigures,
} from "@/lib/finance/report-data";
import { RESTRICTION_LABELS } from "@/lib/finance/types";
import { csvCell } from "@/lib/utils/csv";

/**
 * Report spreadsheets. Amounts are plain numbers (1234.56, -300.00) so a
 * spreadsheet can add them up; every cell goes through `csvCell`, so a vendor
 * or fund named "=HYPERLINK(…)" opens as text, never as a formula.
 */

type Cell = string | number | null | undefined;

export function toCsv(rows: Cell[][]): string {
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** Cents as a plain decimal number string: 123456 → "1234.56", -5 → "-0.05". */
export function centsToCsv(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function pct(value: number | null): string {
  return value === null ? "" : value.toFixed(1);
}

export type CsvHeader = { churchName: string; title: string; subtitle: string; preparedOn: string };

function header(meta: CsvHeader): Cell[][] {
  return [
    [meta.churchName],
    [meta.title],
    [meta.subtitle],
    [`Prepared ${formatDay(meta.preparedOn)}. Cash basis.`],
    [],
  ];
}

export function incomeExpenseRows(data: StatementFigures): Cell[][] {
  const budget = data.hasBudget;
  const rows: Cell[][] = [];
  if (data.budgetNote) rows.push([data.budgetNote], []);
  rows.push(budget ? ["Category", "Line", "Actual", "Budget", "Variance $", "Variance %"] : ["Category", "Line", "Actual"]);
  const line = (category: string, name: string, l: StatementFigures["totalIncome"]): Cell[] =>
    budget
      ? [category, name, centsToCsv(l.actualCents), centsToCsv(l.budgetCents), centsToCsv(l.varianceCents), pct(l.variancePct)]
      : [category, name, centsToCsv(l.actualCents)];
  for (const [label, blocks, total] of [
    ["Income", data.income, data.totalIncome],
    ["Expenses", data.expense, data.totalExpense],
  ] as const) {
    rows.push([label]);
    for (const block of blocks) {
      for (const l of block.lines) rows.push(line(block.name, l.name, l));
      rows.push(line(block.name, `Total ${block.name}`, block));
    }
    rows.push(line("", total.name, total));
    rows.push([]);
  }
  rows.push(
    budget
      ? [
          "",
          "Net Surplus / (Deficit)",
          centsToCsv(data.net.actualCents),
          centsToCsv(data.net.budgetCents),
          centsToCsv(data.net.varianceCents),
          "",
        ]
      : ["", "Net Surplus / (Deficit)", centsToCsv(data.net.actualCents)],
  );
  return rows;
}

function fundCells(t: FundTotals, adjustments: boolean): Cell[] {
  return [
    centsToCsv(t.beginningCents),
    centsToCsv(t.incomeCents),
    centsToCsv(t.expenseCents),
    centsToCsv(t.transfersCents),
    ...(adjustments ? [centsToCsv(t.adjustmentsCents)] : []),
    centsToCsv(t.endingCents),
  ];
}

export function fundBalanceRows(data: FundBalancesFigures): Cell[][] {
  const adj = data.showAdjustments;
  const rows: Cell[][] = [
    [
      "Fund",
      "Kind",
      "Beginning",
      "Income",
      "Expenses",
      "Transfers",
      ...(adj ? ["Opening balances & adjustments"] : []),
      "Ending",
    ],
  ];
  for (const fund of data.funds) {
    rows.push([fund.name, RESTRICTION_LABELS[fund.restriction], ...fundCells(fund, adj)]);
  }
  rows.push([]);
  rows.push(["Available for anything", "", ...fundCells(data.available, adj)]);
  rows.push(["Set aside", "", ...fundCells(data.setAside, adj)]);
  rows.push(["Total", "", ...fundCells(data.total, adj)]);
  return rows;
}

export function expenseDetailRows(data: ExpenseDetailFigures): Cell[][] {
  const rows: Cell[][] = [];
  if (data.voidCount) rows.push(["Voided expenses are listed with status Void and are not counted in the totals."], []);
  rows.push(["Group", "Date", "Vendor", "Description", "Line", "Category", "Fund", "Ministry", "Paid by", "Check #", "Amount", "Receipt", "Status"]);
  for (const group of data.groups) {
    for (const r of group.rows) {
      rows.push([
        group.name,
        r.date,
        r.vendor,
        r.description,
        r.line,
        r.category,
        r.fund,
        r.ministry,
        r.method,
        r.checkNumber,
        centsToCsv(r.amountCents),
        r.hasReceipt ? "Yes" : "No",
        r.isVoid ? "Void" : "Posted",
      ]);
    }
    rows.push([`Total ${group.name}`, "", "", "", "", "", "", "", "", "", centsToCsv(group.totalCents), "", ""]);
  }
  rows.push([]);
  rows.push(["Total expenses", "", "", "", "", "", "", "", "", "", centsToCsv(data.totalCents), "", ""]);
  return rows;
}

export function balanceSheetRows(data: BalanceSheetFigures): Cell[][] {
  const rows: Cell[][] = [["Section", "Account", "Amount"]];
  for (const a of data.assets) rows.push(["Assets", a.name, centsToCsv(a.cents)]);
  rows.push(["Assets", "Total assets", centsToCsv(data.totalAssetsCents)]);
  for (const l of data.liabilities) rows.push(["Liabilities", l.name, centsToCsv(l.cents)]);
  rows.push(["Liabilities", "Total liabilities", centsToCsv(data.totalLiabilitiesCents)]);
  rows.push(["Net assets", "Unrestricted", centsToCsv(data.unrestrictedCents)]);
  rows.push(["Net assets", "Restricted", centsToCsv(data.restrictedCents)]);
  rows.push(["Net assets", "Total net assets", centsToCsv(data.totalNetAssetsCents)]);
  rows.push([
    "",
    "Total liabilities and net assets",
    centsToCsv(data.totalLiabilitiesCents + data.totalNetAssetsCents),
  ]);
  return rows;
}

export function reportCsv(result: ReportResult, meta: CsvHeader): string {
  let body: Cell[][];
  switch (result.kind) {
    case "income-expense":
      body = incomeExpenseRows(result.data);
      break;
    case "fund-balances":
      body = fundBalanceRows(result.data);
      break;
    case "expense-detail":
      body = expenseDetailRows(result.data);
      break;
    case "balance-sheet":
      body = balanceSheetRows(result.data);
      break;
  }
  return toCsv([...header(meta), ...body]);
}
