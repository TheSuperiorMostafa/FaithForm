"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { resolvePlatformAlertAction } from "@/app/admin/platform-alert-actions";
import { formatDateTime } from "@/components/admin/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { platformAlertLabel, type PlatformAlert } from "@/lib/operations/platform-alert-kinds";

/**
 * Open failure alerts for the FaithForm team: on the Support queue (every
 * church) and on one church's Alerts tab. Each row has a labelled
 * "Mark resolved" action; detector alerts also close on their own once the
 * problem is gone.
 */
export function PlatformAlertsList({
  alerts,
  showChurch,
  title = "Open alerts",
  description = "Problems FaithForm noticed before a church had to tell us.",
}: {
  alerts: PlatformAlert[];
  showChurch: boolean;
  title?: string;
  description?: string;
}) {
  const [resolved, setResolved] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const visible = alerts.filter((alert) => !resolved.has(alert.id));

  function resolve(id: string) {
    setError(null);
    setPendingId(id);
    startTransition(async () => {
      const result = await resolvePlatformAlertAction(id);
      setPendingId(null);
      if (result.ok) setResolved((prev) => new Set(prev).add(id));
      else setError(result.error);
    });
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-1 border-b border-border p-4">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          {title}
          {visible.length > 0 ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              {visible.length}
            </span>
          ) : null}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {visible.length === 0 ? (
        <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> No open alerts.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {visible.map((alert) => (
            <li key={alert.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 gap-3">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden />
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {platformAlertLabel(alert.kind)}
                    {showChurch && alert.churchName ? (
                      <>
                        {" · "}
                        {alert.churchId ? (
                          <Link href={`/admin/churches/${alert.churchId}?tab=alerts`} className="underline underline-offset-2 hover:text-accent">
                            {alert.churchName}
                          </Link>
                        ) : alert.churchName}
                      </>
                    ) : null}
                  </p>
                  <p className="font-medium text-foreground">
                    {alert.href ? (
                      <Link href={alert.href} className="hover:text-accent">{alert.title}</Link>
                    ) : alert.title}
                  </p>
                  {alert.detail ? <p className="text-sm text-muted-foreground">{alert.detail}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    First seen {formatDateTime(alert.firstSeenAt)}
                    {alert.occurrences > 1 ? ` · last seen ${formatDateTime(alert.lastSeenAt)} · ${alert.occurrences} checks` : ""}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                disabled={pendingId === alert.id}
                onClick={() => resolve(alert.id)}
              >
                {pendingId === alert.id ? "Saving…" : "Mark resolved"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error ? <p role="alert" className="border-t border-border p-4 text-sm text-destructive">{error}</p> : null}
    </Card>
  );
}
