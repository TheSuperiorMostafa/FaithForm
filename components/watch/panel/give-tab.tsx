"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink as ExternalLinkIcon, Gift, Smartphone } from "lucide-react";

import { GiveForm } from "@/app/give/[slug]/give-form";
import { EmptyState } from "@/components/ui/empty-state";
import { readableColorText } from "@/lib/branding/color-contrast";
import { givingBrandingStyle, isValidHexColor } from "@/lib/giving/branding";
import { isInFaithFormApp, postToApp } from "@/lib/watch/app-bridge";
import type { WatchPageData } from "@/lib/watch/types";
import type { GivingFundRow } from "@/types/giving";

import { ExternalLink } from "../external-link";
import { primaryButtonClass, secondaryButtonClass } from "./pray-tab";

/** The address a wallet or bank redirect comes back to: this page, Give open, thanked. */
function giftReturnUrl(): string {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  for (const key of [...url.searchParams.keys()]) {
    if (key !== "embed") url.searchParams.delete(key);
  }
  url.searchParams.set("tab", "give");
  url.searchParams.set("gift", "thanks");
  return url.toString();
}

export function GiveTab({
  data,
  inApp,
  thanked,
  failed,
  onDismissThanks,
}: {
  data: WatchPageData;
  inApp: boolean;
  /** Came back from a completed gift (or one just finished here). */
  thanked: boolean;
  /** Came back from a bank or wallet that declined. */
  failed: boolean;
  onDismissThanks: () => void;
}) {
  const { giving, church, member, subject } = data;
  const [doneHere, setDoneHere] = useState<{ scheduled: boolean } | null>(null);
  const [appUnavailable, setAppUnavailable] = useState(false);
  // Null until checked on the client, so the web form never mounts, even for
  // a frame, inside the app's web view.
  const [bridge, setBridge] = useState<boolean | null>(null);
  useEffect(() => setBridge(isInFaithFormApp()), []);
  // Payments never run inside the app's web view: there, giving is the app's.
  const appMode = data.embed === "app" || inApp || bridge === true;

  const brandStyle = useMemo(() => {
    if (giving.kind !== "faithform") return undefined;
    const primary = giving.primaryColor;
    return {
      ...givingBrandingStyle(primary, giving.accentColor),
      "--give-primary-foreground": isValidHexColor(primary)
        ? readableColorText(primary)
        : "var(--primary-foreground)",
    } as React.CSSProperties;
  }, [giving]);

  if (thanked || doneHere) {
    return (
      <div role="status" className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card px-6 py-10 text-center">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-2xl bg-muted text-[var(--watch-accent-ink)]">
          <Gift className="size-6" strokeWidth={1.75} />
        </span>
        <div className="space-y-1.5">
          <h3 className="font-heading text-lg font-semibold">
            {doneHere?.scheduled ? "Your gift is scheduled" : "Thank you for your gift"}
          </h3>
          <p className="text-[15px] leading-relaxed text-muted-foreground">Thank you. A receipt is on its way.</p>
        </div>
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => {
            setDoneHere(null);
            onDismissThanks();
          }}
        >
          Give again
        </button>
      </div>
    );
  }

  if (giving.kind === "none") {
    return (
      <EmptyState
        compact
        icon={Gift}
        title="Online giving isn't set up yet"
        description={`Ask someone at ${church.name} about other ways to give.`}
      />
    );
  }

  if (appMode) {
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1.5">
          <h3 className="font-heading text-lg font-semibold">Give to {church.name}</h3>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Give with your saved details in the FaithForm app.
          </p>
        </div>
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => setAppUnavailable(!postToApp({ type: "give" }))}
        >
          <Smartphone className="size-4" aria-hidden />
          Give in the app
        </button>
        {appUnavailable ? (
          <p role="status" className="text-sm text-muted-foreground">
            Open the Give tab in the app to give.
          </p>
        ) : null}
      </div>
    );
  }

  if (bridge === null) {
    // Checking for the app; reserve the form's first row so nothing jumps.
    return <div aria-hidden className="min-h-[320px]" />;
  }

  if (giving.kind === "external") {
    let host = "";
    try {
      host = new URL(giving.url).host.replace(/^www\./, "");
    } catch {
      host = "";
    }
    return (
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="space-y-1.5">
          <h3 className="font-heading text-lg font-semibold">Support {church.name}</h3>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            Thank you for your generosity. Your gift helps the church serve its community.
          </p>
        </div>
        <ExternalLink href={giving.url} inApp={inApp} className={primaryButtonClass}>
          Give online
          <ExternalLinkIcon className="size-4" aria-hidden />
        </ExternalLink>
        <p className="text-xs text-muted-foreground">
          Opens {host ? `${host} ` : "the church's giving page "}in a new tab. The service keeps playing here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {failed ? (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Your bank didn&apos;t approve that gift, so nothing was charged. You can try again below.
        </p>
      ) : null}
      <div data-give-branded="" style={brandStyle} className="text-foreground">
        <GiveForm
          slug={giving.slug}
          churchName={giving.churchName}
          stripeAccountId={giving.stripeAccountId}
          logoUrl={giving.logoUrl}
          givingPrimaryColor={giving.primaryColor}
          funds={giving.funds as GivingFundRow[]}
          timeZone={church.timeZone}
          initialEmail={member?.email ?? undefined}
          initialName={member?.displayName ?? undefined}
          embedded={{
            attribution: {
              source: "watch",
              streamEventId: subject?.streamEventId ?? null,
              recordingId: subject?.recordingId ?? null,
            },
            returnUrl: giftReturnUrl(),
            onSuccess: (gift) => setDoneHere({ scheduled: gift.scheduled }),
          }}
        />
      </div>
    </div>
  );
}
