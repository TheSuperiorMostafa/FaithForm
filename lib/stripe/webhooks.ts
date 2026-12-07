import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { upsertGivingDonor } from "@/lib/giving/donors";
import { sendFailedPaymentEmail } from "@/lib/email/giving";
import { isChurchFeatureEmailEnabled } from "@/lib/features/access";
import {
  markChurchDeauthorized,
  syncChurchFromStripeAccount,
} from "@/lib/stripe/connect";
import { churchForStripeAccount } from "@/lib/giving/stripe-accounts";
import { alertChurchAdminsAboutAccount } from "@/lib/giving/fund-account-alerts";
import { getStripe } from "@/lib/stripe/client";
import { stripeChargeFees } from "@/lib/stripe/gift-fees";
import {
  fetchInvoicePaymentIntentId,
  invoicePaymentIntentId,
  invoiceSubscriptionId,
} from "@/lib/stripe/invoice-shape";
import type { DonationStatus, GiftType, SubscriptionStatus } from "@/types/giving";
import { deliverDonationReceipt } from "@/lib/stripe/receipt-delivery";
import {
  claimStripeEvent,
  completeStripeEvent,
  safeStripeFailure,
  stripeRetryAt,
} from "@/lib/stripe/webhook-state";

/**
 * The church that owns the connected account an event came from — its primary
 * account or one of its fund accounts. Metadata may only confirm the owner,
 * never choose it.
 */
async function churchIdForStripeAccount(
  stripeAccountId: string | undefined,
  metadataChurchId?: string | null,
): Promise<string | null> {
  const owner = await churchForStripeAccount(stripeAccountId);
  if (!owner) return null;
  if (metadataChurchId && metadataChurchId !== owner.churchId) return null;
  return owner.churchId;
}

async function resolveDonorId(params: {
  churchId: string;
  donorEmail?: string | null;
  donorName?: string | null;
  metadataDonorId?: string | null;
}): Promise<string | null> {
  if (params.metadataDonorId) {
    const admin = createAdminClient();
    const { data: donor } = await admin
      .from("giving_donors")
      .select("id")
      .eq("id", params.metadataDonorId)
      .eq("church_id", params.churchId)
      .maybeSingle();
    if (donor?.id) return donor.id as string;
  }
  if (!params.donorEmail) return null;
  const { donorId } = await upsertGivingDonor({
    churchId: params.churchId,
    email: params.donorEmail,
    name: params.donorName ?? "",
  });
  return donorId;
}

/** Columns an update leaves alone rather than clear; see `upsertDonation`. */
const NEVER_CLEARED_ON_UPDATE = [
  "stripe_payment_intent_id",
  "stripe_charge_id",
  "stripe_invoice_id",
  "stripe_subscription_id",
  "donor_name",
  "donor_email",
  "fund_designation",
  "fund_id",
  "donor_id",
  "intended_amount_cents",
  "stripe_fee_cents",
  "net_amount_cents",
  "stripe_object_key",
  "stripe_account_id",
] as const;

/**
 * The watch page tags its gifts (`faithform_source: "watch"`) so a church can
 * see online-service giving on its own line. Ids are kept only when they are
 * well-formed, since metadata is copied from Stripe as text.
 */
function watchAttribution(meta: Stripe.Metadata | null | undefined): Record<string, string> | null {
  if (meta?.faithform_source !== "watch") return null;
  const uuid = /^[0-9a-f-]{36}$/i;
  const attribution: Record<string, string> = { source: "watch" };
  if (meta.watch_stream_event_id && uuid.test(meta.watch_stream_event_id)) {
    attribution.stream_event_id = meta.watch_stream_event_id;
  }
  if (meta.watch_recording_id && uuid.test(meta.watch_recording_id)) {
    attribution.recording_id = meta.watch_recording_id;
  }
  return attribution;
}

async function upsertDonation(params: {
  churchId: string;
  amountCents: number;
  currency: string;
  status: DonationStatus;
  giftType: GiftType;
  stripePaymentIntentId?: string | null;
  stripeChargeId?: string | null;
  stripeInvoiceId?: string | null;
  stripeSubscriptionId?: string | null;
  donorName?: string | null;
  donorEmail?: string | null;
  fundDesignation?: string | null;
  fundId?: string | null;
  donorId?: string | null;
  intendedAmountCents?: number | null;
  feeCovered?: boolean;
  stripeFeeCents?: number | null;
  netAmountCents?: number | null;
  /** The connected account that took the money. */
  stripeAccountId?: string | null;
  stripeEventCreatedAt: string;
  /**
   * Where the gift was made, when that is somewhere other than the give
   * page: `{ source: "watch", ... }` for a gift from the watch page. Written
   * only when known, so an event without it never erases it.
   */
  attribution?: Record<string, string> | null;
}): Promise<string | null> {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  let donorId: string | null = null;
  if (params.donorId || params.donorEmail) {
    donorId = await resolveDonorId({
      churchId: params.churchId,
      donorEmail: params.donorEmail,
      donorName: params.donorName,
      metadataDonorId: params.donorId,
    });
  }

  let fundId = params.fundId ?? null;
  if (fundId) {
    const { data: fund } = await admin
      .from("giving_funds")
      .select("id")
      .eq("id", fundId)
      .eq("church_id", params.churchId)
      .maybeSingle();
    if (!fund?.id) fundId = null;
  }

  const row = {
    church_id: params.churchId,
    amount_cents: params.amountCents,
    currency: params.currency,
    status: params.status,
    gift_type: params.giftType,
    stripe_payment_intent_id: params.stripePaymentIntentId ?? null,
    stripe_charge_id: params.stripeChargeId ?? null,
    stripe_invoice_id: params.stripeInvoiceId ?? null,
    stripe_subscription_id: params.stripeSubscriptionId ?? null,
    donor_name: params.donorName ?? null,
    donor_email: params.donorEmail ?? null,
    fund_designation: params.fundDesignation ?? null,
    fund_id: fundId,
    donor_id: donorId,
    intended_amount_cents: params.intendedAmountCents ?? null,
    fee_covered: params.feeCovered ?? false,
    stripe_fee_cents: params.stripeFeeCents ?? null,
    net_amount_cents: params.netAmountCents ?? null,
    stripe_account_id: params.stripeAccountId ?? null,
    stripe_event_created_at: params.stripeEventCreatedAt,
    ...(params.attribution ? { metadata: params.attribution } : {}),
    stripe_object_key: params.stripePaymentIntentId
      ? `payment_intent:${params.stripePaymentIntentId}`
      : params.stripeInvoiceId
        ? `invoice:${params.stripeInvoiceId}`
        : null,
    updated_at: now,
  };

  // What an *update* may write. A renewal's payment event carries no metadata,
  // and its invoice event usually carries the same timestamp, so whichever is
  // handled second wins the `lte` guard. Writing the row whole let a payment
  // event erase the donor, fund, invoice and subscription the invoice event
  // had just filled in — and the gift fell off the donor's year-end statement.
  // A known value is never replaced with nothing, and a payment event that
  // knows nothing of a subscription cannot relabel a recurring gift one-time.
  const updateRow: Partial<typeof row> = { ...row };
  for (const key of NEVER_CLEARED_ON_UPDATE) {
    if (updateRow[key] === null) delete updateRow[key];
  }
  if (params.feeCovered === undefined) delete updateRow.fee_covered;
  if (params.giftType === "one_time" && !params.stripeInvoiceId && !params.stripeSubscriptionId) {
    delete updateRow.gift_type;
  }

  if (params.stripePaymentIntentId) {
    const { data: existing } = await admin
      .from("giving_donations")
      .select("id")
      .eq("church_id", params.churchId)
      .eq("stripe_payment_intent_id", params.stripePaymentIntentId)
      .maybeSingle();

    if (existing?.id) {
      const { error: updateError } = await admin
        .from("giving_donations")
        .update(updateRow)
        .eq("id", existing.id)
        .or(
          `stripe_event_created_at.is.null,stripe_event_created_at.lte.${params.stripeEventCreatedAt}`,
        );
      if (updateError) throw new Error("donation_reconciliation_failed");
      return existing.id as string;
    }
  }

  if (params.stripeInvoiceId) {
    const { data: existing } = await admin
      .from("giving_donations")
      .select("id")
      .eq("church_id", params.churchId)
      .eq("stripe_invoice_id", params.stripeInvoiceId)
      .maybeSingle();

    if (existing?.id) {
      const { error: updateError } = await admin
        .from("giving_donations")
        .update(updateRow)
        .eq("id", existing.id)
        .or(
          `stripe_event_created_at.is.null,stripe_event_created_at.lte.${params.stripeEventCreatedAt}`,
        );
      if (updateError) throw new Error("donation_reconciliation_failed");
      return existing.id as string;
    }
  }

  const { data: inserted, error: insertError } = await admin
    .from("giving_donations")
    .insert(row)
    .select("id")
    .maybeSingle();

  if (insertError?.code === "23505" && row.stripe_object_key) {
    const { data: raced } = await admin
      .from("giving_donations")
      .select("id")
      .eq("church_id", params.churchId)
      .eq("stripe_object_key", row.stripe_object_key)
      .maybeSingle();
    if (raced?.id) {
      const { error: updateError } = await admin
        .from("giving_donations")
        .update(updateRow)
        .eq("id", raced.id)
        .eq("church_id", params.churchId)
        .or(
          `stripe_event_created_at.is.null,stripe_event_created_at.lte.${params.stripeEventCreatedAt}`,
        );
      if (updateError) throw new Error("donation_reconciliation_failed");
      return raced.id as string;
    }
  }
  if (insertError) throw new Error("donation_reconciliation_failed");

  return (inserted?.id as string | undefined) ?? null;
}

async function maybeSendDonationReceipt(
  donationId: string | null,
  status: DonationStatus,
): Promise<void> {
  if (status === "succeeded" && donationId) {
    await deliverDonationReceipt(donationId);
  }
}

async function upsertSubscription(params: {
  churchId: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  amountCents: number;
  currency: string;
  interval: string;
  status: SubscriptionStatus;
  donorName?: string | null;
  donorEmail?: string | null;
  fundDesignation?: string | null;
  fundId?: string | null;
  donorId?: string | null;
  pausedAt?: string | null;
  stripeAccountId?: string | null;
  stripeEventCreatedAt: string;
}) {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  let donorId: string | null = null;
  if (params.donorId || params.donorEmail) {
    donorId = await resolveDonorId({
      churchId: params.churchId,
      donorEmail: params.donorEmail,
      donorName: params.donorName,
      metadataDonorId: params.donorId,
    });
  }

  let fundId = params.fundId ?? null;
  if (fundId) {
    const { data: fund } = await admin
      .from("giving_funds")
      .select("id")
      .eq("id", fundId)
      .eq("church_id", params.churchId)
      .maybeSingle();
    if (!fund?.id) fundId = null;
  }

  const { data: existing } = await admin
    .from("giving_subscriptions")
    .select("id")
    .eq("church_id", params.churchId)
    .eq("stripe_subscription_id", params.stripeSubscriptionId)
    .maybeSingle();

  const row = {
    church_id: params.churchId,
    stripe_subscription_id: params.stripeSubscriptionId,
    stripe_customer_id: params.stripeCustomerId,
    amount_cents: params.amountCents,
    currency: params.currency,
    interval: params.interval,
    status: params.status,
    donor_name: params.donorName ?? null,
    donor_email: params.donorEmail ?? null,
    fund_designation: params.fundDesignation ?? null,
    fund_id: fundId,
    donor_id: donorId,
    paused_at: params.pausedAt ?? null,
    ...(params.stripeAccountId ? { stripe_account_id: params.stripeAccountId } : {}),
    updated_at: now,
    stripe_event_created_at: params.stripeEventCreatedAt,
  };

  if (existing?.id) {
    const { error: updateError } = await admin
      .from("giving_subscriptions")
      .update(row)
      .eq("id", existing.id)
      .or(
        `stripe_event_created_at.is.null,stripe_event_created_at.lte.${params.stripeEventCreatedAt}`,
      );
    if (updateError) throw new Error("subscription_reconciliation_failed");
  } else {
    const { error: insertError } = await admin
      .from("giving_subscriptions")
      .insert(row);
    if (insertError?.code === "23505") {
      const { error: updateError } = await admin
        .from("giving_subscriptions")
        .update(row)
        .eq("church_id", params.churchId)
        .eq("stripe_subscription_id", params.stripeSubscriptionId)
        .or(
          `stripe_event_created_at.is.null,stripe_event_created_at.lte.${params.stripeEventCreatedAt}`,
        );
      if (updateError) throw new Error("subscription_reconciliation_failed");
    } else if (insertError) {
      throw new Error("subscription_reconciliation_failed");
    }
  }
}

function mapSubscriptionStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  const allowed: SubscriptionStatus[] = [
    "active",
    "past_due",
    "canceled",
    "incomplete",
    "incomplete_expired",
    "paused",
    "trialing",
    "unpaid",
  ];
  return allowed.includes(status as SubscriptionStatus)
    ? (status as SubscriptionStatus)
    : "active";
}

function metaFundId(meta: Stripe.Metadata | null | undefined): string | null {
  return meta?.fund_id || null;
}

function parseFeeCoverage(meta: Stripe.Metadata | null | undefined): boolean | undefined {
  if (meta?.cover_fees === "true") return true;
  if (meta?.cover_fees === "false") return false;
  return undefined;
}

function parseIntendedCents(meta: Stripe.Metadata | null | undefined): number | null {
  const raw = meta?.intended_amount_cents;
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * The amount a receipt may state: what the donor meant to give, never more
 * than Stripe actually took.
 *
 * `intended_amount_cents` reaches metadata from the give form, so it is only
 * trusted as the smaller figure — the gift before the fees a donor chose to
 * cover. Anything above the charge is not a gift that happened: it is a
 * browser that asked for a $1 charge and a $10,000,000 tax receipt, or a
 * recurring gift whose amount was lowered after its metadata was written.
 */
export function receiptAmountCents(
  meta: Stripe.Metadata | null | undefined,
  chargedCents: number,
): number {
  const intended = parseIntendedCents(meta);
  if (intended === null || intended <= 0 || intended > chargedCents) return chargedCents;
  return intended;
}

async function handlePaymentIntent(
  pi: Stripe.PaymentIntent,
  status: DonationStatus,
  connectedAccount?: string,
  eventCreated = 0,
) {
  const churchId = await churchIdForStripeAccount(
    connectedAccount,
    pi.metadata?.church_id,
  );
  if (!churchId) return;

  const giftType =
    pi.metadata?.gift_type === "recurring" ? "recurring" : "one_time";

  const donorEmail = pi.receipt_email ?? pi.metadata?.donor_email ?? null;
  const donorName = pi.metadata?.donor_name || null;

  const chargeId = status === "succeeded" && pi.latest_charge
    ? typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge.id
    : null;
  let fees: ReturnType<typeof stripeChargeFees> = null;
  if (chargeId && connectedAccount) {
    try {
      const charge = await getStripe().charges.retrieve(
        chargeId,
        { expand: ["balance_transaction"] },
        { stripeAccount: connectedAccount },
      );
      fees = stripeChargeFees(charge, pi.currency, pi.amount);
    } catch {
      // The scheduled sweep retries fees independently of payment confirmation.
    }
  }

  const donationId = await upsertDonation({
    churchId,
    amountCents: pi.amount,
    currency: pi.currency,
    status,
    giftType,
    stripePaymentIntentId: pi.id,
    stripeChargeId: chargeId,
    donorName,
    donorEmail,
    fundDesignation: pi.metadata?.fund_name || pi.metadata?.fund_designation || null,
    fundId: metaFundId(pi.metadata),
    donorId: pi.metadata?.donor_id || null,
    intendedAmountCents: pi.metadata?.intended_amount_cents ? receiptAmountCents(pi.metadata, pi.amount) : null,
    feeCovered: parseFeeCoverage(pi.metadata),
    stripeFeeCents: fees?.stripe_fee_cents,
    netAmountCents: fees?.net_amount_cents,
    stripeAccountId: connectedAccount ?? null,
    stripeEventCreatedAt: new Date(eventCreated * 1000).toISOString(),
    attribution: watchAttribution(pi.metadata),
  });

  await maybeSendDonationReceipt(donationId, status);
  await projectFaithFormAttempt(pi, status, donationId, eventCreated, churchId);
}

/**
 * Copies this webhook's conclusion onto a FaithForm donation attempt.
 *
 * **This is the only thing that makes a phone show a receipt.** The native
 * payment sheet's own success callback writes nothing anywhere: it reports that
 * an SDK finished, which is not the same as money having moved, and treating it
 * as authoritative is the mistake this whole path exists to avoid.
 *
 * A failed projection must retry the webhook. Status polling reads the attempt's
 * stored donation link and cannot repair a missing projection. Replaying the
 * event reuses the donation and the receipt's existing delivery key.
 */
async function projectFaithFormAttempt(
  pi: Stripe.PaymentIntent,
  status: DonationStatus,
  donationId: string | null,
  eventCreated: number,
  churchId: string,
): Promise<void> {
  const attemptId = pi.metadata?.faithform_attempt_id;
  if (!attemptId) return;

  const admin = createAdminClient();
  const attemptStatus =
    status === "succeeded" ? "succeeded" : status === "failed" ? "failed" : "processing";

  const { error: projectionError } = await admin.rpc("project_giving_attempt_state", {
    p_payment_intent_id: pi.id,
    p_status: attemptStatus,
    p_donation_id: donationId,
    p_event_at: new Date(eventCreated * 1000).toISOString(),
  });
  if (projectionError) throw new Error("giving_attempt_projection_failed");

  // Bind the account to the church's donor, on a *succeeded* gift only.
  //
  // Never by matching an email: `giving_donors` is keyed `(church_id, email)`,
  // and two people who share an inbox would otherwise see each other's giving
  // history the moment one of them signed in. The link is written because this
  // account demonstrably gave, and `link_giving_donor` keeps the first one.
  const accountId = pi.metadata?.faithform_account_id;
  if (status !== "succeeded" || !accountId || !donationId) return;

  try {
    const { data: donation } = await admin
      .from("giving_donations")
      .select("donor_id")
      .eq("id", donationId)
      .eq("church_id", churchId)
      .maybeSingle();

    const donorId = (donation?.donor_id as string | null) ?? null;
    if (!donorId) return;

    await admin.rpc("link_giving_donor", {
      p_account_id: accountId,
      p_church_id: churchId,
      p_donor_id: donorId,
    });
  } catch {
    /* the link is a convenience; a gift is recorded either way */
  }
}

/**
 * Projects an attempt state that is only known by charge id.
 *
 * Disputes name a charge, not a payment intent, so the donation row is the
 * bridge. The church predicate is on the read, so a charge id from another
 * church resolves to nothing.
 */
async function projectAttemptFromCharge(
  chargeId: string,
  churchId: string,
  status: string,
  eventAt: string,
): Promise<void> {
  const admin = createAdminClient();
  const { data, error: readError } = await admin
    .from("giving_donations")
    .select("stripe_payment_intent_id")
    .eq("church_id", churchId)
    .eq("stripe_charge_id", chargeId)
    .maybeSingle();
  if (readError) throw new Error("giving_attempt_lookup_failed");

  const intentId = (data?.stripe_payment_intent_id as string | null) ?? null;
  if (!intentId) return;

  const { error: projectionError } = await admin.rpc("project_giving_attempt_state", {
    p_payment_intent_id: intentId,
    p_status: status,
    p_donation_id: null,
    p_event_at: eventAt,
  });
  if (projectionError) throw new Error("giving_attempt_projection_failed");
}

async function handleSubscription(
  sub: Stripe.Subscription,
  connectedAccount?: string,
  eventCreated = 0,
) {
  const churchId = await churchIdForStripeAccount(
    connectedAccount,
    sub.metadata?.church_id,
  );
  if (!churchId) return;

  const item = sub.items.data[0];
  const amountCents = item?.price?.unit_amount ?? 0;
  const interval = item?.price?.recurring?.interval === "week" && item.price.recurring.interval_count === 2
    ? "biweekly" : item?.price?.recurring?.interval ?? "month";
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? "";

  let donorEmail: string | null = sub.metadata?.donor_email ?? null;
  let donorName: string | null = sub.metadata?.donor_name ?? null;

  if (connectedAccount && customerId) {
    try {
      const stripe = getStripe();
      const customer = await stripe.customers.retrieve(
        customerId,
        {},
        { stripeAccount: connectedAccount },
      );
      if (!("deleted" in customer && customer.deleted)) {
        donorEmail = donorEmail ?? customer.email ?? null;
        donorName = donorName ?? customer.name ?? null;
      }
    } catch {
      /* ignore */
    }
  }

  const pausedAt =
    sub.pause_collection?.behavior != null
      ? new Date().toISOString()
      : null;

  await upsertSubscription({
    churchId,
    stripeSubscriptionId: sub.id,
    stripeCustomerId: customerId,
    amountCents,
    currency: sub.currency,
    interval,
    status: mapSubscriptionStatus(sub.status),
    donorName,
    donorEmail,
    fundDesignation: sub.metadata?.fund_name || sub.metadata?.fund_designation || null,
    fundId: metaFundId(sub.metadata),
    donorId: sub.metadata?.donor_id || null,
    pausedAt,
    stripeAccountId: connectedAccount ?? null,
    stripeEventCreatedAt: new Date(eventCreated * 1000).toISOString(),
  });
}

async function handleInvoice(
  invoice: Stripe.Invoice,
  succeeded: boolean,
  connectedAccount?: string,
  eventCreated = 0,
) {
  const churchId = await churchIdForStripeAccount(
    connectedAccount,
    invoice.metadata?.church_id,
  );
  if (!churchId) return;

  // Trial/setup invoices move no money and must never become donations or receipts.
  if ((invoice.amount_paid || invoice.amount_due) <= 0) return;

  // Read from either API version's shape: the endpoint that delivered this
  // event may be pinned older or newer than the SDK. See invoice-shape.ts.
  const subId = invoiceSubscriptionId(invoice);

  let donorName: string | null = null;
  let donorEmail: string | null = invoice.customer_email;
  let fundId: string | null = null;
  let fundDesignation: string | null = null;
  let donorId: string | null = null;
  const invoiceSubscriptionMeta = invoice.parent?.subscription_details?.metadata ??
    (invoice as Stripe.Invoice & { subscription_details?: { metadata?: Stripe.Metadata | null } }).subscription_details?.metadata;
  let feeCovered = parseFeeCoverage(invoiceSubscriptionMeta);
  // Only the gift that started a recurring plan counts as given during the
  // service; later renewals are ordinary recurring gifts.
  let attribution =
    invoice.billing_reason === "subscription_create" ? watchAttribution(invoiceSubscriptionMeta) : null;
  let intendedAmountCents = invoiceSubscriptionMeta?.intended_amount_cents
    ? receiptAmountCents(invoiceSubscriptionMeta, invoice.amount_paid || invoice.amount_due)
    : null;

  if (subId && connectedAccount) {
    try {
      const stripe = getStripe();
      const sub = await stripe.subscriptions.retrieve(
        subId,
        {},
        { stripeAccount: connectedAccount },
      );
      donorName = sub.metadata?.donor_name ?? null;
      donorEmail = donorEmail ?? sub.metadata?.donor_email ?? null;
      fundId = metaFundId(sub.metadata);
      fundDesignation =
        sub.metadata?.fund_name || sub.metadata?.fund_designation || null;
      donorId = sub.metadata?.donor_id ?? null;
      feeCovered ??= parseFeeCoverage(sub.metadata);
      if (invoice.billing_reason === "subscription_create") {
        attribution ??= watchAttribution(sub.metadata);
      }
      intendedAmountCents ??= receiptAmountCents(
        sub.metadata,
        invoice.amount_paid || invoice.amount_due,
      );
    } catch {
      /* ignore */
    }
  }

  // The payment intent is what ties this invoice to the row its own
  // payment_intent.* event wrote. An old-shape payload names it; a basil-or-
  // later one never does (`payments` is includable, and webhooks don't
  // include), so ask Stripe. A failed lookup throws and the event is retried:
  // guessing "none" would record a second donation for the same money.
  const piId =
    invoicePaymentIntentId(invoice) ??
    (connectedAccount
      ? await fetchInvoicePaymentIntentId(getStripe(), invoice.id, connectedAccount)
      : null);

  const amountCents = invoice.amount_paid || invoice.amount_due;
  const giftType = subId ? "recurring" : "one_time";
  const status = succeeded ? "succeeded" : "failed";

  const donationId = await upsertDonation({
    churchId,
    amountCents,
    currency: invoice.currency,
    status,
    giftType,
    stripePaymentIntentId: piId,
    stripeInvoiceId: invoice.id,
    stripeSubscriptionId: subId,
    donorEmail,
    donorName,
    fundId,
    fundDesignation,
    donorId,
    intendedAmountCents,
    feeCovered,
    stripeAccountId: connectedAccount ?? null,
    stripeEventCreatedAt: new Date(eventCreated * 1000).toISOString(),
    attribution,
  });

  await maybeSendDonationReceipt(donationId, status);

  if (
    !succeeded &&
    subId &&
    donorEmail &&
    connectedAccount &&
    // Giving's emails switched off in the control center: the failure is still
    // recorded above, and the donor portal still shows it. Only the email stops.
    (await isChurchFeatureEmailEnabled(churchId, "giving"))
  ) {
    const admin = createAdminClient();
    const { data: church } = await admin
      .from("churches")
      .select("name, slug, logo_url, giving_primary_color, giving_accent_color")
      .eq("id", churchId)
      .maybeSingle();

    const { data: subRow } = await admin
      .from("giving_subscriptions")
      .select("id, last_dunning_email_at")
      .eq("church_id", churchId)
      .eq("stripe_subscription_id", subId)
      .maybeSingle();

    const lastSent = subRow?.last_dunning_email_at as string | null;
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    if (!lastSent || new Date(lastSent).getTime() < dayAgo) {
      const delivery = await sendFailedPaymentEmail({
        donorEmail,
        donorName,
        churchName: (church?.name as string) ?? "Your church",
        churchSlug: (church?.slug as string) ?? "",
        primaryColor: (church?.giving_primary_color as string | null) ?? null,
        accentColor: (church?.giving_accent_color as string | null) ?? null,
        logoUrl: (church?.logo_url as string | null) ?? null,
        idempotencyKey: `failed-invoice/${invoice.id}`,
      });

      if (delivery.sent && subRow?.id) {
        await admin
          .from("giving_subscriptions")
          .update({
            last_dunning_email_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", subRow.id);
      }
    }
  }
}

/**
 * Apply refund/dispute state only after the payment's donation exists.
 * Stripe may deliver those events before payment_intent.succeeded. A zero-row
 * update must then retry, rather than acknowledge and lose the newer state.
 * An existing row skipped by the timestamp guard is an intentional stale no-op.
 */
async function updateDonationState(input: {
  churchId: string;
  key: "stripe_payment_intent_id" | "stripe_charge_id";
  value: string;
  status: DonationStatus;
  eventCreatedAt: string;
}): Promise<boolean> {
  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("giving_donations")
    .update({
      status: input.status,
      updated_at: new Date().toISOString(),
      stripe_event_created_at: input.eventCreatedAt,
    })
    .eq("church_id", input.churchId)
    .eq(input.key, input.value)
    .or(`stripe_event_created_at.is.null,stripe_event_created_at.lte.${input.eventCreatedAt}`)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("donation_state_reconciliation_failed");
  if (updated?.id) return true;

  const { data: existing, error: readError } = await admin
    .from("giving_donations")
    .select("id, stripe_event_created_at")
    .eq("church_id", input.churchId)
    .eq(input.key, input.value)
    .maybeSingle();
  if (readError || !existing?.id) throw new Error("donation_state_not_ready");
  // Re-check the timestamp: the row may have been inserted between the update
  // and read. It still needs this event unless a newer state already won.
  if (!existing.stripe_event_created_at || existing.stripe_event_created_at <= input.eventCreatedAt) {
    throw new Error("donation_state_not_ready");
  }
  return false;
}

const PAYOUT_STATUSES = new Set(["paid", "pending", "in_transit", "canceled", "failed"]);

function bankDisplay(destination: Stripe.Payout["destination"]): {
  bankName: string | null;
  bankLast4: string | null;
} {
  if (!destination || typeof destination === "string") return { bankName: null, bankLast4: null };
  if ((destination as { object?: string }).object !== "bank_account") {
    return { bankName: null, bankLast4: null };
  }
  const bank = destination as Stripe.BankAccount;
  const last4 = typeof bank.last4 === "string" && /^[0-9]{4}$/.test(bank.last4) ? bank.last4 : null;
  const name = typeof bank.bank_name === "string" ? bank.bank_name.slice(0, 120) : null;
  return { bankName: name, bankLast4: last4 };
}

/**
 * Records a payout against the account that made it, and learns which bank the
 * account pays into from the payout's destination. Only a display name and the
 * last four digits are kept. A failed payout alerts the church's admins with
 * the funds that account carries.
 */
async function handlePayout(
  event: Stripe.Event,
  payout: Stripe.Payout,
  connectedAccount: string | undefined,
): Promise<void> {
  if (!connectedAccount) return;
  const owner = await churchForStripeAccount(connectedAccount);
  if (!owner) return;

  let destination = payout.destination;
  if (typeof destination === "string") {
    try {
      const full = await getStripe().payouts.retrieve(
        payout.id,
        { expand: ["destination"] },
        { stripeAccount: connectedAccount },
      );
      destination = full.destination;
    } catch {
      /* the payout is still recorded; the bank shows once a later payout reads */
    }
  }
  const { bankName, bankLast4 } = bankDisplay(destination);

  const admin = createAdminClient();
  const eventAt = new Date(event.created * 1000).toISOString();
  const { data: existing, error: readError } = await admin
    .from("giving_payouts")
    .select("id, stripe_event_created_at")
    .eq("stripe_payout_id", payout.id)
    .maybeSingle();
  if (readError) throw new Error("payout_lookup_failed");

  const row = {
    church_id: owner.churchId,
    stripe_account_id: connectedAccount,
    stripe_payout_id: payout.id,
    amount_cents: payout.amount,
    currency: payout.currency,
    status: PAYOUT_STATUSES.has(payout.status) ? payout.status : "pending",
    arrival_date: payout.arrival_date ? new Date(payout.arrival_date * 1000).toISOString() : null,
    failure_code: payout.failure_code ?? null,
    ...(bankLast4 ? { bank_name: bankName, bank_last4: bankLast4 } : {}),
    stripe_event_created_at: eventAt,
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const stale =
      existing.stripe_event_created_at && (existing.stripe_event_created_at as string) > eventAt;
    if (!stale) {
      const { error } = await admin.from("giving_payouts").update(row).eq("id", existing.id);
      if (error) throw new Error("payout_record_failed");
    }
  } else {
    const { error } = await admin.from("giving_payouts").insert(row);
    if (error && error.code !== "23505") throw new Error("payout_record_failed");
  }

  if (bankLast4) {
    await admin
      .from("giving_stripe_accounts")
      .update({
        bank_name: bankName,
        bank_last4: bankLast4,
        bank_source: "payout",
        updated_at: new Date().toISOString(),
      })
      .eq("stripe_account_id", connectedAccount)
      .eq("church_id", owner.churchId);
  }

  if (event.type === "payout.failed") {
    console.warn("[stripe] payout failed", {
      account: connectedAccount,
      failureCode: payout.failure_code ?? null,
    });
    await alertChurchAdminsAboutAccount({
      churchId: owner.churchId,
      stripeAccountId: connectedAccount,
      eventId: event.id,
      alert: {
        kind: "payout_failed",
        amountCents: payout.amount,
        currency: payout.currency,
        failureCode: payout.failure_code ?? null,
      },
    });
  }
}

async function processStripeEventEffects(event: Stripe.Event): Promise<void> {
  const connectedAccount =
    typeof event.account === "string" ? event.account : undefined;

  switch (event.type) {
    case "account.updated": {
      const account = event.data.object as Stripe.Account;
      const synced = await syncChurchFromStripeAccount(account);
      if (synced?.requirementsBecameDue) {
        await alertChurchAdminsAboutAccount({
          churchId: synced.churchId,
          stripeAccountId: account.id,
          eventId: event.id,
          alert: { kind: "requirements_due", requirementsCount: synced.requirementsDue.length },
        });
      }
      break;
    }
    case "capability.updated": {
      const capability = event.data.object as Stripe.Capability;
      if (capability.account) {
        const stripe = getStripe();
        const account = await stripe.accounts.retrieve(
          typeof capability.account === "string"
            ? capability.account
            : capability.account.id,
        );
        await syncChurchFromStripeAccount(account);
      }
      break;
    }
    case "account.application.deauthorized": {
      // The object here is the Application, which carries no account. The
      // account that disconnected is the event's own — reading only the
      // object meant a church that disconnected Stripe kept showing as able
      // to take gifts.
      const app = event.data.object as { account?: string };
      const account = connectedAccount ?? app.account;
      if (account) {
        const disabled = await markChurchDeauthorized(account);
        if (disabled) {
          console.warn("[stripe] connected account deauthorized", {
            account,
            primary: disabled.isPrimary,
          });
          await alertChurchAdminsAboutAccount({
            churchId: disabled.churchId,
            stripeAccountId: account,
            eventId: event.id,
            alert: { kind: "disconnected" },
          });
        }
      }
      break;
    }
    case "payment_intent.succeeded": {
      await handlePaymentIntent(
        event.data.object as Stripe.PaymentIntent,
        "succeeded",
        connectedAccount,
        event.created,
      );
      break;
    }
    case "payment_intent.payment_failed": {
      await handlePaymentIntent(
        event.data.object as Stripe.PaymentIntent,
        "failed",
        connectedAccount,
        event.created,
      );
      break;
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const churchId = await churchIdForStripeAccount(
        connectedAccount,
        charge.metadata?.church_id,
      );
      if (!churchId) break;
      const piId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      // `charge.refunded` also fires for a partial refund. Every total and
      // statement counts only `succeeded`, so marking the gift refunded for a
      // $10 refund of $1,000 took all $1,000 off the donor's statement. The
      // gift stays counted until the whole charge has been returned.
      if (piId && charge.refunded !== true) {
        console.warn("[stripe] partial refund left the gift counted", {
          account: connectedAccount ?? null,
          churchId,
          paymentIntent: piId,
          amountRefunded: charge.amount_refunded,
          amount: charge.amount,
        });
      } else if (piId) {
        const eventCreatedAt = new Date(event.created * 1000).toISOString();
        const updated = await updateDonationState({
          churchId,
          key: "stripe_payment_intent_id",
          value: piId,
          status: "refunded",
          eventCreatedAt,
        });
        if (!updated) break;
        const admin = createAdminClient();
        // A refund is a state a donor must see. Only the webhook may write it,
        // there is no client path to `refunded`, which is what stops an app from
        // claiming a gift was returned when it was not.
        const { error: projectionError } = await admin.rpc("project_giving_attempt_state", {
          p_payment_intent_id: piId,
          p_status: "refunded",
          p_donation_id: null,
          p_event_at: eventCreatedAt,
        });
        if (projectionError) throw new Error("giving_attempt_projection_failed");
      }
      break;
    }
    case "invoice.paid": {
      await handleInvoice(
        event.data.object as Stripe.Invoice,
        true,
        connectedAccount,
        event.created,
      );
      break;
    }
    case "invoice.payment_failed": {
      await handleInvoice(
        event.data.object as Stripe.Invoice,
        false,
        connectedAccount,
        event.created,
      );
      break;
    }
    case "setup_intent.succeeded": {
      const setup = event.data.object as Stripe.SetupIntent;
      const subId = setup.metadata?.faithform_subscription_id;
      const churchId = await churchIdForStripeAccount(connectedAccount, setup.metadata?.church_id);
      if (!connectedAccount || !churchId || !subId || !setup.payment_method) break;
      const stripe = getStripe();
      const sub = await stripe.subscriptions.retrieve(subId, {}, { stripeAccount: connectedAccount });
      const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
      const setupCustomerId = typeof setup.customer === "string" ? setup.customer : setup.customer?.id;
      if (sub.metadata.church_id !== churchId || !sub.metadata.scheduled_start_at || customerId !== setupCustomerId || sub.status === "canceled") break;
      const paymentMethodId = typeof setup.payment_method === "string" ? setup.payment_method : setup.payment_method.id;
      const currentMethodId = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
      // A delayed setup event must not replace a card changed later in the portal.
      if (currentMethodId && currentMethodId !== paymentMethodId) break;
      await stripe.subscriptions.update(subId, { default_payment_method: paymentMethodId }, {
        stripeAccount: connectedAccount,
        idempotencyKey: `${event.id}_scheduled_method`,
      });
      // No donation status changes here. A later paid invoice is the payment authority.
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      if (event.type === "customer.subscription.deleted" && connectedAccount) {
        const sub = event.data.object as Stripe.Subscription;
        const pending = sub.pending_setup_intent;
        const pendingId = typeof pending === "string" ? pending : pending?.id;
        if (pendingId) {
          const stripe = getStripe();
          const setup = await stripe.setupIntents.retrieve(pendingId, {}, { stripeAccount: connectedAccount });
          if (setup.status !== "succeeded" && setup.status !== "canceled") {
            await stripe.setupIntents.cancel(pendingId, {}, { stripeAccount: connectedAccount, idempotencyKey: `${event.id}_cancel_setup` });
          }
        }
      }
      await handleSubscription(
        event.data.object as Stripe.Subscription,
        connectedAccount,
        event.created,
      );
      break;
    }
    case "charge.dispute.created": {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId =
        typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
      if (!chargeId) break;
      const churchId = await churchIdForStripeAccount(connectedAccount);
      if (!churchId) break;
      const eventCreatedAt = new Date(event.created * 1000).toISOString();
      const updated = await updateDonationState({
        churchId,
        key: "stripe_charge_id",
        value: chargeId,
        status: "disputed",
        eventCreatedAt,
      });
      if (!updated) break;
      // Same reasoning as a refund: a dispute is a real state and only this path
      // may write it. The charge is the key here, so the attempt is reached
      // through the donation that carries both.
      await projectAttemptFromCharge(chargeId, churchId, "disputed", eventCreatedAt);
      if (connectedAccount) {
        await alertChurchAdminsAboutAccount({
          churchId,
          stripeAccountId: connectedAccount,
          eventId: event.id,
          alert: { kind: "dispute_opened", amountCents: dispute.amount, currency: dispute.currency },
        });
      }
      break;
    }
    case "charge.dispute.closed": {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId =
        typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
      if (!chargeId) break;
      const churchId = await churchIdForStripeAccount(connectedAccount);
      if (!churchId) break;
      // Only a lost dispute takes the money back. `won`, and `warning_closed`
      // (an inquiry closed with the church keeping the gift), leave it counted.
      const status = dispute.status === "lost" ? "refunded" : "succeeded";
      const eventCreatedAt = new Date(event.created * 1000).toISOString();
      const updated = await updateDonationState({
        churchId,
        key: "stripe_charge_id",
        value: chargeId,
        status,
        eventCreatedAt,
      });
      if (updated) await projectAttemptFromCharge(chargeId, churchId, status, eventCreatedAt);
      break;
    }
    case "payout.created":
    case "payout.updated":
    case "payout.paid":
    case "payout.canceled":
    case "payout.failed": {
      await handlePayout(event, event.data.object as Stripe.Payout, connectedAccount);
      break;
    }
    default:
      break;
  }

}

export async function processStripeEvent(event: Stripe.Event): Promise<void> {
  const claim = await claimStripeEvent(event.id, event.type);
  if (!claim.claimed) {
    if (claim.status === "processing" || claim.status === "retryable") {
      throw new Error("stripe_event_busy");
    }
    return;
  }
  if (!claim.claimToken) throw new Error("stripe_event_claim_failed");

  try {
    await processStripeEventEffects(event);
    await completeStripeEvent({
      eventId: event.id,
      claimToken: claim.claimToken,
      status: "processed",
    });
  } catch (error) {
    const failure = safeStripeFailure(error);
    const terminal = claim.attempt >= 12;
    await completeStripeEvent({
      eventId: event.id,
      claimToken: claim.claimToken,
      status: terminal ? "terminal" : "retryable",
      failureCategory: failure.category,
      errorCode: failure.code,
      nextRetryAt: terminal ? null : stripeRetryAt(claim.attempt),
    });
    throw error;
  }
}

function getWebhookSigningSecrets(): string[] {
  const fromList = process.env.STRIPE_WEBHOOK_SECRETS?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const secrets = [
    ...(fromList ?? []),
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_WEBHOOK_SECRET_SNAPSHOT,
    process.env.STRIPE_WEBHOOK_SECRET_THIN,
  ].filter((s): s is string => Boolean(s?.trim()));

  return Array.from(new Set(secrets));
}

export function constructStripeEvent(
  payload: string | Buffer,
  signature: string,
): Stripe.Event {
  const stripe = getStripe();
  const secrets = getWebhookSigningSecrets();

  if (secrets.length === 0) {
    throw new Error(
      "No webhook signing secret configured (set STRIPE_WEBHOOK_SECRET)",
    );
  }

  let lastError: Error | undefined;

  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(payload, signature, secret);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error("Webhook signature verification failed");
}
