import {
  CHURCH_SETUP_DESCRIPTION,
  CHURCH_SETUP_EYEBROW,
  CHURCH_SETUP_TITLE,
} from "@/components/onboarding/church-setup-styles";
import { PageHeader } from "@/components/ui/page-header";

/** Static page header for Church Setup, shared by the page and its loading state. */
export function ChurchSetupHeader() {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold uppercase tracking-wide text-primary dark:text-accent">{CHURCH_SETUP_EYEBROW}</p>
      <PageHeader title={CHURCH_SETUP_TITLE} description={CHURCH_SETUP_DESCRIPTION} />
    </div>
  );
}
