import { BillsManager } from "@/components/finance/spending/bills-manager";
import { FinanceUnavailable } from "@/components/finance/spending/finance-unavailable";
import { ReadOnlyNote } from "@/components/finance/spending/shared";
import { BILLS_DESCRIPTION } from "@/components/finance/spending/skeletons";
import { todayIn } from "@/lib/finance/dates";
import { getFinanceContext, isSetUp, loadBills, loadBooks, loadVendors } from "@/lib/finance/server";
import { loadLastPaid, loadSpendingOptions } from "@/lib/finance/spending-queries";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function BillsPage({ searchParams }: PageProps) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return <FinanceUnavailable reason="access" />;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) return <FinanceUnavailable reason="setup" />;

  const { admin, settings, accounts, funds, ministries } = books;
  const query = await searchParams;
  const [vendors, bills, lastSettled] = await Promise.all([
    loadVendors(admin, context.churchId),
    loadBills(admin, context.churchId),
    loadLastPaid(admin, context.churchId),
  ]);
  const options = await loadSpendingOptions({
    admin,
    churchId: context.churchId,
    accounts,
    funds,
    ministries,
    vendors,
    today: todayIn(context.timeZone),
    withFundCash: false,
  });

  return (
    <div className="flex w-full flex-col gap-8">
      <BillsManager
        title="Bills"
        description={BILLS_DESCRIPTION}
        bills={bills}
        lastSettled={lastSettled}
        options={options}
        canWrite={context.canWrite}
        defaultReminderDays={settings.billReminderDays}
        startAdding={query.add === "1"}
      >
        {!context.canWrite && <ReadOnlyNote />}
      </BillsManager>
    </div>
  );
}
