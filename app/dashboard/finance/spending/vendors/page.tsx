import { FinanceUnavailable } from "@/components/finance/spending/finance-unavailable";
import { ReadOnlyNote } from "@/components/finance/spending/shared";
import { VENDORS_DESCRIPTION } from "@/components/finance/spending/skeletons";
import { VendorsManager } from "@/components/finance/spending/vendors-manager";
import { getFinanceContext, isSetUp, loadBooks, loadVendors } from "@/lib/finance/server";
import { loadVendorExpenseCounts } from "@/lib/finance/spending-queries";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

export default async function VendorsPage() {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return <FinanceUnavailable reason="access" />;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) return <FinanceUnavailable reason="setup" />;

  const [vendors, expenseCounts] = await Promise.all([
    loadVendors(books.admin, context.churchId),
    loadVendorExpenseCounts(books.admin, context.churchId),
  ]);
  const lineNames = Object.fromEntries(books.accounts.map((a) => [a.id, a.name]));

  return (
    <div className="flex w-full flex-col gap-8">
      <VendorsManager
        title="Vendors"
        description={VENDORS_DESCRIPTION}
        vendors={vendors}
        expenseCounts={expenseCounts}
        lineNames={lineNames}
        canWrite={context.canWrite}
      >
        {!context.canWrite && <ReadOnlyNote />}
      </VendorsManager>
    </div>
  );
}
