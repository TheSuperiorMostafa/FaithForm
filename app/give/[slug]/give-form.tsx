"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { GivePageHeader } from "@/components/giving/give-page-header";
import {
  giveBtnCta,
  giveBtnPrimary,
  giveLinkAccent,
} from "@/components/giving/give-branded-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isValidHexColor } from "@/lib/giving/branding";
import {
  chargeCentsWithFeeCoverage,
  feeCoverageAmountCents,
} from "@/lib/giving/fees";
import type { GivingFundRow } from "@/types/giving";
import { formatCents } from "@/lib/utils/currency";
import { recurringFirstChargeAt } from "@/lib/giving/recurring-schedule";
import { toYMD } from "@/lib/utils/dates";
import { cn } from "@/lib/utils";
import { DatePicker } from "@/components/ui/date-picker";

const PRESETS = [2500, 5000, 10000, 25000, 50000];

const WEEKDAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

type GiveFormProps = {
  slug: string;
  churchName: string;
  stripeAccountId: string;
  logoUrl: string | null;
  givingPrimaryColor: string | null;
  funds: GivingFundRow[];
  mode?: "public" | "portal";
  lockedEmail?: string;
  lockedName?: string;
  onPaymentSuccess?: () => void;
  /**
   * Preselected gift, in cents. Set when a visitor picked an amount on their
   * church's website before landing here, so the choice they just made is not
   * silently reset to the default.
   */
  initialAmountCents?: number;
  initialRecurring?: boolean;
  timeZone?: string;
  /** Prefills for a signed-in member; unlike `locked*`, they stay editable. */
  initialEmail?: string;
  initialName?: string;
  /**
   * Inside another page (the watch page's Give tab): no page header, the gift
   * is labelled with where it was made, and success stays on the page instead
   * of navigating to the thank-you page. A wallet or bank redirect returns to
   * `returnUrl`.
   */
  embedded?: {
    attribution: { source: "watch"; streamEventId?: string | null; recordingId?: string | null };
    returnUrl: string;
    onSuccess: (gift: { email: string; scheduled: boolean; recurring: boolean }) => void;
  };
};

function CheckoutForm({
  slug,
  isPortal,
  donorEmail,
  onSuccess,
  confirmationType = "payment",
  returnUrl,
}: {
  slug: string;
  isPortal?: boolean;
  donorEmail?: string;
  onSuccess: () => void;
  confirmationType?: "payment" | "setup";
  returnUrl?: string;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;

    setLoading(true);
    setError(null);

    const thankYouUrl = donorEmail
      ? `${window.location.origin}/give/${slug}/thank-you?email=${encodeURIComponent(donorEmail)}${confirmationType === "setup" ? "&scheduled=1" : ""}`
      : `${window.location.origin}/give/${slug}/thank-you${confirmationType === "setup" ? "?scheduled=1" : ""}`;

    const confirm = confirmationType === "setup" ? stripe.confirmSetup.bind(stripe) : stripe.confirmPayment.bind(stripe);
    const { error: submitError } = await confirm({
      elements,
      confirmParams: {
        return_url: returnUrl
          ? returnUrl
          : isPortal
            ? `${window.location.origin}/give/${slug}/portal`
            : thankYouUrl,
      },
      redirect: "if_required",
    });

    setLoading(false);
    if (submitError) {
      setError(submitError.message ?? "Payment failed");
      return;
    }
    onSuccess();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <PaymentElement
        options={{
          wallets: { applePay: "auto", googlePay: "auto" },
        }}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <button type="submit" className={giveBtnCta()} disabled={!stripe || loading}>
        {loading ? "Processing…" : confirmationType === "setup" ? "Save payment method for scheduled gifts" : "Complete gift"}
      </button>
    </form>
  );
}

export function GiveForm({
  slug,
  churchName,
  stripeAccountId,
  logoUrl,
  givingPrimaryColor,
  funds,
  mode = "public",
  lockedEmail,
  lockedName,
  onPaymentSuccess,
  initialAmountCents,
  initialRecurring = false,
  timeZone = "America/New_York",
  initialEmail,
  initialName,
  embedded,
}: GiveFormProps) {
  const router = useRouter();
  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  const isPortal = mode === "portal";

  const defaultFund = funds.find((f) => f.isDefault) ?? funds[0];

  // An incoming amount that is not one of the presets still has to be honoured,
  // so it drops into the custom field rather than being rounded to a preset.
  const presetMatch =
    initialAmountCents && PRESETS.includes(initialAmountCents)
      ? initialAmountCents
      : null;

  const [amountCents, setAmountCents] = useState(presetMatch ?? 5000);
  const [amountMode, setAmountMode] = useState<"preset" | "custom">(
    initialAmountCents && !presetMatch ? "custom" : "preset",
  );
  const [customAmount, setCustomAmount] = useState(
    initialAmountCents && !presetMatch ? (initialAmountCents / 100).toFixed(2) : "",
  );
  const [giftType, setGiftType] = useState<"one_time" | "recurring">(initialRecurring ? "recurring" : "one_time");
  const [interval, setInterval] = useState<"week" | "biweekly" | "month">("month");
  const [billingDayOfMonth, setBillingDayOfMonth] = useState(() => Number(toYMD(new Date(), timeZone).slice(-2)));
  const [startDate, setStartDate] = useState("");
  const [confirmationType, setConfirmationType] = useState<"payment" | "setup">("payment");
  const recurringAttemptRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const [billingDayOfWeek, setBillingDayOfWeek] = useState(() => new Date().getDay());
  const [donorName, setDonorName] = useState(lockedName ?? initialName ?? "");
  const [donorEmail, setDonorEmail] = useState(lockedEmail ?? initialEmail ?? "");
  const [fundId, setFundId] = useState(defaultFund?.id ?? "");
  const [coverFees, setCoverFees] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  // The account the server chose for this gift's fund. Each fund may have its
  // own Stripe account, so Stripe.js is initialised per gift, never per page.
  const [chargeAccountId, setChargeAccountId] = useState(stripeAccountId);
  const [step, setStep] = useState<"amount" | "pay">("amount");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (defaultFund && !fundId) setFundId(defaultFund.id);
  }, [defaultFund, fundId]);

  // One Stripe.js per connected account. Recreating it on every render
  // remounted the payment form whenever a parent re-rendered (the watch page
  // polls its live status), clearing what the donor had typed.
  const stripePromise = useMemo(
    () => (publishableKey ? loadStripe(publishableKey, { stripeAccount: chargeAccountId }) : null),
    [publishableKey, chargeAccountId],
  );

  if (!publishableKey) {
    return (
      <p className="text-sm text-muted-foreground">Giving is not configured.</p>
    );
  }

  const resolvedAmount =
    amountMode === "custom" && customAmount
      ? Math.round(Number.parseFloat(customAmount) * 100)
      : amountCents;

  const feeExtra = coverFees ? feeCoverageAmountCents(resolvedAmount) : 0;
  const chargeAmount = coverFees
    ? chargeCentsWithFeeCoverage(resolvedAmount)
    : resolvedAmount;

  const stripeAppearance =
    givingPrimaryColor && isValidHexColor(givingPrimaryColor)
      ? { theme: "stripe" as const, variables: { colorPrimary: givingPrimaryColor } }
      : { theme: "stripe" as const };

  const startPayment = async () => {
    if (!resolvedAmount || resolvedAmount < 100) {
      setError(amountMode === "custom" ? "Enter an amount of at least $1.00" : "Minimum gift is $1.00");
      return;
    }
    if (!donorName.trim()) {
      setError("Name is required.");
      return;
    }
    if (!isPortal && !donorEmail.trim()) {
      setError("Email is required.");
      return;
    }
    if (!fundId) {
      setError("Please select a fund.");
      return;
    }

    setLoading(true);
    setError(null);

    const endpoint = isPortal
      ? giftType === "one_time"
        ? "/api/give/portal/create-intent"
        : "/api/give/portal/create-subscription"
      : giftType === "one_time"
        ? "/api/give/create-intent"
        : "/api/give/create-subscription";

    const body =
      giftType === "one_time"
        ? {
            slug,
            amountCents: chargeAmount,
            intendedAmountCents: resolvedAmount,
            coverFees,
            ...(isPortal
              ? { donorName: donorName.trim() }
              : {
                  donorEmail: donorEmail.trim(),
                  donorName: donorName.trim(),
                }),
            fundId,
            ...(embedded ? { attribution: embedded.attribution } : {}),
          }
        : {
            slug,
            amountCents: chargeAmount,
            intendedAmountCents: resolvedAmount,
            coverFees,
            interval,
            billingDayOfMonth: interval === "month" ? billingDayOfMonth : undefined,
            billingDayOfWeek: interval !== "month" ? billingDayOfWeek : undefined,
            startDate: startDate || undefined,
            ...(isPortal
              ? { donorName: donorName.trim() }
              : {
                  donorEmail: donorEmail.trim(),
                  donorName: donorName.trim(),
                }),
            fundId,
            ...(embedded ? { attribution: embedded.attribution } : {}),
          };

    try {
    if (giftType === "recurring") {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)));
      const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      // Keep only a digest and attempt id, never donor details, across refreshes.
      try {
        const stored = sessionStorage.getItem(`giving-recurring:${slug}`);
        if (stored) recurringAttemptRef.current = JSON.parse(stored);
      } catch { /* Private browsing can make session storage unavailable. */ }
      if (recurringAttemptRef.current?.fingerprint !== fingerprint) recurringAttemptRef.current = { fingerprint, id: crypto.randomUUID() };
      try { sessionStorage.setItem(`giving-recurring:${slug}`, JSON.stringify(recurringAttemptRef.current)); } catch { /* The in-memory retry guard still applies. */ }
      Object.assign(body, { clientAttemptId: recurringAttemptRef.current.id });
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    setLoading(false);

    if (!res.ok || !data.clientSecret) {
      setError(data.error ?? "Could not start payment");
      return;
    }

    setConfirmationType(data.confirmationType === "setup" ? "setup" : "payment");
    setChargeAccountId(typeof data.stripeAccountId === "string" ? data.stripeAccountId : stripeAccountId);
    setClientSecret(data.clientSecret);
    setStep("pay");
    } catch {
      setError("Could not connect to giving. Please try again; your gift attempt will be reused.");
    } finally { setLoading(false); }
  };

  const handlePaymentSuccess = () => {
    if (giftType === "recurring") {
      try { sessionStorage.removeItem(`giving-recurring:${slug}`); } catch { /* Storage is optional. */ }
      recurringAttemptRef.current = null;
    }
    if (embedded) {
      setStep("amount");
      setClientSecret(null);
      embedded.onSuccess({
        email: donorEmail.trim(),
        scheduled: confirmationType === "setup",
        recurring: giftType === "recurring",
      });
      return;
    }
    if (isPortal && onPaymentSuccess) {
      setStep("amount");
      setClientSecret(null);
      onPaymentSuccess();
      return;
    }
    router.push(
      `/give/${slug}/thank-you?email=${encodeURIComponent(donorEmail.trim())}${confirmationType === "setup" ? "&scheduled=1" : ""}`,
    );
  };

  if (step === "pay" && clientSecret) {
    return (
      <div className="space-y-4">
        {!isPortal && !embedded && (
          <GivePageHeader churchName={churchName} logoUrl={logoUrl} titleAs="h2" />
        )}
        <Elements
          stripe={stripePromise}
          options={{
            clientSecret,
            appearance: stripeAppearance,
          }}
        >
          <CheckoutForm
            slug={slug}
            isPortal={isPortal}
            donorEmail={donorEmail.trim() || undefined}
            onSuccess={handlePaymentSuccess}
            confirmationType={confirmationType}
            returnUrl={embedded?.returnUrl}
          />
        </Elements>
        <Button variant="ghost" type="button" onClick={() => setStep("amount")}>
          ← Change amount
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!isPortal && !embedded && <GivePageHeader churchName={churchName} logoUrl={logoUrl} />}

      <div className="flex gap-2">
        <button
          type="button"
          aria-pressed={giftType === "one_time"}
          className={cn(giveBtnPrimary(giftType === "one_time"), "min-h-11 flex-1 px-4")}
          onClick={() => setGiftType("one_time")}
        >
          One-time
        </button>
        <button
          type="button"
          aria-pressed={giftType === "recurring"}
          className={cn(giveBtnPrimary(giftType === "recurring"), "min-h-11 flex-1 px-4")}
          onClick={() => setGiftType("recurring")}
        >
          Recurring
        </button>
      </div>

      {giftType === "recurring" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={interval === "week"}
            className={cn(giveBtnPrimary(interval === "week"), "min-h-11 px-3 text-sm")}
              onClick={() => setInterval("week")}
            >
              Weekly
            </button>
            <button type="button" aria-pressed={interval === "biweekly"} className={cn(giveBtnPrimary(interval === "biweekly"), "min-h-11 px-3 text-sm")} onClick={() => setInterval("biweekly")}>
              Every 2 weeks
            </button>
            <button
              type="button"
              aria-pressed={interval === "month"}
            className={cn(giveBtnPrimary(interval === "month"), "min-h-11 px-3 text-sm")}
              onClick={() => setInterval("month")}
            >
              Monthly
            </button>
          </div>

          {interval === "month" ? (
            <div className="space-y-2">
              <Label htmlFor="billing-day-month">Gift date each month</Label>
              <select
                id="billing-day-month"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={billingDayOfMonth}
                onChange={(e) => setBillingDayOfMonth(Number.parseInt(e.target.value, 10))}
              >
                {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                  <option key={day} value={day}>
                    {day}
                    {(day % 100 >= 11 && day % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th"} of the month
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="billing-day-week">Gift day</Label>
              <select
                id="billing-day-week"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={billingDayOfWeek}
                onChange={(e) => setBillingDayOfWeek(Number.parseInt(e.target.value, 10))}
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="giving-start-date">Start on or after</Label>
            <DatePicker id="giving-start-date" min={toYMD(new Date(), timeZone)} value={startDate} onChange={setStartDate} clearable placeholder="Today" />
          </div>
          <p className="text-sm text-muted-foreground">
            {(() => {
              try {
                const date = recurringFirstChargeAt({ interval, timeZone, startDate: startDate || undefined, billingDayOfMonth, billingDayOfWeek });
                return date ? `Your first gift is scheduled for ${new Date(date).toLocaleDateString(undefined, { timeZone })}. Save your payment method now; you won't be charged today.` : "Your first gift processes today. Future gifts run on this schedule.";
              } catch { return "Choose a start date within the next year."; }
            })()}
             All dates follow the church’s time zone ({timeZone}).
            {interval === "month" && billingDayOfMonth > 28 ? " In shorter months, gifts run on the last day." : ""}
          </p>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        {PRESETS.map((cents) => (
          <button
            key={cents}
            type="button"
            aria-pressed={amountMode === "preset" && amountCents === cents}
            className={cn(
              giveBtnPrimary(amountMode === "preset" && amountCents === cents),
              "min-h-11 px-3",
            )}
            onClick={() => {
              setAmountCents(cents);
              setAmountMode("preset");
              setCustomAmount("");
            }}
          >
            ${cents / 100}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={amountMode === "custom"}
          className={cn(giveBtnPrimary(amountMode === "custom"), "min-h-11 px-3")}
          onClick={() => {
            setAmountMode("custom");
            setCustomAmount("");
          }}
        >
          Custom
        </button>
      </div>

      {amountMode === "custom" && (
        <Input
          type="number"
          min="1"
          step="0.01"
          placeholder="Enter amount"
          value={customAmount}
          onChange={(e) => setCustomAmount(e.target.value)}
          autoFocus
        />
      )}

      <div className="space-y-2">
        <Label htmlFor="fund">Fund</Label>
        <select
          id="fund"
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={fundId}
          onChange={(e) => setFundId(e.target.value)}
        >
          {funds.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          required
          value={donorName}
          onChange={(e) => setDonorName(e.target.value)}
          autoComplete="name"
        />
      </div>

      {isPortal ? (
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            value={lockedEmail ?? donorEmail}
            readOnly
            className="bg-muted"
          />
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            required
            value={donorEmail}
            onChange={(e) => setDonorEmail(e.target.value)}
            autoComplete="email"
          />
        </div>
      )}

      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
        <input
          type="checkbox"
          className="mt-1"
          checked={coverFees}
          onChange={(e) => setCoverFees(e.target.checked)}
        />
        <span className="text-sm">
          Add {formatCents(feeCoverageAmountCents(resolvedAmount || 0))} to cover
          processing fees so the church receives the full{" "}
          {formatCents(resolvedAmount || 0)}.
        </span>
      </label>

      {coverFees && resolvedAmount >= 100 && (
        <p className="text-sm text-muted-foreground">
          Gift: {formatCents(resolvedAmount)} · Fee coverage:{" "}
          {formatCents(feeExtra)} · Total charge: {formatCents(chargeAmount)}
        </p>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <button
        type="button"
        className={giveBtnCta("h-11 text-base")}
        disabled={loading}
        onClick={startPayment}
      >
        {loading ? "Please wait…" : "Continue to payment"}
      </button>

      {!isPortal && (
        <a
          href={`/give/${slug}/portal`}
          className="mt-4 block rounded-lg border border-border bg-muted/30 p-4 text-center transition-colors hover:bg-muted/50"
        >
          <span className={giveLinkAccent("block text-sm font-semibold")}>
            Donor portal
          </span>
          <span className="mt-1 block text-xs text-muted-foreground">
            Manage recurring gifts, update your card, download statements
          </span>
        </a>
      )}
    </div>
  );
}
