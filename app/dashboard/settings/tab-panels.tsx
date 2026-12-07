import { NotificationPreferencesForm } from "@/components/settings/notification-preferences-form";
import { EmailTextSettingCard } from "@/components/settings/email-text-setting-card";
import { getEmailTextSetting } from "@/lib/sms/email-follow-up";
import { emptyStaffPreferences, staffPreferencesSchema } from "@/lib/notifications/staff-preferences";
import { DocumentsPanel } from "@/components/settings/documents-panel";
import { SettingsBillingPanel } from "@/components/billing/settings-billing-panel";
import { getChurchBillingProfile, listChurchInvoices } from "@/lib/billing/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { getFaithFormSmsSender } from "@/lib/sms/church-sender";
import Link from "next/link";
import { ArrowRight, Heart, Mail } from "lucide-react";

import { AnnouncementEmailForm } from "@/components/settings/announcement-email-form";
import { AppleMailDraftsCard } from "@/components/settings/apple-calendar-connect";
import { pickChurchBasics } from "@/components/settings/church-basics";
import { ChurchDetailsForm, ChurchImagesCard } from "@/components/settings/church-info-card";
import { CommunicationAttachmentsForm } from "@/components/settings/communication-attachments-form";
import { ConnectedAccountsCard } from "@/components/settings/connected-accounts-card";
import { FollowUpMessagesForm } from "@/components/settings/follow-up-messages-form";
import type { ResolvedSettingsTab } from "@/components/settings/settings-tabs-config";
import { TeamMembersCard } from "@/components/settings/team-members-card";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { listCommunicationAttachments } from "@/lib/announcements/attachments";
import { getWeeklyEmailAvailability } from "@/lib/announcements/email-delivery";
import type { ChurchAuth } from "@/lib/auth/church";
import { FEATURE_KEYS, type FeatureKey } from "@/lib/features/catalog";
import type { FeatureFlags } from "@/lib/features/access";
import { getIntegrationStatus } from "@/lib/integrations/tokens";
import { getAnnouncementEmailSettings } from "@/lib/queries/announcement-email-settings";
import { getChurchAppInfo } from "@/lib/queries/church-app-info";
import { getFollowUpMessageTemplates } from "@/lib/queries/follow-up-settings";
import { getChurchTeamMembers } from "@/lib/queries/team";
import { createClient } from "@/lib/supabase/server";

export type SettingsPanelContext = {
  auth: ChurchAuth;
  flags: FeatureFlags;
  /** What this person can open. */
  allowedFeatures: FeatureKey[];
};

/**
 * Loads and renders one Settings section. Each section fetches only what it
 * shows, so opening Team never waits on calendars or email templates.
 */
export async function SettingsTabPanel({
  tab,
  context,
}: {
  tab: ResolvedSettingsTab;
  context: SettingsPanelContext;
}) {
  try {
    switch (tab) {
      case "notifications":
        return await NotificationsPanel(context);
      case "documents":
        return <DocumentsPanel churchId={context.auth.churchId} attendance={context.allowedFeatures.includes("attendance")} timeSaved={context.allowedFeatures.includes("library")} />;
      case "church":
        return await ChurchInfoPanel(context);
      case "team":
        return await TeamPanel(context);
      case "accounts":
        return await AccountsPanel(context);
      case "messages":
        return await MessagesPanel(context);
      case "giving":
        return await GivingPanel();
      case "billing":
        return await BillingPanel(context);
    }
  } catch (error) {
    console.error(`[settings] ${tab} failed to load:`, error);
    return (
      <ErrorState
        compact
        title="This section didn't load"
        description="Nothing you saved was lost. Refresh the page to try again, and if it keeps happening, contact FaithForm support."
      />
    );
  }
}

async function ChurchInfoPanel({ auth, flags, allowedFeatures }: SettingsPanelContext) {
  const appInfo = await getChurchAppInfo(auth.churchId);

  if (!appInfo) {
    return (
      <ErrorState
        compact
        title="Your church details didn't load"
        description="Nothing you saved was lost. Refresh the page to try again, and if it keeps happening, contact FaithForm support."
      />
    );
  }

  const info = appInfo.info;

  return (
    <div className="flex flex-col gap-6">
      <ChurchDetailsForm
        initial={pickChurchBasics(info)}
        timezone={appInfo.context.timezone || auth.churchTimezone}
        canEdit={auth.isAdmin}
        appEnabled={flags.member_app}
        appPageHref={allowedFeatures.includes("member_app") ? "/dashboard/app" : null}
      />
      <ChurchImagesCard
        logoUrl={info.logoUrl || null}
        coverUrl={info.coverImageUrl || null}
        canEdit={auth.isAdmin}
        appEnabled={flags.member_app}
      />
    </div>
  );
}

async function TeamPanel({ auth, flags }: SettingsPanelContext) {
  const members = await getChurchTeamMembers(auth.churchId);
  // Only what the account has switched on can be handed out.
  const availableFeatures = FEATURE_KEYS.filter((key) => flags[key]);

  return (
    <TeamMembersCard
      isAdmin={auth.isAdmin}
      members={members}
      availableFeatures={availableFeatures}
      currentUserId={auth.userId}
    />
  );
}

async function AccountsPanel({ auth, allowedFeatures }: SettingsPanelContext) {
  const status = await getIntegrationStatus(auth.churchId, createClient());
  const showMail = allowedFeatures.includes("announcements");
  const apple = status.apple;
  const mailPossible = Boolean(apple.connected && !apple.readOnly);

  return (
    <div className="flex flex-col gap-6">
      <ConnectedAccountsCard status={status} allowedFeatures={allowedFeatures} />

      {showMail && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="size-5 text-accent" strokeWidth={1.75} aria-hidden />
              Apple Mail drafts
            </CardTitle>
            <CardDescription className="text-[15px]">
              Write the weekly announcement email as a draft in your iCloud Mail.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {mailPossible ? (
              <AppleMailDraftsCard status={apple} />
            ) : (
              <p className="text-[15px] text-muted-foreground">
                This needs iCloud Calendar connected with an Apple ID. Choose Connect next to
                iCloud Calendar above, then &ldquo;Connect with an Apple ID&rdquo;.
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

async function MessagesPanel({ auth, allowedFeatures }: SettingsPanelContext) {
  const supabase = createClient();
  const showEmail = allowedFeatures.includes("announcements");
  const showTexts = allowedFeatures.includes("attendance");

  const [emailSettings, emailAvailability, attachments, followUps] = await Promise.all([
    showEmail ? getAnnouncementEmailSettings(auth.churchId, supabase) : Promise.resolve(null),
    showEmail ? getWeeklyEmailAvailability(auth.churchId, supabase) : Promise.resolve(null),
    showEmail ? listCommunicationAttachments(auth.churchId) : Promise.resolve([]),
    showTexts ? getFollowUpMessageTemplates(auth.churchId, supabase) : Promise.resolve(null),
  ]);

  return (
    <div className="flex flex-col gap-6">
      {emailSettings && emailAvailability && (
        <>
          <AnnouncementEmailForm
            isAdmin={auth.isAdmin}
            template={emailSettings}
            availability={emailAvailability}
          />
          <CommunicationAttachmentsForm isAdmin={auth.isAdmin} attachments={attachments} />
        </>
      )}
      {followUps && <FollowUpMessagesForm isAdmin={auth.isAdmin} templates={followUps} />}
    </div>
  );
}

async function GivingPanel() {
  return (
    <Card>
      <CardHeader className="flex-row items-start gap-4">
        <span
          aria-hidden
          className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/[0.07] text-primary dark:bg-accent/15 dark:text-accent"
        >
          <Heart className="size-6" strokeWidth={1.75} />
        </span>
        <div className="space-y-1.5">
          <CardTitle>Giving is set up on the Giving page</CardTitle>
          <CardDescription className="text-[15px]">
            Online giving, funds, deposits to your bank and year-end statements are all in one
            place now.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <Link href="/dashboard/giving" className={buttonVariants({ size: "lg" })}>
          Open Giving
          <ArrowRight aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}


async function NotificationsPanel(context: SettingsPanelContext) {
  const { auth } = context;
  // The church-wide card is left out if its setting can't be read; personal choices still load.
  const [personal, emailTexts] = await Promise.all([
    PersonalNotificationsCard(context),
    getEmailTextSetting(auth.churchId, createAdminClient()).catch(() => null),
  ]);
  return (
    <div className="flex flex-col gap-8">
      {personal}
      {emailTexts !== null && <EmailTextSettingCard initial={emailTexts} canEdit={auth.isAdmin} textsAvailable={Boolean(getFaithFormSmsSender())} />}
    </div>
  );
}

async function PersonalNotificationsCard({ auth, allowedFeatures }: SettingsPanelContext) {
  if (auth.impersonation) return <Card><CardHeader><CardTitle>Your notifications</CardTitle><CardDescription>Sign in with your church account to manage personal notification choices.</CardDescription></CardHeader></Card>;
  const { data, error } = await createClient().from("staff_notification_preferences").select("phone, events").eq("church_id", auth.churchId).eq("user_id", auth.userId).maybeSingle();
  if (error) throw new Error("notification_preferences_unavailable");
  const initial = data ? staffPreferencesSchema.safeParse({ phone: data.phone, events: { ...emptyStaffPreferences().events, ...data.events } }) : null;
  if (initial && !initial.success) throw new Error("notification_preferences_invalid");
  // Only the sending number reaches the browser, never the credential.
  const faithFormSender = getFaithFormSmsSender();
  const textSender = { available: Boolean(faithFormSender), number: faithFormSender?.fromNumber ?? null };
  return <NotificationPreferencesForm initial={initial?.success ? initial.data : emptyStaffPreferences()} email={auth.userEmail} allowedFeatures={allowedFeatures} textSender={textSender} />;
}

async function BillingPanel({ auth }: SettingsPanelContext) {
  // The tab is only offered to admins; this keeps a hand-typed ?tab= honest.
  if (!auth.isAdmin) {
    return (
      <ErrorState
        compact
        title="Billing is for church admins"
        description="Ask an admin on your team if you need a copy of an invoice."
      />
    );
  }
  // RLS limits church admins to their own church. A platform admin stepping
  // into this church is not a member, so they read with the service role,
  // still filtered to this church only.
  const client = auth.impersonation ? createAdminClient() : createClient();
  const [profile, invoices] = await Promise.all([
    getChurchBillingProfile(client, auth.churchId),
    listChurchInvoices(client, auth.churchId),
  ]);
  return <SettingsBillingPanel profile={profile} invoices={invoices} />;
}
