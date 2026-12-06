import { FINANCE_LIABILITY_NOTE } from "@/components/finance/copy";
import { SettingsIntro } from "@/components/finance/settings/intro";
import { DEFAULT_SETTINGS_SECTION } from "@/components/finance/settings/sections";
import { SettingsNav } from "@/components/finance/settings/settings-nav";
import { SectionSkeleton } from "@/components/finance/settings/skeletons";
import { SkeletonContainer } from "@/components/ui/skeleton";

/**
 * Mirrors `page.tsx` under the Finance header and tabs (the layout draws
 * those): the settings heading, the section switcher, the default panel
 * ("Your books") and the liability note. Only data shimmers.
 */
export default function FinanceSettingsLoading() {
  return (
    <SkeletonContainer className="flex w-full flex-col gap-6" label="Finance settings">
      <SettingsIntro />
      <SettingsNav active={DEFAULT_SETTINGS_SECTION} static />
      <SectionSkeleton section={DEFAULT_SETTINGS_SECTION} bare />
      <p className="border-t border-border pt-5 text-sm text-muted-foreground">{FINANCE_LIABILITY_NOTE}</p>
    </SkeletonContainer>
  );
}
