"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveEmailTextSetting } from "@/app/dashboard/settings/notification-actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

const EMAIL_TEXT_SETTING_TITLE = "Text pastors when FaithForm emails them";
const EMAIL_TEXT_SETTING_DESCRIPTION =
  "Every email FaithForm sends one of your pastors is followed by a text to their cell with the link, from FaithForm's number. Each pastor's number is the one they saved under Your mobile number above.";

/** Church-wide choice for its pastors. Admins change it; everyone else sees whether it is on. */
export function EmailTextSettingCard({ initial, canEdit, textsAvailable }: { initial: boolean; canEdit: boolean; textsAvailable: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    startTransition(async () => {
      try {
        const result = await saveEmailTextSetting(next);
        if (!result.ok) {
          toast.error(result.error);
          return;
        }
        setEnabled(result.enabled);
        toast.success(result.enabled ? "Texts are on. Pastors will get a text with the link when FaithForm emails them." : "Texts are off. Pastors will only get FaithForm's emails.");
      } catch {
        toast.error("We couldn't save your texting choice. Please try again.");
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Texts from FaithForm</CardTitle>
        <CardDescription>Between FaithForm and your pastors. Your congregation and volunteers never get these.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-4 rounded-2xl border border-border p-5">
          <div className="flex flex-col gap-1">
            <p id="email-text-setting-label" className="text-[15px] font-semibold">{EMAIL_TEXT_SETTING_TITLE}</p>
            <p id="email-text-setting-description" className="text-[15px] text-muted-foreground">{EMAIL_TEXT_SETTING_DESCRIPTION}</p>
          </div>
          <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <Switch
              checked={enabled}
              disabled={!canEdit || pending}
              onCheckedChange={change}
              aria-labelledby="email-text-setting-label"
              aria-describedby="email-text-setting-description"
            />
          </div>
        </div>
        {!canEdit && <p className="text-sm text-muted-foreground">Only church admins can change this.</p>}
        {!textsAvailable && (
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10" role="status">
            FaithForm&apos;s texting number isn&apos;t set up yet, so these texts can&apos;t be sent for now. Your choice is saved and will start once it is.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
