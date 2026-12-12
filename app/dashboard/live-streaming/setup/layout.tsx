import type { ReactNode } from "react";

import { SectionLinkTabs } from "@/components/dashboard/section-link-tabs";
import { SETUP_TABS } from "@/components/live-streaming/live-tabs";

/**
 * Setup is split in two: Live Feed Setup (equipment, recording, YouTube and
 * Facebook) and Watch Page Setup (everything people see on the watch page).
 * The tabs live here, outside each page's loading boundary, so they stay real
 * while either half loads.
 */
export default function StreamSetupLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-8">
      <SectionLinkTabs tabs={SETUP_TABS} label="Setup sections" />
      {children}
    </div>
  );
}
