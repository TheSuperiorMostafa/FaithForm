"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { SETTINGS_SECTIONS, type SettingsSection } from "@/components/finance/settings/sections";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";

/**
 * Switches the visible settings panel and keeps it in `?section=`, so a link
 * can open straight to Funds or Close the books. A select on narrow screens,
 * where six choices would wrap into a tall block.
 */
export function SettingsNav({ active, static: isStatic = false }: { active: SettingsSection; static?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();

  const go = (section: SettingsSection) => {
    if (isStatic || section === active) return;
    startTransition(() => {
      router.push(`${pathname}?section=${section}`, { scroll: false });
    });
  };

  return (
    <div>
      <label htmlFor="finance-settings-section" className="sr-only">
        Settings section
      </label>
      <Select
        id="finance-settings-section"
        className="lg:hidden"
        value={active}
        onChange={(event) => go(event.target.value as SettingsSection)}
      >
        {SETTINGS_SECTIONS.map((section) => (
          <option key={section.value} value={section.value}>
            {section.label}
          </option>
        ))}
      </Select>
      <SegmentedControl
        label="Settings section"
        className="hidden lg:inline-flex"
        value={active}
        options={SETTINGS_SECTIONS}
        onChange={go}
      />
    </div>
  );
}
