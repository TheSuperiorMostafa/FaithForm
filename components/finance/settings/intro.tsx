import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/page-header";

export const SETTINGS_DESCRIPTION =
  "How your books are kept, your funds and lines, who can see Finance, and closing each month.";

/** "Finance settings" heading with the way back to the Overview. Static: the loading state draws it too. */
export function SettingsIntro() {
  return (
    <SectionHeader
      title="Finance settings"
      description={SETTINGS_DESCRIPTION}
      action={
        <Link href="/dashboard/finance" className={buttonVariants({ variant: "outline" })}>
          <ArrowLeft className="size-5" aria-hidden />
          Back to Overview
        </Link>
      }
    />
  );
}
