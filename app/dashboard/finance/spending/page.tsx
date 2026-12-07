import Link from "next/link";
import { Store } from "lucide-react";

import { BillsComingUp, type UpcomingBill } from "@/components/finance/spending/bills-coming-up";
import { AddExpenseButton, ExpenseDialogProvider } from "@/components/finance/spending/expense-dialog";
import { ExpenseFilters } from "@/components/finance/spending/expense-filters";
import { ExpenseList, MissingReceiptTodo } from "@/components/finance/spending/expense-list";
import { FinanceUnavailable } from "@/components/finance/spending/finance-unavailable";
import { EXPENSES_DESCRIPTION, ReadOnlyNote, SPENDING_DESCRIPTION, SubsectionHeader } from "@/components/finance/spending/shared";
import { buttonVariants } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/page-header";
import { committedBills } from "@/lib/finance/bills";
import { todayIn } from "@/lib/finance/dates";
import { parseExpenseFilters } from "@/lib/finance/expense-input";
import { getFinanceContext, isSetUp, loadBills, loadBooks, loadVendors } from "@/lib/finance/server";
import { loadExpenseList, loadSpendingOptions } from "@/lib/finance/spending-queries";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function SpendingPage({ searchParams }: PageProps) {
  if (await pageFeatureBlocked("finance")) return null;
  const context = await getFinanceContext();
  if (!context) return <FinanceUnavailable reason="access" />;
  const books = await loadBooks(context.churchId);
  if (!isSetUp(books.settings)) return <FinanceUnavailable reason="setup" />;

  const { admin, settings, accounts, funds, ministries } = books;
  const today = todayIn(context.timeZone);
  const filters = parseExpenseFilters(await searchParams);

  const [vendors, bills, list] = await Promise.all([
    loadVendors(admin, context.churchId),
    loadBills(admin, context.churchId),
    loadExpenseList({ admin, churchId: context.churchId, accounts, filters, today }),
  ]);
  const options = context.canWrite
    ? await loadSpendingOptions({ admin, churchId: context.churchId, accounts, funds, ministries, vendors, today, withFundCash: true })
    : null;

  const billById = new Map(bills.map((b) => [b.id, b]));
  const committed = committedBills({ bills, funds, today, horizonDays: settings.committedHorizonDays });
  const upcoming: UpcomingBill[] = committed.items.flatMap((item) => {
    const bill = billById.get(item.billId);
    if (!bill) return [];
    return [
      {
        billId: item.billId,
        name: item.name,
        vendorId: bill.vendorId,
        vendorName: item.vendorName,
        dueDate: item.dueDate,
        daysUntil: item.daysUntil,
        overdue: item.overdue,
        amountCents: item.amountCents,
        isVariable: item.isVariable,
        autopay: item.autopay,
        accountId: bill.accountId,
        fundId: bill.fundId,
        ministryId: bill.ministryId,
        paymentMethod: bill.paymentMethod,
      },
    ];
  });

  return (
    <ExpenseDialogProvider options={options} canWrite={context.canWrite}>
      <div className="flex w-full flex-col gap-8">
        <SectionHeader title="Spending" description={SPENDING_DESCRIPTION} action={<AddExpenseButton />} />
        {!context.canWrite && <ReadOnlyNote />}

        <BillsComingUp
          items={upcoming}
          horizonDays={settings.committedHorizonDays}
          hasAnyBills={bills.some((b) => b.isActive)}
          canWrite={context.canWrite}
        />

        <section aria-labelledby="expenses" className="flex scroll-mt-24 flex-col gap-4">
          <SubsectionHeader
            id="expenses"
            title="Expenses"
            description={EXPENSES_DESCRIPTION}
            action={
              <Link href="/dashboard/finance/spending/vendors" className={buttonVariants({ variant: "outline" })}>
                <Store aria-hidden />
                Vendors
              </Link>
            }
          />
          <MissingReceiptTodo count={list.missingReceiptCount} filters={filters} />
          <ExpenseFilters
            filters={filters}
            accounts={accounts}
            funds={funds}
            vendors={vendors}
            ministries={ministries}
          />
          <ExpenseList data={list} filters={filters} accounts={accounts} funds={funds} canWrite={context.canWrite} />
        </section>
      </div>
    </ExpenseDialogProvider>
  );
}
