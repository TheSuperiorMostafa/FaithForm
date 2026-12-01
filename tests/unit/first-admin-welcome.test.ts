import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildInviteEmail, WELCOME_SUBJECT } from "../../lib/email/invite";
import {
  FIRST_ADMIN_CHURCH_KEY,
  decideFirstAdminLogin,
  firstAdminChurchId,
  generateFirstAdminTempPassword,
} from "../../lib/onboarding/first-admin-password";
import { MUST_CHANGE_PASSWORD_KEY } from "../../lib/auth/temp-password";

const read = (path: string) => readFileSync(path, "utf8");

// ---------------------------------------------------------------------------
// The temporary password
// ---------------------------------------------------------------------------

test("a temporary password is 16 random characters in four readable groups", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const password = generateFirstAdminTempPassword();
    assert.match(password, /^[A-HJ-NP-Za-km-np-z2-9]{4}(-[A-HJ-NP-Za-km-np-z2-9]{4}){3}$/);
    assert.match(password, /[A-Z]/);
    assert.match(password, /[a-z]/);
    assert.match(password, /[2-9]/);
    assert.doesNotMatch(password, /[0O1lIo]/);
    seen.add(password);
  }
  assert.equal(seen.size, 300);
});

test("the generator keeps drawing until every character kind is present", () => {
  // A source that first yields only lower-case letters, then a real mix.
  let call = 0;
  const lowerOnly = 24; // index into the lower-case part of the alphabet
  const password = generateFirstAdminTempPassword((max) => {
    call++;
    return call <= 16 ? lowerOnly : (call * 7) % max;
  });
  assert.ok(call > 16);
  assert.match(password, /[A-Z]/);
});

// ---------------------------------------------------------------------------
// Whose password FaithForm may set
// ---------------------------------------------------------------------------

test("only FaithForm's own unclaimed account for this church gets a new temporary password", () => {
  const church = "church-1";
  const ours = { [FIRST_ADMIN_CHURCH_KEY]: church, [MUST_CHANGE_PASSWORD_KEY]: true };
  assert.equal(decideFirstAdminLogin(null, church), "create");
  assert.equal(decideFirstAdminLogin({ appMetadata: ours, hasChurchMembership: false }, church), "reissue");
  // Already chose their own password, already in a church, made for another
  // church, or someone's ordinary account: never touched.
  assert.equal(
    decideFirstAdminLogin({ appMetadata: { ...ours, [MUST_CHANGE_PASSWORD_KEY]: false }, hasChurchMembership: false }, church),
    "existing",
  );
  assert.equal(decideFirstAdminLogin({ appMetadata: ours, hasChurchMembership: true }, church), "existing");
  assert.equal(decideFirstAdminLogin({ appMetadata: ours, hasChurchMembership: false }, "church-2"), "existing");
  assert.equal(decideFirstAdminLogin({ appMetadata: null, hasChurchMembership: false }, church), "existing");
  assert.equal(firstAdminChurchId(ours), church);
  assert.equal(firstAdminChurchId({}), null);
});

// ---------------------------------------------------------------------------
// The welcome email
// ---------------------------------------------------------------------------

const base = {
  churchName: "Grace Chapel",
  email: "pastor@grace.org",
  name: "Jordan Lee",
  loginUrl: "https://faithform.io/login",
  inviteUrl: "https://faithform.io/onboarding?token=abc",
  dashboardUrl: "https://faithform.io/dashboard",
  supportPhone: "(502) 650-8301",
  supportEmail: "support@faithform.io",
};

test("the welcome email carries the founder's copy with every value filled in", () => {
  const { html, text } = buildInviteEmail({ ...base, login: { kind: "temporary_password", tempPassword: "Kp7w-Rz3m-Hq9t-Xa4n" } });
  assert.equal(WELCOME_SUBJECT, "Welcome to the FaithForm Family!");
  for (const phrase of [
    "Welcome to the FaithForm Family!",
    "Jordan Lee,",
    "We&#39;re excited to officially welcome you and Grace Chapel to FaithForm!",
    "Our mission is simple",
    "Your Account Information",
    "Your FaithForm account is ready!",
    "Login Email",
    "pastor@grace.org",
    "Temporary Password",
    "Kp7w-Rz3m-Hq9t-Xa4n",
    "https://faithform.io/dashboard",
    "Get started with FaithForm",
    "Getting Your Church Started",
    "implementation meeting",
    "We&#39;re Here for You",
    "Call or Text: (502) 650-8301",
    "Email: support@faithform.io",
    "Website: https://faithform.io",
    "Help section of your FaithForm dashboard",
    "Blessings,",
    "The FaithForm Team",
  ]) {
    assert.ok(html.includes(phrase) || html.includes(phrase.replace(/&#39;/g, "'")), `html: ${phrase}`);
  }
  assert.match(text, /Temporary Password: Kp7w-Rz3m-Hq9t-Xa4n/);
  assert.match(text, /Get started with FaithForm: https:\/\/faithform\.io\/login/);
  // Mission italic, signature bold.
  assert.match(html, /font-style:italic;">Our mission is simple/);
  assert.match(html, /font-weight:700;[^"]*">The FaithForm Team/);
  assert.match(html, /choose your own password the first time you sign in/);
});

test("without a temporary password the button opens the invitation and no password is shown", () => {
  for (const login of [{ kind: "existing_account" as const }, { kind: "link_only" as const }]) {
    const { html, text } = buildInviteEmail({ ...base, login });
    assert.doesNotMatch(html, /Temporary Password/);
    assert.match(text, /Get started with FaithForm: https:\/\/faithform\.io\/onboarding\?token=abc/);
  }
  assert.match(buildInviteEmail({ ...base, login: { kind: "existing_account" } }).text, /password you already use/);
});

test("church names are escaped, never markup", () => {
  const { html } = buildInviteEmail({ ...base, churchName: "<b>St Mark's</b>", login: { kind: "link_only" } });
  assert.doesNotMatch(html, /<b>St Mark/);
});

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

test("every first-invitation path provisions the login before sending the welcome email", () => {
  const admin = read("app/admin/actions.ts");
  const onboarding = read("app/onboarding/actions.ts");
  for (const source of [admin, onboarding]) {
    const sends = [...source.matchAll(/await sendInviteEmail\(/g)].map((match) => match.index ?? 0);
    assert.ok(sends.length > 0);
    for (const at of sends) {
      const before = source.slice(Math.max(0, at - 900), at);
      assert.match(before, /provisionFirstAdminLogin\(/);
      assert.match(source.slice(at, at + 400), /login,/);
    }
  }
  // Teammates keep their own email.
  assert.doesNotMatch(read("app/dashboard/settings/team-actions.ts"), /sendInviteEmail|provisionFirstAdminLogin/);
});

test("the temporary password is never logged", () => {
  for (const path of ["lib/onboarding/first-admin-login.ts", "lib/email/invite.ts", "app/admin/actions.ts", "app/onboarding/actions.ts"]) {
    for (const line of read(path).split("\n")) {
      if (/console\.(log|error|warn|info)/.test(line)) {
        assert.doesNotMatch(line, /tempPassword|password|content\.(html|text)/i, `${path}: ${line.trim()}`);
      }
    }
  }
});

test("choosing a password accepts the first admin's invitation, then opens Church Setup", () => {
  const actions = read("app/set-password/actions.ts");
  assert.ok(actions.indexOf("supabase.auth.updateUser({ password })") < actions.indexOf("finishFirstAdminSignIn("));
  assert.match(actions, /redirectTo: "\/dashboard\/church-setup"/);
  const login = read("lib/onboarding/first-admin-login.ts");
  // The same transactional function as the invitation link, scoped to the marked church.
  assert.match(login, /admin\.rpc\("complete_church_onboarding"/);
  assert.match(login, /\.eq\("church_id", churchId\)/);
  assert.match(login, /firstAdminChurchId\(user\.appMetadata\)/);
});

test("only an untouched account made for this church is removed after an email correction", async () => {
  const { canRetireFirstAdminLogin } = await import("../../lib/onboarding/first-admin-password");
  const unused = {
    appMetadata: { first_admin_church_id: "church-1", [MUST_CHANGE_PASSWORD_KEY]: true },
    lastSignInAt: null,
    hasChurchMembership: false,
  };
  assert.equal(canRetireFirstAdminLogin(unused, "church-1"), true);
  assert.equal(canRetireFirstAdminLogin(unused, "church-2"), false);
  assert.equal(canRetireFirstAdminLogin({ ...unused, lastSignInAt: "2026-12-01T10:00:00Z" }, "church-1"), false);
  assert.equal(canRetireFirstAdminLogin({ ...unused, hasChurchMembership: true }, "church-1"), false);
  assert.equal(
    canRetireFirstAdminLogin({ ...unused, appMetadata: { first_admin_church_id: "church-1", [MUST_CHANGE_PASSWORD_KEY]: false } }, "church-1"),
    false,
  );
  assert.equal(canRetireFirstAdminLogin({ ...unused, appMetadata: null }, "church-1"), false);
});

test("first-admin invitations last 14 days and every first invite sets it", async () => {
  const { firstAdminInviteExpiresAt, FIRST_ADMIN_INVITE_DAYS } = await import("../../lib/onboarding/first-admin-password");
  assert.equal(FIRST_ADMIN_INVITE_DAYS, 14);
  assert.equal(firstAdminInviteExpiresAt(new Date("2026-12-01T00:00:00Z")), "2026-12-15T00:00:00.000Z");
  const adminActions = readFileSync("app/admin/actions.ts", "utf8");
  assert.equal((adminActions.match(/expires_at: firstAdminInviteExpiresAt\(\)/g) ?? []).length, 2);
  assert.match(readFileSync("app/onboarding/actions.ts", "utf8"), /expires_at: firstAdminInviteExpiresAt\(\)/);
  assert.match(readFileSync("lib/onboarding/first-admin-login.ts", "utf8"), /expires_at: firstAdminInviteExpiresAt\(\)/);
});

test("joining the church happens only on the change away from the temporary password", () => {
  const source = readFileSync("app/set-password/actions.ts", "utf8");
  assert.match(source, /const wasTemporary = user\.app_metadata\?\.\[MUST_CHANGE_PASSWORD_KEY\] === true;/);
  assert.match(source, /wasTemporary\s*\?\s*await finishFirstAdminSignIn/);
  // An expired invitation is renewed by email, never accepted on the spot.
  assert.match(source, /renewExpiredFirstAdminInvite/);
  const login = readFileSync("lib/onboarding/first-admin-login.ts", "utf8");
  const renew = login.slice(login.indexOf("export async function renewExpiredFirstAdminInvite"));
  assert.doesNotMatch(renew, /complete_church_onboarding/);
});
