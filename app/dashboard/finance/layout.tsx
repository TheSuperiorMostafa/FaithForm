import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { HandHeart, Settings2 } from "lucide-react";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { SectionLinkTabs } from "@/components/dashboard/section-link-tabs";
import { FINANCE_DESCRIPTION, FINANCE_TABS, FINANCE_TITLE } from "@/components/finance/copy";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { getFinanceContext, isSetUp, loadBooks } from "@/lib/finance/server";

/**
 * Finance holds Giving (its own pages, under its own grant) plus the books:
 * spending, budgets and reports. The header and the four links stay put while
 * each tab loads; before setup there is only the setup page, so no links.
 */
export default function FinanceLayout({ children }: { children: ReactNode }) {
  return (
    <FeatureGate feature="finance">
      <div className="flex w-full flex-col gap-8">
        <Suspense fallback={<FinanceChromeFallback />}>
          <FinanceChrome />
        </Suspense>
        {children}
      </div>
    </FeatureGate>
  );
}

/** Most visits are to set-up books, so the fallback keeps the links in place. */
function FinanceChromeFallback() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={FINANCE_TITLE} description={FINANCE_DESCRIPTION} />
      <SectionLinkTabs tabs={FINANCE_TABS} label="Finance" />
    </div>
  );
}

async function FinanceChrome() {
  const context = await getFinanceContext();
  let ready = false;
  if (context) {
    try {
      ready = isSetUp((await loadBooks(context.churchId)).settings);
    } catch {
      ready = false;
    }
  }
  const canSeeGiving = Boolean(
    context && (context.auth.isAdmin || context.auth.featurePermissions.includes("giving")),
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={FINANCE_TITLE}
        description={FINANCE_DESCRIPTION}
        secondary={
          ready ? (
            <>
              {canSeeGiving && (
                <Link href="/dashboard/giving" className={buttonVariants({ variant: "outline", size: "lg" })}>
                  <HandHeart className="size-5" aria-hidden />
                  Giving
                </Link>
              )}
              <Link href="/dashboard/finance/settings" className={buttonVariants({ variant: "outline", size: "lg" })}>
                <Settings2 className="size-5" aria-hidden />
                Settings
              </Link>
            </>
          ) : undefined
        }
      />
      {ready && <SectionLinkTabs tabs={FINANCE_TABS} label="Finance" />}
    </div>
  );
}
