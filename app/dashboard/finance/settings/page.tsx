import Link from "next/link";
import { Suspense } from "react";
import { Eye, Settings2 } from "lucide-react";

import { FINANCE_LIABILITY_NOTE, READ_ONLY_NOTE } from "@/components/finance/copy";
import type { AccountOption } from "@/components/finance/fields";
import { BooksForm } from "@/components/finance/settings/books-form";
import { CloseBooks } from "@/components/finance/settings/close-books";
import { FundsManager } from "@/components/finance/settings/funds-manager";
import { HistoryList } from "@/components/finance/settings/history-list";
import { SettingsIntro } from "@/components/finance/settings/intro";
import { LinesManager } from "@/components/finance/settings/lines-manager";
import { MinistriesManager } from "@/components/finance/settings/ministries-manager";
import { PanelHeader } from "@/components/finance/settings/panel";
import { PeopleManager } from "@/components/finance/settings/people-manager";
import { nextMonthToClose } from "@/components/finance/settings/rules";
import {
  HISTORY_COPY,
  PANEL_COPY,
  resolveSettingsSection,
  type SettingsSection,
} from "@/components/finance/settings/sections";
import { SettingsNav } from "@/components/finance/settings/settings-nav";
import { SectionSkeleton } from "@/components/finance/settings/skeletons";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { todayIn } from "@/lib/finance/dates";
import {
  getFinanceContext,
  isSetUp,
  loadBooks,
  loadClosedThrough,
  type FinanceContext,
} from "@/lib/finance/server";
import { loadFinanceHistory, loadFinancePeople } from "@/lib/finance/settings-queries";
import { pageFeatureBlocked } from "@/lib/features/page-gate";

export const metadata = { title: "Finance settings" };

/**
 * Finance settings: how the books are kept, funds, categories & lines,
 * ministries, who can see Finance, and closing each month. Everyone with a
 * finance role can look; only treasurers get controls. One panel at a time,
 * linkable with `?section=`.
 */
export default async function FinanceSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (await pageFeatureBlocked("finance")) return null;
  const params = await searchParams;
  const section = resolveSettingsSection(params.section);
  const context = await getFinanceContext();
  if (!context) {
    return (
      <EmptyState
        icon={Settings2}
        title="Finance settings aren't available to you"
        description="Ask your church admin to give you Finance access."
      />
    );
  }
  const { settings } = await loadBooks(context.churchId);
  if (!isSetUp(settings)) {
    return (
      <EmptyState
        icon={Settings2}
        title="Set up Finance first"
        description="Settings appear here once your books are set up. Setup takes about 15 minutes."
        action={
          <Link href="/dashboard/finance" className={buttonVariants({ size: "lg" })}>
            Go to setup
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <SettingsIntro />
      {!context.canWrite && (
        <p className="flex items-start gap-3 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-[15px] text-foreground">
          <Eye className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          {READ_ONLY_NOTE}
        </p>
      )}
      <SettingsNav active={section} />
      <Suspense key={section} fallback={<SectionSkeleton section={section} />}>
        <SettingsPanel section={section} context={context} />
      </Suspense>
      <p className="border-t border-border pt-5 text-sm text-muted-foreground">{FINANCE_LIABILITY_NOTE}</p>
    </div>
  );
}

async function SettingsPanel({ section, context }: { section: SettingsSection; context: FinanceContext }) {
  const { admin, settings, accounts, funds, ministries } = await loadBooks(context.churchId);
  if (!settings) return null;
  const canWrite = context.canWrite;

  switch (section) {
    case "funds": {
      const options: AccountOption[] = accounts.map((a) => ({
        id: a.id,
        name: a.name,
        parentId: a.parentId,
        type: a.type,
        isCategory: a.isCategory,
        isActive: a.isActive,
      }));
      return <FundsManager funds={funds} accounts={options} canWrite={canWrite} />;
    }
    case "lines":
      return <LinesManager accounts={accounts} canWrite={canWrite} />;
    case "ministries":
      return <MinistriesManager ministries={ministries} canWrite={canWrite} />;
    case "people": {
      // Only treasurers see who else has access (as the database's own rules allow).
      const people = canWrite ? await loadFinancePeople(admin, context.churchId) : null;
      return (
        <PeopleManager
          people={people}
          myRole={context.role}
          canWrite={canWrite}
          isChurchAdmin={context.auth.isAdmin}
        />
      );
    }
    case "close": {
      const today = todayIn(context.timeZone);
      const [closedThrough, history] = await Promise.all([
        loadClosedThrough(admin, context.churchId),
        canWrite ? loadFinanceHistory(admin, context.churchId, 100) : Promise.resolve(null),
      ]);
      const next = nextMonthToClose(closedThrough, settings.booksStartDate, today);
      return (
        <div className="flex flex-col gap-5">
          <PanelHeader title={PANEL_COPY.close.title} description={PANEL_COPY.close.description} />
          <CloseBooks
            closedThrough={closedThrough}
            nextPeriodEnd={next.periodEnd}
            canCloseNext={next.canClose}
            canWrite={canWrite}
          />
          {history && (
            <AdvancedSection title={HISTORY_COPY.title} description={HISTORY_COPY.description}>
              <HistoryList entries={history} timeZone={context.timeZone} />
            </AdvancedSection>
          )}
        </div>
      );
    }
    default:
      return (
        <div className="flex flex-col gap-5">
          <PanelHeader title={PANEL_COPY.books.title} description={PANEL_COPY.books.description} />
          <BooksForm
            canWrite={canWrite}
            today={todayIn(context.timeZone)}
            settings={{
              fiscalYearStartMonth: settings.fiscalYearStartMonth,
              denomination: settings.denomination,
              reconciledThrough: settings.reconciledThrough,
              committedHorizonDays: settings.committedHorizonDays,
              billReminderDays: settings.billReminderDays,
              pastorSeesIndividualGiving: settings.pastorSeesIndividualGiving,
            }}
          />
        </div>
      );
  }
}
