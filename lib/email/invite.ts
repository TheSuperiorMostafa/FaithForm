import { Resend } from "resend";
import { renderEmail, type EmailBlock, type RenderedEmail } from "@/lib/email/layout";
import { absoluteAppPath, getCanonicalSiteUrl } from "@/lib/site-url";
import { resolveFromAddress } from "@/lib/email/sender";
import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY } from "@/lib/support/contact";

/**
 * The welcome email for a church's very first person: the admin FaithForm
 * invites when it creates the church (`church_invites`). Teammates added
 * later get `lib/email/team-invite.ts` instead, unchanged.
 *
 * How they get in depends on `login` (see `provisionFirstAdminLogin`):
 * - a temporary password: the email carries their login and the button goes
 *   to the sign-in page; FaithForm asks for a new password on first sign-in.
 * - an existing FaithForm login, or no account could be made: no password is
 *   shown and the button opens their invitation link instead, where they sign
 *   in with their own password or choose one.
 */

export type InviteLogin =
  | { kind: "temporary_password"; tempPassword: string }
  | { kind: "existing_account" }
  | { kind: "link_only" };

export const WELCOME_SUBJECT = "Welcome to the FaithForm Family!";
const FAITHFORM_WEBSITE = "https://faithform.io";

export function buildInviteEmail(params: {
  churchName: string;
  email: string;
  name: string;
  login: InviteLogin;
  loginUrl: string;
  inviteUrl: string;
  dashboardUrl: string;
  supportPhone: string;
  supportEmail: string;
}): RenderedEmail {
  const hasPassword = params.login.kind === "temporary_password";
  const buttonUrl = hasPassword ? params.loginUrl : params.inviteUrl;

  const passwordRow =
    params.login.kind === "temporary_password"
      ? { label: "Temporary Password", value: params.login.tempPassword, mono: true }
      : params.login.kind === "existing_account"
        ? { label: "Password", value: "The FaithForm password you already use" }
        : { label: "Password", value: "You'll choose one when you get started" };

  const accountNote: EmailBlock = hasPassword
    ? {
        kind: "muted",
        text: "For your security, FaithForm asks you to choose your own password the first time you sign in. The temporary one stops working after that. Please sign in within 14 days; after that we'll email you a fresh link.",
      }
    : {
        kind: "muted",
        text: "This button is your personal setup link, so please don't forward this email. It works for 14 days; if it expires, reply and we'll send a new one.",
      };

  const greeting = params.name.trim() ? `${params.name.trim()},` : "Hello,";

  return renderEmail({
    title: WELCOME_SUBJECT,
    preheader: hasPassword
      ? `Your FaithForm account for ${params.churchName} is ready. Your login is inside.`
      : `Your FaithForm account for ${params.churchName} is ready to set up.`,
    heading: WELCOME_SUBJECT,
    blocks: [
      { kind: "paragraph", text: greeting, emphasis: "bold" },
      {
        kind: "paragraph",
        text: `We're excited to officially welcome you and ${params.churchName} to FaithForm!`,
      },
      {
        kind: "paragraph",
        emphasis: "italic",
        text: "Our mission is simple: to give pastors their time back so they can focus on what matters most: ministry, people, and their calling.",
      },
      {
        kind: "paragraph",
        text: "We're grateful for the opportunity to serve your church and look forward to supporting you every step of the way.",
      },
      { kind: "subheading", text: "Your Account Information" },
      { kind: "paragraph", text: "Your FaithForm account is ready!" },
      {
        kind: "callout",
        title: "Your login",
        rows: [
          { label: "Church", value: params.churchName },
          { label: "Login Email", value: params.email },
          passwordRow,
          { label: "FaithForm Dashboard", value: params.dashboardUrl },
        ],
      },
      { kind: "button", label: "Get started with FaithForm", url: buttonUrl },
      accountNote,
      { kind: "subheading", text: "Getting Your Church Started" },
      {
        kind: "paragraph",
        text: "When you first log in, you'll be guided through a simple, step-by-step process to get your church set up.",
      },
      {
        kind: "paragraph",
        text: "Complete what you're comfortable with, and if there's anything you'd rather have our team handle, simply request assistance along the way. We'll personally help you take care of the rest.",
      },
      {
        kind: "paragraph",
        text: "During your implementation meeting, we'll work together to get your church website, mobile app, online giving, and any remaining features set up.",
      },
      {
        kind: "paragraph",
        text: "There's no need to figure everything out on your own. That's what we're here for.",
      },
      { kind: "subheading", text: "We're Here for You" },
      {
        kind: "paragraph",
        text: "At FaithForm, you're more than a customer. We're committed to building a lasting relationship with you and your church.",
      },
      {
        kind: "paragraph",
        text: "Whether you have a quick question, need help setting something up, or simply want to talk through an idea, our team is always happy to help.",
      },
      {
        kind: "list",
        items: [
          `Call or Text: ${params.supportPhone}`,
          `Email: ${params.supportEmail}`,
          `Website: ${FAITHFORM_WEBSITE}`,
        ],
      },
      {
        kind: "paragraph",
        text: "You can also reach our team directly through the Help section of your FaithForm dashboard.",
      },
      {
        kind: "paragraph",
        text: "Thank you for trusting us to serve your church. We're excited about what we'll accomplish together!",
      },
      { kind: "paragraph", text: "Blessings," },
      { kind: "paragraph", text: "The FaithForm Team", emphasis: "bold" },
      {
        kind: "muted",
        text: `If the button does not work, paste this into your browser: ${buttonUrl}`,
      },
    ],
    permissionNote: `You received this because FaithForm set up ${params.churchName} with this email address as its first administrator.`,
  });
}

export type SendInviteEmailParams = {
  email: string;
  churchName: string;
  token: string;
  adminFirstName?: string;
  adminLastName?: string;
  /** Defaults to the invitation link alone, the pre-welcome behaviour. */
  login?: InviteLogin;
};

/**
 * Sends the first admin's welcome email. The temporary password, when there
 * is one, goes into this message only: it is never logged, and a failed send
 * is recovered by resending, which issues a new one.
 */
export async function sendInviteEmail(
  params: SendInviteEmailParams,
): Promise<{ sent: boolean; inviteUrl: string }> {
  const inviteUrl = absoluteAppPath(
    `/onboarding?token=${encodeURIComponent(params.token)}`,
  );
  const apiKey = process.env.RESEND_API_KEY;
  const from = resolveFromAddress();

  if (!apiKey) {
    console.log(
      `[FaithForm] Welcome email (no RESEND_API_KEY): ${params.email} (not sent)`,
    );
    return { sent: false, inviteUrl };
  }

  const content = buildInviteEmail({
    churchName: params.churchName,
    email: params.email,
    name: [params.adminFirstName, params.adminLastName].filter(Boolean).join(" "),
    login: params.login ?? { kind: "link_only" },
    loginUrl: absoluteAppPath("/login"),
    inviteUrl,
    dashboardUrl: absoluteAppPath("/dashboard"),
    supportPhone: SUPPORT_PHONE_DISPLAY,
    supportEmail: SUPPORT_EMAIL,
  });

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: `FaithForm <${from}>`,
    to: params.email,
    subject: WELCOME_SUBJECT,
    html: content.html,
    text: content.text,
  });

  if (error) {
    // The provider's error object, never the message body: it holds the password.
    console.error("[FaithForm] Resend error (welcome):", error.name ?? "error");
    throw new Error(error.message);
  }

  console.log(
    `[FaithForm] Welcome email sent to ${params.email} (site: ${getCanonicalSiteUrl()})`,
  );

  return { sent: true, inviteUrl };
}
