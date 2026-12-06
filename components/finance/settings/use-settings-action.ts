"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import type { SettingsResult } from "@/app/dashboard/finance/settings/actions";

/**
 * Runs a settings action with a pending state, then names the change in a
 * toast ("Building Fund is now set aside by the board") or shows the error
 * in plain words. Resolves true on success so callers can close a dialog.
 */
export function useSettingsAction() {
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<SettingsResult>, success: string): Promise<boolean> {
    return new Promise((resolve) => {
      startTransition(async () => {
        try {
          const result = await action();
          if (result.ok) {
            toast.success(success);
            resolve(true);
          } else {
            toast.error(result.error);
            resolve(false);
          }
        } catch {
          toast.error("We couldn't save that. Check your connection and try again.");
          resolve(false);
        }
      });
    });
  }

  return { pending, run };
}
