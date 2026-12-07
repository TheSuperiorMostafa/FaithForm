import { Landmark } from "lucide-react";

import { FinanceOverview } from "@/components/finance/overview/finance-overview";
import { FinanceSetupWizard } from "@/components/finance/setup-wizard";
import { EmptyState } from "@/components/ui/empty-state";
import { todayIn } from "@/lib/finance/dates";
import { syncGivingToLedger } from "@/lib/finance/giving-sync";
import { loadOverview } from "@/lib/finance/overview";
import { generalFund, getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";
import type { FundRestriction } from "@/lib/finance/types";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const metadata = { title: "Finance" };

export default async function FinancePage() {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) {
    return (
      <EmptyState
        icon={Landmark}
        title="Finance isn't shared with you"
        description="Ask your church admin to give you access to Finance."
      />
    );
  }

  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) {
    if (!context.canWrite) {
      return (
        <EmptyState
          icon={Landmark}
          title="Your treasurer hasn't set up the books yet"
          description="Once they do, you'll see how the church is doing here."
        />
      );
    }
    const general = generalFund(books.funds);
    const initialFunds = books.funds
      .filter((f) => f.isActive)
      .map((f) => ({
        id: f.id,
        name: f.name,
        restriction: (f.id === general?.id
          ? "unrestricted"
          : f.restriction === "unrestricted"
            ? "donor_restricted"
            : f.restriction) as FundRestriction,
      }));
    return <FinanceSetupWizard initialFunds={initialFunds} today={todayIn(context.timeZone)} />;
  }

  // New gifts, refunds and payouts land in the books before we read them.
  // A failure here never blocks the page: the daily job catches up.
  try {
    await syncGivingToLedger(books.admin, context.churchId, context.timeZone, { limit: 200 });
  } catch (error) {
    console.error("[finance] giving sync on overview failed", error);
  }

  const data = await loadOverview(context);
  if (!data) return null;

  return (
    <FinanceOverview
      data={data}
      canWrite={context.canWrite}
      funds={books.funds.map((f) => ({ id: f.id, name: f.name, restriction: f.restriction, isActive: f.isActive }))}
    />
  );
}
