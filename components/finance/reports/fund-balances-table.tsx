import { HeadRow, Money, MoneyRow, ReportTable } from "@/components/finance/reports/report-table";
import type { FundBalancesFigures, FundTotals } from "@/lib/finance/report-data";
import { RESTRICTION_LABELS } from "@/lib/finance/types";

/**
 * Beginning + income − expenses ± transfers (+ adjustments) = ending, for
 * every fund, with what's available for anything set apart from what's set
 * aside for a purpose.
 */
export function FundBalancesTable({ data, caption }: { data: FundBalancesFigures; caption: string }) {
  const adj = data.showAdjustments;
  const columns = [
    "Beginning",
    "+ Income",
    "− Expenses",
    "± Transfers",
    ...(adj ? ["Opening balances & adjustments"] : []),
    "= Ending",
  ];
  const cells = (t: FundTotals, strong = false) => [
    <Money key="b" cents={t.beginningCents} />,
    <Money key="i" cents={t.incomeCents} />,
    <Money key="e" cents={t.expenseCents} />,
    <Money key="t" cents={t.transfersCents} />,
    ...(adj ? [<Money key="a" cents={t.adjustmentsCents} />] : []),
    strong ? (
      <span key="end" className="font-semibold">
        <Money cents={t.endingCents} />
      </span>
    ) : (
      <Money key="end" cents={t.endingCents} />
    ),
  ];
  const available = data.funds.filter((f) => f.restriction === "unrestricted");
  const setAside = data.funds.filter((f) => f.restriction !== "unrestricted");

  return (
    <ReportTable caption={caption} minWidth={adj ? "min-w-[860px]" : "min-w-[720px]"}>
      <HeadRow first="Fund" columns={columns} />
      <tbody>
        <MoneyRow label="Available for anything" cells={columns.map(() => null)} tone="category" />
        {available.map((fund) => (
          <MoneyRow key={fund.key} label={fund.name} cells={cells(fund, true)} indent={1} />
        ))}
        <MoneyRow label="Total available for anything" cells={cells(data.available)} tone="subtotal" />
      </tbody>
      {setAside.length > 0 && (
        <tbody>
          <MoneyRow label="Set aside" cells={columns.map(() => null)} tone="category" />
          {setAside.map((fund) => (
            <MoneyRow
              key={fund.key}
              label={
                <span className="flex flex-col">
                  <span>{fund.name}</span>
                  <span className="text-sm font-normal text-muted-foreground">{RESTRICTION_LABELS[fund.restriction]}</span>
                </span>
              }
              cells={cells(fund, true)}
              indent={1}
            />
          ))}
          <MoneyRow label="Total set aside" cells={cells(data.setAside)} tone="subtotal" />
        </tbody>
      )}
      <tbody>
        <MoneyRow label="Total, all funds" cells={cells(data.total)} tone="grand" />
      </tbody>
    </ReportTable>
  );
}
