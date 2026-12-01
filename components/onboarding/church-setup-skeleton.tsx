import { CalendarCheck, Phone } from "lucide-react";

import {
  CHURCH_SETUP_PROGRESS_LABEL,
  SETUP_CARD_CLASS,
  SETUP_MEETING_DESCRIPTION,
  SETUP_MEETING_TITLE,
  setupActionsClass,
  setupMeetingActionsClass,
  setupMeetingClass,
  setupRowClass,
} from "@/components/onboarding/church-setup-styles";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton, SkeletonContainer } from "@/components/ui/skeleton";
import { CHURCH_SETUP_ITEMS } from "@/lib/onboarding/church-setup-checklist";
import { SUPPORT_PHONE_DISPLAY } from "@/lib/support/contact";

/**
 * The checklist card while the church's data loads. Every title, description,
 * heading and the meeting card are real text; only each row's state, its
 * actions and the progress count shimmer.
 */
export function ChurchSetupChecklistSkeleton() {
  return (
    <SkeletonContainer label="Church setup">
      <Card className={SETUP_CARD_CLASS}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-base text-muted-foreground">{CHURCH_SETUP_PROGRESS_LABEL}</p>
          <Skeleton className="h-7 w-36" />
        </div>
        <Skeleton className="mt-3 h-3 w-full rounded-full" />

        <ul className="mt-4 divide-y divide-border" aria-hidden>
          {CHURCH_SETUP_ITEMS.map((item) => (
            <li key={item.key} className={setupRowClass("page")}>
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <Skeleton className="mt-0.5 size-7 shrink-0 rounded-full" />
                <div className="min-w-0">
                  <p className="text-base font-semibold text-foreground">{item.title}</p>
                  <p className="text-[15px] text-muted-foreground">{item.description}</p>
                </div>
              </div>
              <div className={setupActionsClass("page")}>
                <Skeleton className="h-11 w-28 rounded-[10px]" />
              </div>
            </li>
          ))}
        </ul>

        <section className={setupMeetingClass("page")}>
          <div className="flex items-start gap-3">
            <CalendarCheck className="mt-0.5 size-7 shrink-0 text-primary dark:text-accent" strokeWidth={1.75} aria-hidden />
            <div>
              <h2 className="text-lg font-bold text-foreground">{SETUP_MEETING_TITLE}</h2>
              <p className="text-[15px] text-muted-foreground">{SETUP_MEETING_DESCRIPTION}</p>
            </div>
          </div>
          <div className={setupMeetingActionsClass("page")} aria-hidden>
            <span className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Phone className="size-4" />
              Call or text {SUPPORT_PHONE_DISPLAY}
            </span>
            <span className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Message our team
            </span>
          </div>
        </section>
      </Card>
    </SkeletonContainer>
  );
}
