import { HeadRow, Money, MoneyRow, ReportTable } from "@/components/finance/reports/report-table";
import type { BalanceSheetFigures } from "@/lib/finance/report-data";

/** Statement of Financial Position: what the church has, owes, and what's left by restriction. */
export function BalanceSheetTable({ data, caption }: { data: BalanceSheetFigures; caption: string }) {
  const one = (cents: number) => [<Money key="m" cents={cents} />];
  return (
    <ReportTable caption={caption} minWidth="min-w-[340px]">
      <HeadRow first="" columns={["Amount"]} />
      <tbody>
        <MoneyRow label="Assets" cells={[null]} tone="category" />
        {data.assets.length === 0 && (
          <MoneyRow label={<span className="text-muted-foreground">No cash recorded</span>} cells={one(0)} indent={1} />
        )}
        {data.assets.map((a) => (
          <MoneyRow key={a.key} label={a.name} cells={one(a.cents)} indent={1} />
        ))}
        <MoneyRow label="Total assets" cells={one(data.totalAssetsCents)} tone="total" />
      </tbody>
      <tbody>
        <MoneyRow label="Liabilities" cells={[null]} tone="category" />
        {data.liabilities.length === 0 && (
          <MoneyRow label={<span className="text-muted-foreground">None</span>} cells={one(0)} indent={1} />
        )}
        {data.liabilities.map((a) => (
          <MoneyRow key={a.key} label={a.name} cells={one(a.cents)} indent={1} />
        ))}
        <MoneyRow label="Total liabilities" cells={one(data.totalLiabilitiesCents)} tone="total" />
      </tbody>
      <tbody>
        <MoneyRow label="Net assets" cells={[null]} tone="category" />
        <MoneyRow label="Unrestricted (available for anything)" cells={one(data.unrestrictedCents)} indent={1} />
        <MoneyRow label="Restricted (set aside)" cells={one(data.restrictedCents)} indent={1} />
        <MoneyRow label="Total net assets" cells={one(data.totalNetAssetsCents)} tone="total" />
      </tbody>
      <tbody>
        <MoneyRow
          label="Total liabilities and net assets"
          cells={one(data.totalLiabilitiesCents + data.totalNetAssetsCents)}
          tone="grand"
        />
      </tbody>
    </ReportTable>
  );
}
